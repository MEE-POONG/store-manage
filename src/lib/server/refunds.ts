import crypto from "node:crypto";
import type { AdminUser, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { audit, can } from "./admin";
import { providerFor } from "./providers";
import { ProviderError } from "./providers/types";
import { issueCreditNote } from "./invoices";
import { enqueueJob, kickProvisioning } from "./provisioning";
import { sendMail, mailFmt } from "./mail";
import { ActionError } from "./tenant-actions";

export interface RefundRecord {
  id: string;
  amount: number;
  at: string;
  adminId: string;
  creditNoteId: string | null;
  reason: string;
}

/**
 * คืนเงิน (SUPER เท่านั้น)
 * 1) จองยอดคืนใน DB ก่อนแบบมีเงื่อนไข (refundedAmount ต้องเท่าเดิม) กันกดซ้ำ/คืนเกิน
 * 2) เรียก provider คืนเงิน ถ้าพังคืนยอดที่จองไว้
 * 3) transaction: บันทึก refund + ออกใบลดหนี้อ้างอิงใบกำกับเดิม + audit (+ ยกเลิกร้านถ้าเลือก)
 */
export async function refundPayment(
  admin: AdminUser,
  paymentId: string,
  input: { amount?: unknown; reason?: unknown; cancelTenant?: unknown; manual?: unknown }
) {
  if (!can(admin.role, "payment.refund")) throw new ActionError("สิทธิ์ของคุณทำรายการนี้ไม่ได้", 403);
  if (!/^[a-f0-9]{24}$/.test(paymentId)) throw new ActionError("ไม่พบรายการชำระเงิน", 404);
  const reason = String(input.reason ?? "").trim().slice(0, 500);
  if (reason.length < 3) throw new ActionError("กรุณากรอกเหตุผล (อย่างน้อย 3 ตัวอักษร)");
  const amount = Math.round(Number(input.amount));
  const cancelTenant = input.cancelTenant === true;
  // manual = ทีมงานคืนเงินนอกระบบแล้ว (เช่น โอนคืนรายการพร้อมเพย์) บันทึก + ออกใบลดหนี้อย่างเดียว ไม่เรียก provider
  const manual = input.manual === true;

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { subscription: { include: { tenant: { include: { owner: true } } } } },
  });
  if (!payment) throw new ActionError("ไม่พบรายการชำระเงิน", 404);
  if (payment.status !== "SUCCESSFUL") throw new ActionError("คืนเงินได้เฉพาะรายการที่ชำระสำเร็จและยังคืนไม่ครบ");
  if (!manual && !payment.providerChargeId) throw new ActionError("รายการนี้ไม่มีเลข charge คืนเงินไม่ได้");
  const remaining = payment.amount - payment.refundedAmount;
  if (remaining <= 0) throw new ActionError("รายการนี้คืนเงินครบแล้ว หรือกำลังคืนเงินอยู่ กรุณาโหลดหน้าใหม่", 409);
  if (!Number.isFinite(amount) || amount < 100 || amount > remaining)
    throw new ActionError(`ยอดคืนต้องอยู่ระหว่าง 1 ถึง ${(remaining / 100).toFixed(2)} บาท`);

  // 1) จองยอด
  const reserved = await prisma.payment.updateMany({
    where: { id: payment.id, status: "SUCCESSFUL", refundedAmount: payment.refundedAmount },
    data: { refundedAmount: { increment: amount } },
  });
  if (!reserved.count) throw new ActionError("รายการนี้เพิ่งถูกแก้ไข กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง", 409);

  // 2) provider
  let refundId: string;
  try {
    refundId = manual
      ? `manual:${crypto.randomUUID()}`
      : (await providerFor(payment.provider).refund(payment.providerChargeId!, amount)).id;
  } catch (e) {
    await prisma.payment.update({ where: { id: payment.id }, data: { refundedAmount: { decrement: amount } } });
    const msg = e instanceof ProviderError ? e.userMessage : "ระบบชำระเงินคืนเงินไม่สำเร็จ";
    console.error("[refund] provider error", e instanceof Error ? e.message : e);
    throw new ActionError(msg, 502);
  }

  // 3) บันทึก (ถ้าขั้นนี้พัง เงินคืนไปแล้ว: log ไว้ให้ทีมงานตาม)
  const tenant = payment.subscription.tenant;
  const full = payment.refundedAmount + amount >= payment.amount;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const original = await tx.invoice.findFirst({
        where: { paymentId: payment.id, kind: { not: "credit_note" } },
        orderBy: { issuedAt: "asc" },
      });
      const cn = original ? await issueCreditNote(tx, original, amount, reason, payment.refundedAmount) : null;
      const rec: RefundRecord = {
        id: refundId,
        amount,
        at: new Date().toISOString(),
        adminId: admin.id,
        creditNoteId: cn?.id ?? null,
        reason,
      };
      const prev = Array.isArray(payment.refunds) ? (payment.refunds as unknown as RefundRecord[]) : [];
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          refunds: [...prev, rec] as unknown as Prisma.InputJsonValue,
          refundedAt: new Date(),
          ...(full ? { status: "REFUNDED" } : {}),
        },
      });
      let canceled = false;
      if (cancelTenant && tenant.status !== "CANCELED") {
        const now = new Date();
        await tx.subscription.update({
          where: { id: payment.subscriptionId },
          data: { status: "CANCELED", canceledAt: now, cancelAtPeriodEnd: false, currentPeriodEnd: now },
        });
        await tx.tenant.update({ where: { id: tenant.id }, data: { status: "CANCELED", suspendReason: null } });
        await enqueueJob(tx, tenant.id, "cancel", { reason: "refund" });
        canceled = true;
      }
      await audit(tx, {
        adminId: admin.id,
        action: "payment.refund",
        targetType: "tenant",
        targetId: tenant.id,
        reason,
        before: { paymentId: payment.id, status: payment.status, refundedAmount: payment.refundedAmount, tenantStatus: tenant.status },
        after: {
          paymentId: payment.id,
          refundId,
          manual,
          amount,
          status: full ? "REFUNDED" : "SUCCESSFUL",
          refundedAmount: payment.refundedAmount + amount,
          creditNote: cn?.number ?? null,
          tenantStatus: canceled ? "CANCELED" : tenant.status,
        },
      });
      return { refundId, creditNoteId: cn?.id ?? null, creditNote: cn?.number ?? null, full, canceled };
    });
    if (result.canceled) kickProvisioning();
    await sendMail({
      to: tenant.owner.email,
      kind: "refund",
      tenantId: tenant.id,
      subject: `คืนเงิน ${mailFmt.baht(amount)} ร้าน ${tenant.name}`,
      body: [
        `เรียนคุณ ${tenant.owner.name}`,
        manual
          ? `เราได้บันทึกการคืนเงิน ${mailFmt.baht(amount)} ของร้าน ${tenant.name} (โอนคืนตามช่องทางที่ตกลงกับทีมงาน)`
          : `เราได้คืนเงิน ${mailFmt.baht(amount)} ให้รายการชำระเงินของร้าน ${tenant.name} แล้ว`,
        result.creditNote ? `ใบลดหนี้เลขที่ ${result.creditNote}` : "",
        result.canceled ? "บริการของร้านนี้ถูกยกเลิกแล้ว" : "",
        manual ? "" : "เงินจะกลับเข้าบัญชี/บัตรของคุณภายใน 7-14 วันทำการ ขึ้นกับธนาคาร",
      ].filter(Boolean).join("\n"),
    }).catch((e) => console.error("[refund] mail", e));
    return result;
  } catch (e) {
    console.error(`[refund] เงินคืนแล้ว (${refundId}) แต่บันทึกไม่สำเร็จ payment=${payment.id}`, e);
    throw new ActionError(`คืนเงินที่ผู้ให้บริการแล้ว (${refundId}) แต่บันทึกในระบบไม่สำเร็จ กรุณาแจ้งผู้ดูแลระบบ`, 500);
  }
}
