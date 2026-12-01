import crypto from "node:crypto";
import type { PayMethod } from "@prisma/client";
import { prisma } from "./prisma";
import { addPeriod } from "./billing";
import { getCheckout } from "./checkout";
import { settlePayment } from "./payments";
import { activeProvider, providerFor, ProviderError, reusableCustomer } from "./providers";

export interface ChargeView {
  chargeId: string | null;
  status: "pending" | "successful" | "failed" | "expired" | "completed";
  method: "card" | "promptpay";
  authorizeUri?: string | null;
  qrImageUrl?: string | null;
  expiresAt?: string | null;
  failureMessage?: string | null;
}

export class ChargeError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/**
 * เริ่มจ่ายเงินจากหน้า checkout (ค่าสมัครรอบแรก)
 * 1) สร้าง Payment (PENDING) ก่อน เพื่อใส่ payment_id ใน metadata ของ charge
 * 2) เรียก provider สร้าง charge
 * 3) ถ้า provider ตอบผลทันที (บัตรที่ไม่ต้อง 3-D Secure) ยืนยันเลย ไม่ต้องรอ webhook
 */
export async function startCharge(
  subscriptionId: string,
  opts: { method: "card" | "promptpay"; cardToken?: string; mockOutcome?: "success" | "fail"; returnUri: string }
): Promise<ChargeView> {
  const c = await getCheckout(subscriptionId);
  if (!c) throw new ChargeError("ไม่พบคำสั่งซื้อ", 404);
  if (c.status === "completed") return { chargeId: c.last?.providerChargeId ?? null, status: "completed", method: opts.method };

  const method: PayMethod = opts.method === "promptpay" ? "PROMPTPAY" : "CARD";
  const last = c.last;
  if (last?.status === "PENDING") {
    const expired = last.expiresAt && last.expiresAt.getTime() < Date.now();
    // QR พร้อมเพย์ที่ยังไม่หมดอายุ ใช้อันเดิม (กันสร้าง QR ซ้อนกันหลายอัน)
    if (last.method === "PROMPTPAY" && method === "PROMPTPAY" && !expired) return viewOf(last);
    // ของเก่าค้าง: ตรวจกับ provider ก่อน ถ้าจ่ายไปแล้วจะได้ไม่ตัดซ้ำ
    await refreshPending(last.id, true);
    const again = await getCheckout(subscriptionId);
    if (again?.status === "completed") return { chargeId: last.providerChargeId, status: "completed", method: opts.method };
    const still = again?.last?.id === last.id && again.last.status === "PENDING";
    // mock บัตร: webhook กำลังจะมาในไม่กี่วินาที ไม่ต้องสร้างใหม่
    if (still && last.provider === "MOCK" && last.method === "CARD" && Date.now() - last.createdAt.getTime() < 30_000)
      return viewOf(last);
    // อย่างอื่น (เช่น ยืนยัน 3-D Secure ค้างไว้) ปล่อยให้ charge เก่าหมดอายุเอง แล้วสร้างใหม่
  }

  const provider = activeProvider();
  const now = new Date();
  const attempt = await prisma.payment.count({ where: { subscriptionId: c.sub.id, kind: "initial" } });
  const payment = await prisma.$transaction(async (tx) => {
    await tx.subscription.update({ where: { id: c.sub.id }, data: { paymentMethod: method } });
    return tx.payment.create({
      data: {
        subscriptionId: c.sub.id,
        provider: provider.name,
        providerChargeId: `pending:${crypto.randomUUID()}`, // แทนที่ด้วย chrg_ หลังสร้าง charge (unique ห้ามเป็น null ซ้ำ)
        method,
        kind: "initial",
        planCode: c.sub.planCode,
        billingCycle: c.sub.billingCycle,
        amount: c.amount,
        periodStart: now,
        periodEnd: addPeriod(now, c.sub.billingCycle),
        idempotencyKey: `${c.sub.id}:initial:${attempt + 1}`,
      },
    });
  });

  return runCharge(payment.id, {
    cardToken: opts.cardToken,
    mockOutcome: opts.mockOutcome,
    returnUri: opts.returnUri,
    description: `SabaiPOS ${c.plan.name} ${c.cycle === "yearly" ? "yearly" : "monthly"} - ${c.tenant.slug}`,
  });
}

