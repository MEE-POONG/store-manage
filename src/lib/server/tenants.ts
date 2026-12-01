import { prisma } from "./prisma";

/** ร้านที่ค้างจ่ายเกินเวลานี้ ปล่อย slug ให้คนอื่นจองได้ */
export const PENDING_SLUG_HOLD_MINUTES = 60;

/**
 * slug ถูกใช้หรือไม่ ถ้าร้านเดิมค้างสถานะรอจ่ายเกินเวลา และไม่มีการจ่ายสำเร็จ จะลบทิ้งเพื่อปล่อย slug
 */
export async function isSlugTaken(slug: string): Promise<boolean> {
  const t = await prisma.tenant.findUnique({ where: { slug }, include: { subscriptions: { include: { payments: true } } } });
  if (!t) return false;
  if (t.status !== "PENDING_PAYMENT") return true;
  const cutoff = Date.now() - PENDING_SLUG_HOLD_MINUTES * 60 * 1000;
  const payments = t.subscriptions.flatMap((s) => s.payments);
  const busy = payments.some((p) => p.status === "SUCCESSFUL" || (p.status === "PENDING" && p.createdAt.getTime() > cutoff));
  if (busy || t.createdAt.getTime() > cutoff) return true;
  await releasePendingTenant(t.id);
  return false;
}

async function releasePendingTenant(tenantId: string) {
  await prisma.$transaction(async (tx) => {
    const subs = await tx.subscription.findMany({ where: { tenantId }, select: { id: true } });
    const subIds = subs.map((s) => s.id);
    await tx.payment.deleteMany({ where: { subscriptionId: { in: subIds } } });
    await tx.subscription.deleteMany({ where: { tenantId } });
    await tx.tenant.deleteMany({ where: { id: tenantId, status: "PENDING_PAYMENT" } });
  });
}

/** subscription ล่าสุดของร้าน */
export function latestSubscription(tenantId: string) {
  return prisma.subscription.findFirst({ where: { tenantId }, orderBy: { createdAt: "desc" } });
}
