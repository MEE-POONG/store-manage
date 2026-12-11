import crypto from "node:crypto";
import { Prisma, type Provider } from "@prisma/client";
import { prisma } from "./prisma";
import { withRetry } from "./tx-retry";
import { addPeriod } from "./billing";
import { enqueueJob, kickProvisioning } from "./provisioning";
import { issueInvoice } from "./invoices";
import { appUrl, mailFmt, sendMail } from "./mail";
import { getPlan } from "@/lib/saas/plans";
import { providerFor, type NormalizedCharge } from "./providers";
import { buildMockEvent, newMockId, signMock, verifyMockSignature } from "./providers/mock";

/**
 * ยืนยันผลการชำระเงิน (ใช้ร่วมกันทุก provider):
 *   webhook (mock / Omise) -> recordEvent กันซ้ำ -> settlePayment
 *   หน้า checkout poll / ตอบกลับทันทีตอนสร้าง charge -> settlePayment
 * settlePayment ทำซ้ำได้ปลอดภัย: อัปเดต Payment แบบมีเงื่อนไข status = PENDING (ใครมาก่อนได้ทำ)
 */

// ของเดิมที่ test/โค้ดอื่นยังเรียก (mock)
export const sign = signMock;
export const verifySignature = verifyMockSignature;
export const newProviderId = newMockId;
export const buildChargeEvent = (
  payment: { id: string; amount: number; providerChargeId: string; method?: "CARD" | "PROMPTPAY" },
  outcome: "success" | "fail"
) => buildMockEvent({ id: payment.providerChargeId, amount: payment.amount, paymentId: payment.id }, outcome, payment.method ?? "CARD");

export interface ChargeWebhookPayload {
  id: string; // event id
  key: "charge.complete";
  created_at: string;
  data: {
    object: "charge";
    id: string;
    amount: number; // สตางค์
    currency: "thb";
    status: "successful" | "failed";
    failure_code?: string;
    failure_message?: string;
    metadata: { payment_id: string };
  };
}

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

// ---------- webhook event log ----------

type Recorded = { id: string } | "duplicate";

/** บันทึก event ก่อนทำงาน: ชน unique (provider, eventId) = เคยรับแล้ว ยกเว้นรอบก่อนพัง (status failed) */
async function recordEvent(provider: Provider, eventId: string, type: string, payload: unknown): Promise<Recorded> {
  try {
    const ev = await prisma.webhookEvent.create({
      data: { provider, providerEventId: eventId, type, payload: payload as Prisma.InputJsonValue },
    });
    return { id: ev.id };
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const prev = await prisma.webhookEvent.findUnique({
      where: { provider_providerEventId: { provider, providerEventId: eventId } },
    });
    if (!prev || prev.status !== "failed") return "duplicate";
    return { id: prev.id };
  }
}

async function finishEvent(id: string, status: string, error?: string) {
  await prisma.webhookEvent.update({
    where: { id },
    data: { status, error: error ?? null, processedAt: new Date(), attempts: { increment: 1 } },
  });
}

/** เก็บ event ลายเซ็นผิดไว้ดู แต่ไม่ใช้ id จริง (กันคนปลอม event มาจอง id ล่วงหน้า) */
async function recordInvalid(provider: Provider, payload: unknown, error: string) {
  const p = payload as { id?: unknown; key?: unknown } | null;
  await prisma.webhookEvent.create({
    data: {
      provider,
      providerEventId: `invalid:${String(p?.id).slice(0, 60)}:${crypto.randomUUID()}`,
      type: String(p?.key ?? "unknown").slice(0, 60),
      payload: (payload ?? {}) as Prisma.InputJsonValue,
      status: "failed",
      error,
    },
  });
}

// ---------- settle ----------

export type SettleResult = { status: "processed" | "ignored" | "failed"; result: string; error?: string };

/**
 * ยืนยันผล charge กับ Payment ของเรา (เรียกซ้ำได้)
 * source = ผู้ให้บริการที่ข้อมูล charge นี้มาจาก: ต้องตรงกับ provider ของ payment
 * (กัน event ของ mock ที่ปลอมลายเซ็นด้วย secret ค่าเริ่มต้น มายืนยัน payment ของ Omise)
 */
