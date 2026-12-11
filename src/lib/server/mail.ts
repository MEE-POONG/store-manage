import type { Transporter } from "nodemailer";
import { prisma } from "./prisma";

/**
 * ส่งอีเมลถึงเจ้าของร้าน/ทีมงาน จุดเดียวของทั้งระบบ
 *   MAIL_DRIVER=log  (ค่าเริ่มต้นตอนพัฒนา) ไม่ส่งจริง เก็บใน EmailLog + พิมพ์หัวเรื่องใน console
 *   MAIL_DRIVER=smtp ส่งผ่าน SMTP (SMTP_HOST/PORT/SECURE/USER/PASS, MAIL_FROM) ใช้ได้กับ Gmail Workspace,
 *                    Amazon SES, SendGrid, Mailgun ฯลฯ ที่ให้ SMTP
 * ทุกฉบับบันทึก EmailLog ก่อนส่ง (status: logged | sending | sent | failed)
 * ส่งไม่ผ่าน = failed แล้ว cron maintenance ลองส่งใหม่สูงสุด MAX_ATTEMPTS ครั้ง
 * อีเมลที่มีลิงก์ลับ (sensitive เช่น ตั้งรหัสผ่านใหม่) บน production เก็บเนื้อหาแบบซ่อนลิงก์ และไม่ส่งซ้ำอัตโนมัติ
 * ส่งไม่สำเร็จต้องไม่ทำให้งานหลัก (ตัดเงิน/ระงับร้าน) ล้ม: ฟังก์ชันนี้ไม่ throw
 */
export type MailKind =
  | "renewal_notice"
  | "renewal_bill"
  | "renewal_reminder"
  | "payment_succeeded"
  | "payment_failed"
  | "past_due"
  | "suspended"
  | "canceled"
  | "plan_changed"
  | "refund"
  | "password_reset"
  | "test";

export interface MailInput {
  to: string;
  subject: string;
  body: string;
  kind: MailKind;
  tenantId?: string;
  /** มีลิงก์/รหัสลับในเนื้อหา */
  sensitive?: boolean;
}

export const MAX_ATTEMPTS = 5;

export function appUrl(path = "") {
  const base = (process.env.PUBLIC_APP_URL || "http://store-management.localhost:3000").replace(/\/$/, "");
  return base + path;
}

export const mailDriver = () => ((process.env.MAIL_DRIVER || "log").toLowerCase() === "smtp" ? "smtp" : "log");

let transporter: Transporter | null = null;
async function smtp(): Promise<Transporter> {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST;
  if (!host) throw new Error("ยังไม่ได้ตั้ง SMTP_HOST");
  const port = Number(process.env.SMTP_PORT || 587);
  const nodemailer = await import("nodemailer");
  transporter = nodemailer.createTransport({
    host,
    port,
    // 465 = TLS ตั้งแต่ต้น, 587 = STARTTLS (บังคับ TLS)
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
    requireTLS: port !== 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return transporter;
}

function fromAddress() {
  return process.env.MAIL_FROM || "SabaiPOS <no-reply@localhost>";
}

/** ส่งจริงผ่าน SMTP (โยน error ถ้าไม่สำเร็จ) */
async function deliver(m: { to: string; subject: string; body: string }) {
  const t = await smtp();
  await t.sendMail({
    from: fromAddress(),
    to: m.to,
    replyTo: process.env.SUPPORT_EMAIL || undefined,
    subject: m.subject,
    text: m.body,
  });
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

export async function sendMail(m: MailInput): Promise<{ ok: boolean; id?: string; error?: string }> {
  const driver = mailDriver();
  const hide = Boolean(m.sensitive) && process.env.NODE_ENV === "production";
  let id: string | undefined;
  try {
    const log = await prisma.emailLog.create({
      data: {
        to: m.to,
        subject: m.subject,
        body: hide ? "[ซ่อนเนื้อหา: มีลิงก์ลับสำหรับผู้รับเท่านั้น]" : m.body,
        kind: m.kind,
        tenantId: m.tenantId ?? null,
        status: driver === "log" ? "logged" : "sending",
        retryable: !m.sensitive,
      },
    });
    id = log.id;
  } catch (e) {
    console.warn("[mail] บันทึก EmailLog ไม่สำเร็จ", errMsg(e));
  }
  if (driver === "log") {
    if (process.env.NODE_ENV !== "test") console.log(`[mail:log] ${m.kind} -> ${m.to}: ${m.subject}`);
    return { ok: true, id };
  }
  try {
    await deliver(m);
    if (id) await prisma.emailLog.update({ where: { id }, data: { status: "sent", error: null, sentAt: new Date(), attempts: { increment: 1 } } }).catch(() => null);
    console.log(`[mail:smtp] ${m.kind} -> ${m.to}: sent`);
    return { ok: true, id };
  } catch (e) {
    const error = errMsg(e);
    console.warn(`[mail:smtp] ${m.kind} -> ${m.to}: ${error}`);
    if (id) await prisma.emailLog.update({ where: { id }, data: { status: "failed", error, attempts: { increment: 1 } } }).catch(() => null);
    return { ok: false, id, error };
  }
}

/** ส่งอีเมลที่ล้มเหลวซ้ำ (เรียกจาก cron maintenance) เฉพาะ 3 วันล่าสุด และยังไม่เกิน MAX_ATTEMPTS */
export async function retryFailedEmails(limit = 50) {
  if (mailDriver() !== "smtp") return { retried: 0, sent: 0 };
  const stale = new Date(Date.now() - 10 * 60 * 1000); // "sending" ค้างเกิน 10 นาที = process ตายระหว่างส่ง
  const rows = await prisma.emailLog.findMany({
    where: {
      OR: [{ status: "failed" }, { status: "sending", createdAt: { lt: stale } }],
      retryable: true,
      attempts: { lt: MAX_ATTEMPTS },
      createdAt: { gte: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) },
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  let sent = 0;
  for (const r of rows) {
    // จองแถวก่อนส่ง กันสองตัวส่งซ้ำพร้อมกัน
    const claimed = await prisma.emailLog.updateMany({
      where: { id: r.id, status: r.status, attempts: r.attempts },
      data: { attempts: { increment: 1 }, status: "sending" },
    });
    if (!claimed.count) continue;
    try {
      await deliver(r);
      await prisma.emailLog.update({ where: { id: r.id }, data: { status: "sent", error: null, sentAt: new Date() } });
      sent++;
    } catch (e) {
      await prisma.emailLog.update({ where: { id: r.id }, data: { status: "failed", error: errMsg(e) } });
    }
  }
  return { retried: rows.length, sent };
}

/** ตรวจการเชื่อมต่อ SMTP (หน้า สถานะระบบ) */
export async function verifySmtp(): Promise<{ ok: boolean; error?: string }> {
  if (mailDriver() !== "smtp") return { ok: false, error: "MAIL_DRIVER ไม่ใช่ smtp" };
  try {
    await (await smtp()).verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
}

const fmtDate = (d: Date) => d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" });
const fmtBaht = (satang: number) => `${(satang / 100).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท`;
export const mailFmt = { date: fmtDate, baht: fmtBaht };
