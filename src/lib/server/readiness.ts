/**
 * ตรวจความพร้อมก่อนขึ้นระบบจริง ใช้ทั้ง `npm run check:prod` (scripts/ops/check-prod.ts),
 * หน้า หลังบ้าน > สถานะระบบ และ log ตอน server production เริ่ม (src/instrumentation.ts)
 * ห้ามแสดงค่าลับ: รายงานแค่ผ่าน/ไม่ผ่าน และคำแนะนำ
 * ไฟล์นี้ import แบบ relative เท่านั้น (สคริปต์ tsx ใช้ path alias ไม่ได้)
 */
import type { PrismaClient } from "@prisma/client";
import { CRON_JOBS, staleFrom } from "./cron-jobs";

export type CheckLevel = "ok" | "warn" | "error";
export interface Check {
  group: string;
  label: string;
  level: CheckLevel;
  detail?: string;
}

type Env = Record<string, string | undefined>;

const isLocalHost = (h: string) => /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(h) || h.endsWith(".localhost") || h.endsWith(".test");
const weak = (v: string) => /dev-only|change-me|changeme|example|password|secret123|xxx/i.test(v);

function urlInfo(v: string | undefined) {
  try {
    const u = new URL(String(v));
    return { ok: true, https: u.protocol === "https:", host: u.hostname, local: isLocalHost(u.hostname) };
  } catch {
    return { ok: false, https: false, host: "", local: false };
  }
}