export async function settlePayment(charge: NormalizedCharge, source: Provider): Promise<SettleResult> {
  const payment = await prisma.payment.findUnique({
    where: { providerChargeId: charge.id },
    include: { subscription: { include: { tenant: { include: { owner: true } } } } },
  });
  if (!payment) return { status: "ignored", result: "ignored: payment not found" };
  if (payment.provider !== source) return { status: "ignored", result: `ignored: provider mismatch (${source} event for ${payment.provider} payment)` };
  if (charge.paymentId && charge.paymentId !== payment.id) return { status: "ignored", result: "ignored: charge mismatch" };
  if (payment.amount !== charge.amount || (charge.currency || "thb").toLowerCase() !== "thb")
    return { status: "failed", result: "error: amount mismatch", error: "amount mismatch" };

  if (charge.status === "pending") return { status: "processed", result: "ok: still pending" };

  if (charge.status === "failed" || charge.status === "expired") {
    const r = await prisma.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: {
        status: charge.status === "expired" ? "EXPIRED" : "FAILED",
        failureCode: charge.failureCode ?? charge.status,
        failureMessage: charge.failureMessage ?? "การชำระเงินไม่สำเร็จ",
      },
    });
    // ตัดบัตรต่ออายุอัตโนมัติไม่ผ่าน: นับครั้ง + ค้างชำระ (cron จะลองใหม่ตามรอบ)
    if (r.count && payment.kind === "renewal_auto") await onAutoRenewalFailed(payment.id, charge.failureMessage ?? null);
    return { status: "processed", result: r.count ? `ok: marked ${charge.status}` : "ok: already final" };
  }

  // successful
  const sub = payment.subscription;
  const kind = payment.kind || "initial";
  let mail: { subject: string; body: string } | null = null;
  const result = await withRetry(() =>
    prisma.$transaction(async (tx) => {
      const now = new Date();
      const tenant = sub.tenant;
      const planCode = payment.planCode ?? sub.planCode;
      const cycle = payment.billingCycle ?? sub.billingCycle;
      const dbPlan = await tx.plan.findUnique({ where: { code: planCode } });
      const planName = dbPlan?.name ?? getPlan(planCode)?.name ?? planCode;
      const cycleTh = cycle === "YEARLY" ? "รายปี" : "รายเดือน";

      // ช่วงเวลาที่จ่ายรอบนี้
      let periodStart = now;
      let periodEnd = addPeriod(now, cycle);
      const billingSuspended = tenant.status === "SUSPENDED" && tenant.suspendReason === "billing";
      if ((kind === "renewal" || kind === "renewal_auto") && sub.currentPeriodEnd && !billingSuspended) {
        // จ่ายต่ออายุทัน (รวมช่วงผ่อนผัน): ต่อจากวันหมดเดิม ไม่มีช่วงว่าง
        periodStart = sub.currentPeriodEnd;
        periodEnd = addPeriod(periodStart, cycle);
      } else if (kind === "upgrade") {
        periodStart = now;
        periodEnd = sub.currentPeriodEnd ?? addPeriod(now, cycle);
      }

      const r = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: ["PENDING", "EXPIRED", "FAILED"] } },
        data: { status: "SUCCESSFUL", paidAt: now, periodStart, periodEnd, failureCode: null, failureMessage: null },
      });
      if (r.count === 0) return "ok: already final";

      let outcome = "ok: paid";
      const planChanged = planCode !== sub.planCode || cycle !== sub.billingCycle;
      if (kind === "upgrade") {
        // อัปเกรดกลางรอบ: เปลี่ยนแพลนทันที วันหมดเท่าเดิม ราคารอบถัดไป = ราคาเต็มของแพลนใหม่
        const full = dbPlan ? (cycle === "YEARLY" ? dbPlan.yearlyPrice : dbPlan.monthlyPrice) : sub.price;
        await tx.subscription.update({
          where: { id: sub.id },
          data: { planCode, billingCycle: cycle, price: full ?? null, nextPlanCode: null, nextBillingCycle: null },
        });
        await enqueueJob(tx, tenant.id, "update_plan");
        outcome = "ok: upgraded";
      } else {
        await tx.subscription.update({
          where: { id: sub.id },
          data: {
            status: "ACTIVE",
            planCode,
            billingCycle: cycle,
            price: payment.amount,
            nextPlanCode: null,
            nextBillingCycle: null,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            failedAttempts: 0,
            noticeForPeriodEnd: null,
            reminderForPeriodEnd: null,
            lastNoticeAt: null,
          },
        });
        if (tenant.status === "PENDING_PAYMENT") {
          // ร้านใหม่: ให้ POS สร้างร้าน (ตัวส่งงานจะเปลี่ยนเป็น ACTIVE เมื่อ POS ตอบสำเร็จ)
          await tx.tenant.update({ where: { id: tenant.id }, data: { status: "PROVISIONING" } });
          await enqueueJob(tx, tenant.id, "create");
          outcome = "ok: provisioning";
        } else if (tenant.status === "PAST_DUE") {
          await tx.tenant.update({ where: { id: tenant.id }, data: { status: "ACTIVE" } });
          await enqueueJob(tx, tenant.id, "resume");
          outcome = "ok: tenant resumed";
        } else if (billingSuspended) {
          // ถูกระงับเพราะค้างชำระ: จ่ายแล้วเปิดเอง (ร้านที่ทีมงานระงับ ยังระงับอยู่)
          await tx.tenant.update({ where: { id: tenant.id }, data: { status: "ACTIVE", suspendReason: null } });
          await enqueueJob(tx, tenant.id, "resume");
          outcome = "ok: tenant resumed";
        }
        if (planChanged && tenant.status !== "PENDING_PAYMENT") await enqueueJob(tx, tenant.id, "update_plan");
      }

      const paid = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      const desc =
        kind === "upgrade"
          ? `ค่าส่วนต่างอัปเกรดเป็นแพ็กเกจ ${planName} (${cycleTh}) ตามวันที่เหลือของรอบ ร้าน ${tenant.name}`
          : `ค่าบริการระบบ SabaiPOS แพ็กเกจ ${planName} (${cycleTh}) ร้าน ${tenant.name}`;
      const inv = await issueInvoice(tx, paid, tenant, desc, now);
      // ทุกการจ่าย (รวมสมัครครั้งแรก) ได้อีเมลพร้อมลิงก์ใบเสร็จ/ใบกำกับภาษี
      mail = {
        subject:
          kind === "initial"
            ? `ยินดีต้อนรับสู่ SabaiPOS ร้าน ${tenant.name} ชำระเงินสำเร็จ (${inv.number})`
            : `ชำระเงินสำเร็จ ร้าน ${tenant.name} (${inv.number})`,
        body: `ได้รับชำระ ${mailFmt.baht(paid.amount)} แล้ว\n${desc}\nใช้งานได้ถึง ${mailFmt.date(periodEnd)}${
          kind === "initial" ? `\nระบบกำลังเตรียมร้านให้ เข้าใช้งานได้ที่ ${appUrl("/account")}` : ""
        }\nดูใบเสร็จ/ใบกำกับภาษี: ${appUrl(`/account/invoices/${inv.id}`)}`,
      };
      return outcome;
    })
  );
  if (result !== "ok: already final") kickProvisioning();
  const m = mail as { subject: string; body: string } | null;
  if (m) await sendMail({ to: sub.tenant.owner.email, kind: "payment_succeeded", tenantId: sub.tenant.id, ...m });
  return { status: "processed", result };
}