/**
 * สร้าง charge ให้ Payment ที่สร้างไว้แล้ว (ใช้ร่วม: สมัครครั้งแรก / จ่ายบิลต่ออายุ / อัปเกรด / cron ตัดบัตร)
 * บัตรใหม่ (มี token หรือ mock): บันทึกเป็นบัตรหลักของเจ้าของก่อน แล้วตัดผ่าน customer
 *   (token ของ Omise ใช้ได้ครั้งเดียว จึงต้องผูกกับ customer ก่อนตัด เพื่อให้ตัดรอบถัดไปได้)
 * useSavedCard: ตัดบัตรที่บันทึกไว้ (cron ต่ออายุ / อัปเกรดด้วยบัตรเดิม)
 */
export async function runCharge(
  paymentId: string,
  opts: {
    cardToken?: string;
    mockOutcome?: "success" | "fail";
    useSavedCard?: boolean;
    offSession?: boolean;
    returnUri: string;
    description: string;
  }
): Promise<ChargeView> {
  const payment = await prisma.payment.findUniqueOrThrow({
    where: { id: paymentId },
    include: { subscription: { include: { tenant: { include: { owner: true } } } } },
  });
  const owner = payment.subscription.tenant.owner;
  const provider = providerFor(payment.provider);
  const failNow = async (e: unknown) => {
    const msg = e instanceof ProviderError ? e.userMessage : e instanceof ChargeError ? e.message : "ระบบชำระเงินขัดข้อง ลองใหม่อีกครั้ง";
    await prisma.payment.update({
      where: { id: payment.id },
      data: { status: "FAILED", failureCode: e instanceof ProviderError ? e.code : "error", failureMessage: msg },
    });
    console.error("[charge] create failed", e instanceof Error ? e.message : e);
    return msg;
  };

  let customerId: string | undefined;
  if (payment.method === "CARD") {
    try {
      if (opts.useSavedCard) {
        const saved = reusableCustomer(provider, owner.providerCustomerId);
        if (!saved) throw new ChargeError("ยังไม่มีบัตรที่บันทึกไว้");
        customerId = saved;
      } else if (opts.cardToken || provider.name === "MOCK") {
        const saved = await provider.saveCard({
          cardToken: opts.cardToken,
          customerId: reusableCustomer(provider, owner.providerCustomerId),
          email: owner.email,
          description: `${owner.name} (${owner.id})`,
          mockOutcome: opts.mockOutcome,
        });
        customerId = saved.customerId;
        await prisma.owner.update({ where: { id: owner.id }, data: { providerCustomerId: customerId } });
      }
    } catch (e) {
      throw new ChargeError(await failNow(e), e instanceof ChargeError ? 400 : 502);
    }
  }

  let charge;
  try {
    charge = await provider.createCharge({
      paymentId: payment.id,
      amount: payment.amount,
      method: payment.method,
      cardToken: customerId ? undefined : opts.cardToken,
      customerId,
      offSession: opts.offSession,
      mockOutcome: opts.mockOutcome,
      returnUri: opts.returnUri,
      description: opts.description,
    });
  } catch (e) {
    throw new ChargeError(await failNow(e), 502);
  }

  const saved = await prisma.payment.update({
    where: { id: payment.id },
    data: { providerChargeId: charge.id, qrImageUrl: charge.qrImageUrl ?? null, expiresAt: charge.expiresAt ?? null },
  });
  if (charge.status !== "pending") await settlePayment(charge, provider.name);
  const latest = await prisma.payment.findUniqueOrThrow({ where: { id: saved.id } });
  return { ...viewOf(latest), authorizeUri: charge.authorizeUri ?? null };
}