/** เลขผู้เสียภาษีไทย 13 หลักพร้อมหลักตรวจสอบ */
function validTaxId(id: string) {
  if (!/^\d{13}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(id[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(id[12]);
}

export function envChecks(env: Env = process.env): Check[] {
  const out: Check[] = [];
  const add = (group: string, label: string, level: CheckLevel, detail?: string) => out.push({ group, label, level, detail });

  // ---- ความลับ ----
  const secrets = ["SESSION_SECRET", "POS_SIGNING_SECRET", "POS_API_SECRET", "CRON_SECRET", "TOTP_ENCRYPTION_KEY"];
  for (const name of secrets) {
    const v = env[name] || "";
    if (!v) add("ความลับ", name, "error", "ยังไม่ได้ตั้ง (สร้างด้วย: openssl rand -hex 32)");
    else if (v.length < 32) add("ความลับ", name, "error", `สั้นเกินไป (${v.length} ตัว) ต้องอย่างน้อย 32 ตัว`);
    else if (weak(v)) add("ความลับ", name, "error", "ดูเหมือนค่าตัวอย่าง/ค่าทดสอบ");
    else add("ความลับ", name, "ok");
  }
  const vals = secrets.map((n) => env[n]).filter(Boolean);
  if (new Set(vals).size !== vals.length) add("ความลับ", "ความลับแต่ละตัวต้องไม่ซ้ำกัน", "error");

  // ---- ฐานข้อมูล ----
  const db = env.DATABASE_URL || "";
  if (!db) add("ฐานข้อมูล", "DATABASE_URL", "error", "ยังไม่ได้ตั้ง");
  else {
    const hasCred = /^mongodb(\+srv)?:\/\/[^@/]+@/.test(db);
    const rs = /replicaSet=|mongodb\+srv:/.test(db);
    add("ฐานข้อมูล", "DATABASE_URL มีผู้ใช้/รหัสผ่าน", hasCred ? "ok" : "error", hasCred ? undefined : "production ต้องเปิด auth ของ MongoDB (ดู docker-compose.prod.yml)");
    add("ฐานข้อมูล", "replica set (ใช้ transaction)", rs ? "ok" : "error", rs ? undefined : "ต้องมี replicaSet=rs0 หรือใช้ mongodb+srv (Atlas)");
  }

  // ---- โดเมน / URL ----
  const app = urlInfo(env.PUBLIC_APP_URL);
  if (!app.ok) add("โดเมน", "PUBLIC_APP_URL", "error", "ยังไม่ได้ตั้งหรือรูปแบบผิด เช่น https://store-management.tech.com");
  else if (app.local) add("โดเมน", "PUBLIC_APP_URL", "error", "ยังเป็น localhost");
  else add("โดเมน", "PUBLIC_APP_URL เป็น https", app.https ? "ok" : "error");
  const root = env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost";
  add("โดเมน", "NEXT_PUBLIC_ROOT_DOMAIN", isLocalHost(root) || root === "localhost" ? "error" : "ok", isLocalHost(root) || root === "localhost" ? "ยังเป็น localhost (ต้อง build ใหม่หลังแก้)" : undefined);
  if (app.ok && !app.local && root !== "localhost" && app.host !== root && !app.host.endsWith(`.${root}`))
    add("โดเมน", "PUBLIC_APP_URL อยู่ใต้ NEXT_PUBLIC_ROOT_DOMAIN", "warn", `${app.host} ไม่ได้อยู่ใต้ ${root}`);

  // ---- ชำระเงิน ----
  const provider = (env.PAYMENT_PROVIDER || "mock").toLowerCase();
  if (provider !== "omise") add("ชำระเงิน", "PAYMENT_PROVIDER=omise", "error", `ตอนนี้เป็น ${provider} (production ต้องใช้ omise)`);
  else {
    const sk = env.OMISE_SECRET_KEY || "";
    const pk = env.OMISE_PUBLIC_KEY || "";
    const skOk = /^skey_(test_)?[A-Za-z0-9]+$/.test(sk);
    const pkOk = /^pkey_(test_)?[A-Za-z0-9]+$/.test(pk);
    add("ชำระเงิน", "OMISE_SECRET_KEY", skOk ? "ok" : "error", skOk ? undefined : "ยังไม่ได้ตั้งหรือรูปแบบผิด");
    add("ชำระเงิน", "OMISE_PUBLIC_KEY", pkOk ? "ok" : "error", pkOk ? undefined : "ยังไม่ได้ตั้งหรือรูปแบบผิด");
    if (skOk && pkOk) {
      const skTest = sk.startsWith("skey_test_");
      const pkTest = pk.startsWith("pkey_test_");
      if (skTest !== pkTest) add("ชำระเงิน", "key test/live ต้องเป็นชุดเดียวกัน", "error");
      else add("ชำระเงิน", "Omise live mode", skTest ? "warn" : "ok", skTest ? "ยังเป็น test key (ไม่มีการตัดเงินจริง)" : undefined);
    }
  }
  if (env.ALLOW_MOCK_PAYMENTS === "1") add("ชำระเงิน", "ALLOW_MOCK_PAYMENTS", "error", "ต้องไม่ตั้งบน production");

  // ---- ใบกำกับภาษี / ข้อมูลบริษัท ----
  const tax = (env.SELLER_TAX_ID || "").replace(/\D/g, "");
  add("ใบกำกับภาษี", "SELLER_NAME", env.SELLER_NAME ? "ok" : "error", env.SELLER_NAME ? undefined : "ชื่อบริษัทผู้ขาย (ตามทะเบียน ภ.พ.20)");
  add("ใบกำกับภาษี", "SELLER_TAX_ID", validTaxId(tax) ? "ok" : "error", validTaxId(tax) ? undefined : "เลข 13 หลักไม่ถูกต้อง");
  add("ใบกำกับภาษี", "SELLER_ADDRESS", env.SELLER_ADDRESS ? "ok" : "error");
  add("ใบกำกับภาษี", "SELLER_BRANCH (5 หลัก)", /^\d{5}$/.test(env.SELLER_BRANCH || "00000") ? "ok" : "error");
  const vat = Number(env.VAT_RATE ?? 7);
  add("ใบกำกับภาษี", "VAT_RATE", vat === 7 ? "ok" : "warn", vat === 7 ? undefined : `ตั้งไว้ ${vat}% (อัตราปกติ 7%)`);

  // ---- อีเมล ----
  if ((env.MAIL_DRIVER || "log").toLowerCase() !== "smtp") add("อีเมล", "MAIL_DRIVER=smtp", "error", "ตอนนี้ไม่ส่งอีเมลจริง (log)");
  else {
    for (const k of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"]) add("อีเมล", k, env[k] ? "ok" : "error");
    const port = Number(env.SMTP_PORT || 587);
    add("อีเมล", "SMTP_PORT", [465, 587, 2525].includes(port) ? "ok" : "warn", `${port}`);
  }
  add("อีเมล", "SUPPORT_EMAIL (ติดต่อ/ตอบกลับ)", env.SUPPORT_EMAIL ? "ok" : "warn", env.SUPPORT_EMAIL ? undefined : "แสดงในหน้าเว็บ/อีเมล ควรตั้ง");

  // ---- POS ----
  const pos = urlInfo(env.POS_API_URL);
  add("POS", "POS_CLIENT=http", (env.POS_CLIENT || "http") === "http" ? "ok" : "error", (env.POS_CLIENT || "http") === "http" ? undefined : "ตอนนี้เป็น mock");
  if (!pos.ok) add("POS", "POS_API_URL", "error", "ยังไม่ได้ตั้ง");
  else if (pos.local) add("POS", "POS_API_URL", "warn", "ชี้ไปเครื่องเดียวกัน (ถ้า POS อยู่เครื่องอื่นต้องแก้)");
  else add("POS", "POS_API_URL เป็น https", pos.https ? "ok" : "warn", pos.https ? undefined : "ควรใช้ https หรือเครือข่ายภายใน");
  const tpl = env.POS_APP_URL_TEMPLATE || "";
  const tplOk = tpl.includes("{slug}") && urlInfo(tpl.replace("{slug}", "shop")).https && !urlInfo(tpl.replace("{slug}", "shop")).local;
  add("POS", "POS_APP_URL_TEMPLATE (https + {slug})", tplOk ? "ok" : "error", tplOk ? undefined : "เช่น https://{slug}.tech.com (ต้อง build ใหม่หลังแก้)");

  // ---- ความปลอดภัย / อื่น ๆ ----
  const req2fa = env.ADMIN_REQUIRE_2FA;
  add("ความปลอดภัย", "บังคับ 2FA สำหรับ admin", req2fa === "0" || req2fa === "false" ? "error" : "ok", req2fa === "0" || req2fa === "false" ? "ADMIN_REQUIRE_2FA=0 ปิดการบังคับอยู่" : undefined);
  add("ความปลอดภัย", "หน้ากฎหมายผ่านการตรวจ (LEGAL_PAGES_REVIEWED=1)", env.LEGAL_PAGES_REVIEWED === "1" ? "ok" : "warn", env.LEGAL_PAGES_REVIEWED === "1" ? undefined : "หน้าเงื่อนไข/ความเป็นส่วนตัว/คืนเงิน ยังเป็นฉบับร่าง");
  const grace = Number(env.BILLING_GRACE_DAYS ?? 7);
  add("ต่ออายุ", "BILLING_GRACE_DAYS", grace >= 1 && grace <= 30 ? "ok" : "warn", `${grace} วัน`);
  return out;
}

export const summarize = (checks: Check[]) => ({
  errors: checks.filter((c) => c.level === "error").length,
  warnings: checks.filter((c) => c.level === "warn").length,
});

/** id ของ data migration (ชื่อไฟล์ใน prisma/data-migrations ไม่มี .ts) ใช้เทียบว่ารันครบหรือยัง */
export function migrationIdsFrom(files: string[]) {
  return files.filter((f) => /^\d{4}_[\w-]+\.ts$/.test(f)).sort().map((f) => f.replace(/\.ts$/, ""));
}

/**
 * ตรวจข้อมูลในฐานข้อมูล (ต้องต่อ DB ได้)
 * cron = ตรวจว่าตัวตั้งเวลารันอยู่ไหม (ปิดได้ตอนตรวจก่อนเปิดตัวตั้งเวลาครั้งแรก)
 */
export async function dbChecks(prisma: PrismaClient, migrationIds: string[] = [], opts: { cron?: boolean } = {}): Promise<Check[]> {
  const out: Check[] = [];
  const add = (label: string, level: CheckLevel, detail?: string) => out.push({ group: "ข้อมูลในระบบ", label, level, detail });
  try {
    await prisma.$runCommandRaw({ ping: 1 });
    add("เชื่อมต่อฐานข้อมูล", "ok");
  } catch (e) {
    add("เชื่อมต่อฐานข้อมูล", "error", e instanceof Error ? e.message.split("\n")[0].slice(0, 200) : String(e));
    return out;
  }
  try {
    const hello = (await prisma.$runCommandRaw({ hello: 1 })) as { setName?: string; isWritablePrimary?: boolean };
    add("replica set พร้อม (primary)", hello.setName && hello.isWritablePrimary ? "ok" : "error", hello.setName ? undefined : "ยังไม่ได้ rs.initiate");
  } catch {
    add("replica set พร้อม (primary)", "warn", "ตรวจไม่ได้");
  }
  const plans = await prisma.plan.count({ where: { isActive: true } });
  add("มีแพ็กเกจเปิดขาย", plans > 0 ? "ok" : "error", plans > 0 ? `${plans} แพ็กเกจ` : "ยังไม่มี (รัน npm run db:seed)");
  const admins = await prisma.adminUser.findMany({ where: { isActive: true }, select: { email: true, role: true, totpEnabledAt: true } });
  const supers = admins.filter((a) => a.role === "SUPER");
  add("มี Super admin ที่ใช้งานได้", supers.length ? "ok" : "error", supers.length ? `${supers.length} คน` : "ยังไม่มี (npm run admin:create)");
  const no2fa = admins.filter((a) => !a.totpEnabledAt).length;
  add("admin ทุกคนเปิด 2FA แล้ว", no2fa ? "warn" : "ok", no2fa ? `ยังไม่เปิด ${no2fa} คน (ระบบจะบังคับตอน login)` : undefined);
  const test = admins.filter((a) => /@example\.(com|test)$/i.test(a.email)).length;
  add("ไม่มีบัญชี admin ทดสอบที่ยังเปิดอยู่", test ? "error" : "ok", test ? `${test} บัญชี @example.* (ปิดหรือเปลี่ยนอีเมล)` : undefined);
  if (migrationIds.length) {
    const applied = new Set((await prisma.dataMigration.findMany({ select: { id: true } })).map((m) => m.id));
    const pending = migrationIds.filter((id) => !applied.has(id));
    add("data migration รันครบ", pending.length ? "error" : "ok", pending.length ? `ค้าง: ${pending.join(", ")} (npm run db:migrate)` : undefined);
  }
  if (opts.cron !== false) {
    const stale = staleFrom(await prisma.cronRun.findMany());
    add(
      "ตัวตั้งเวลารันงานตามกำหนด",
      stale.length ? "warn" : "ok",
      stale.length ? `ไม่ได้รันสำเร็จตามรอบ: ${stale.map((n) => CRON_JOBS[n].label).join(", ")} (ดู npm run scheduler / pm2)` : undefined
    );
  }
  const failedMail = await prisma.emailLog.count({ where: { status: "failed", createdAt: { gte: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } } });
  add("อีเมลส่งไม่สำเร็จ (3 วันล่าสุด)", failedMail ? "warn" : "ok", failedMail ? `${failedMail} ฉบับ (ดู หลังบ้าน > สถานะระบบ)` : undefined);
  return out;
}