/** cron ตัดบัตรไม่ผ่าน: ค้างชำระ + แจ้งเจ้าของ */
async function onAutoRenewalFailed(paymentId: string, reason: string | null) {
  const p = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { subscription: { include: { tenant: { include: { owner: true } } } } },
  });
  if (!p) return;
  const sub = p.subscription;
  const t = sub.tenant;
  await prisma.$transaction(async (tx) => {
    await tx.subscription.update({
      where: { id: sub.id },
      data: { status: "PAST_DUE", failedAttempts: { increment: 1 }, lastNoticeAt: new Date() },
    });
    if (t.status === "ACTIVE") await tx.tenant.update({ where: { id: t.id }, data: { status: "PAST_DUE" } });
  });
  const graceEnd = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd.getTime() + graceDays() * DAY) : null;
  await sendMail({
    to: t.owner.email,
    kind: "payment_failed",
    tenantId: t.id,
    subject: `ตัดบัตรค่าบริการร้าน ${t.name} ไม่สำเร็จ`,
    body: `ระบบตัดบัตรค่าบริการ ${mailFmt.baht(p.amount)} ไม่สำเร็จ${reason ? ` (${reason})` : ""}\nระบบจะลองตัดใหม่อัตโนมัติ หรือจ่ายเองได้ที่ ${appUrl(`/account/pay/${t.id}`)}${graceEnd ? `\nถ้ายังไม่ชำระภายใน ${mailFmt.date(graceEnd)} ร้านจะถูกระงับชั่วคราว` : ""}`,
  });
}

const DAY = 24 * 60 * 60 * 1000;
export const graceDays = () => {
  const n = Number(process.env.BILLING_GRACE_DAYS);
  return Number.isFinite(n) && n >= 0 ? n : 7;
};

// ---------- webhook handlers ----------