export function viewOf(p: {
  providerChargeId: string | null;
  status: string;
  method: PayMethod;
  qrImageUrl: string | null;
  expiresAt: Date | null;
  failureMessage: string | null;
}): ChargeView {
  const map: Record<string, ChargeView["status"]> = {
    PENDING: "pending",
    SUCCESSFUL: "successful",
    FAILED: "failed",
    EXPIRED: "expired",
    REFUNDED: "successful",
  };
  return {
    chargeId: p.providerChargeId?.startsWith("pending:") ? null : p.providerChargeId,
    status: map[p.status] ?? "pending",
    method: p.method === "PROMPTPAY" ? "promptpay" : "card",
    qrImageUrl: p.qrImageUrl,
    expiresAt: p.expiresAt?.toISOString() ?? null,
    failureMessage: p.failureMessage,
  };
}

const lastRefresh = new Map<string, number>();

/**
 * ตรวจ Payment ที่ยัง PENDING กับ provider โดยตรง (ไม่ต้องรอ webhook)
 * ทำให้ทดสอบ Omise บนเครื่องได้แม้ webhook เข้ามาไม่ถึง localhost; จำกัดไม่เกินทุก 3 วินาทีต่อ payment
 */
export async function refreshPending(paymentId: string, force = false) {
  const now = Date.now();
  if (!force && now - (lastRefresh.get(paymentId) ?? 0) < 3000) return;
  lastRefresh.set(paymentId, now);
  if (lastRefresh.size > 5000) lastRefresh.clear();

  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p || p.status !== "PENDING" || !p.providerChargeId || p.providerChargeId.startsWith("pending:")) {
    // charge สร้างไม่สำเร็จค้างไว้นานแล้ว
    if (p?.status === "PENDING" && p.providerChargeId?.startsWith("pending:") && now - p.createdAt.getTime() > 5 * 60 * 1000)
      await prisma.payment.updateMany({
        where: { id: p.id, status: "PENDING" },
        data: { status: "FAILED", failureCode: "abandoned", failureMessage: "การชำระเงินไม่สำเร็จ" },
      });
    return;
  }
  if (p.provider === "MOCK") {
    // mock: QR หมดอายุตามเวลาเอง
    if (p.expiresAt && p.expiresAt.getTime() < now)
      await prisma.payment.updateMany({
        where: { id: p.id, status: "PENDING" },
        data: { status: "EXPIRED", failureCode: "expired", failureMessage: "QR หมดอายุ กรุณาสร้าง QR ใหม่" },
      });
    return;
  }
  try {
    const charge = await providerFor(p.provider).retrieveCharge(p.providerChargeId);
    await settlePayment(charge, p.provider);
  } catch (e) {
    console.warn("[charge] refresh failed", e instanceof Error ? e.message : e);
  }
}

/** โหมดทดสอบ: ทำให้ charge ล่าสุดสำเร็จ/ล้มเหลว (ปุ่ม "จำลองสแกนจ่าย") */
export async function simulateLatest(subscriptionId: string, outcome: "success" | "fail", baseUrl: string) {
  const c = await getCheckout(subscriptionId);
  if (!c?.last || c.last.status !== "PENDING" || !c.last.providerChargeId)
    throw new ChargeError("ไม่มีรายการที่รอชำระ");
  const provider = providerFor(c.last.provider);
  if (!provider.isTestMode || !provider.simulate) throw new ChargeError("ใช้ได้เฉพาะโหมดทดสอบ", 403);
  try {
    await provider.simulate(c.last.providerChargeId, outcome, { baseUrl });
  } catch (e) {
    console.error("[charge] simulate failed", e);
    throw new ChargeError(
      "จำลองไม่สำเร็จ ลองกด Mark as paid ที่ charge นี้ใน Omise dashboard (test mode) แทน",
      502
    );
  }
  if (provider.name !== "MOCK") await refreshPending(c.last.id, true);
}