/** webhook ของ mock gateway (ลายเซ็น HMAC, เชื่อเนื้อหา event ได้) */
export async function processMockEvent(payload: ChargeWebhookPayload, signatureValid: boolean): Promise<string> {
  if (!signatureValid) {
    await recordInvalid("MOCK", payload, "invalid signature");
    return "rejected: invalid signature";
  }
  const rec = await recordEvent("MOCK", payload.id, payload.key, payload);
  if (rec === "duplicate") return "duplicate";
  try {
    const d = payload.data;
    const r = await settlePayment(
      {
        id: d.id,
        amount: d.amount,
        currency: d.currency,
        status: d.status,
        failureCode: d.failure_code ?? (d.status === "failed" ? "failed" : null),
        failureMessage: d.failure_message ?? null,
        paymentId: d.metadata?.payment_id ?? null,
      },
      "MOCK"
    );
    await finishEvent(rec.id, r.status, r.error);
    return r.result;
  } catch (e) {
    await finishEvent(rec.id, "failed", (e instanceof Error ? e.message : String(e)).slice(0, 500));
    throw e;
  }
}
/** ชื่อเดิม */
export const processChargeEvent = processMockEvent;

export interface OmiseEventPayload {
  object: "event";
  id: string; // evnt_...
  key: string; // charge.create | charge.complete | charge.expire ...
  data?: { object?: string; id?: string };
}

/**
 * webhook ของ Omise: Omise ไม่เซ็น event แบบที่เราเชื่อได้ทั้งหมด จึงใช้ event เป็นแค่ "สัญญาณ"
 * แล้วดึง charge ตัวจริงจาก Omise API ด้วย secret key ของเรา (ปลอม event มาก็ไม่มีผล)
 */
export async function processOmiseEvent(payload: OmiseEventPayload): Promise<string> {
  if (!payload || payload.object !== "event" || !/^evnt_[A-Za-z0-9_]+$/.test(String(payload.id))) {
    await recordInvalid("OMISE", payload, "malformed event");
    return "rejected: malformed";
  }
  const rec = await recordEvent("OMISE", payload.id, String(payload.key).slice(0, 60), payload);
  if (rec === "duplicate") return "duplicate";
  try {
    if (payload.data?.object !== "charge" || !payload.data.id) {
      await finishEvent(rec.id, "ignored");
      return "ignored: not a charge event";
    }
    const charge = await providerFor("OMISE").retrieveCharge(payload.data.id);
    const r = await settlePayment(charge, "OMISE");
    await finishEvent(rec.id, r.status, r.error);
    return r.result;
  } catch (e) {
    await finishEvent(rec.id, "failed", (e instanceof Error ? e.message : String(e)).slice(0, 500));
    throw e;
  }
}

// ---------- replay (หลังบ้าน) ----------

/**
 * ประมวลผล event ที่บันทึกไว้ซ้ำ (เช่น ตอนรับครั้งแรกระบบล่ม/ฐานข้อมูลพัง)
 * - Omise: ดึง charge ตัวจริงจาก API ใหม่ แล้ว settle (ปลอดภัยเสมอ settle เรียกซ้ำได้)
 * - Mock: ใช้ได้เฉพาะ event ที่ลายเซ็นถูกตอนรับ (event ลายเซ็นผิดเล่นซ้ำไม่ได้)
 */
export async function replayWebhookEvent(eventId: string): Promise<{ status: string; result: string }> {
  const ev = await prisma.webhookEvent.findUnique({ where: { id: eventId } });
  if (!ev) throw new Error("not_found");
  if (ev.providerEventId.startsWith("invalid:")) {
    return { status: ev.status, result: "rejected: event นี้ลายเซ็นผิด/รูปแบบผิดตอนรับ เล่นซ้ำไม่ได้" };
  }
  try {
    let r: SettleResult;
    if (ev.provider === "OMISE") {
      const data = (ev.payload as unknown as OmiseEventPayload | null)?.data;
      if (data?.object !== "charge" || !data.id) r = { status: "ignored", result: "ignored: not a charge event" };
      else r = await settlePayment(await providerFor("OMISE").retrieveCharge(data.id), "OMISE");
    } else if (ev.provider === "MOCK") {
      const d = (ev.payload as unknown as ChargeWebhookPayload | null)?.data;
      if (!d?.id) r = { status: "ignored", result: "ignored: no charge" };
      else
        r = await settlePayment(
          {
            id: d.id,
            amount: d.amount,
            currency: d.currency,
            status: d.status,
            failureCode: d.failure_code ?? (d.status === "failed" ? "failed" : null),
            failureMessage: d.failure_message ?? null,
            paymentId: d.metadata?.payment_id ?? null,
          },
          "MOCK"
        );
    } else {
      r = { status: "ignored", result: `ignored: provider ${ev.provider} ยังไม่รองรับ` };
    }
    await finishEvent(ev.id, r.status, r.error);
    return { status: r.status, result: r.result };
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    await finishEvent(ev.id, "failed", msg);
    return { status: "failed", result: `error: ${msg}` };
  }
}
