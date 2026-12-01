import { prisma } from "./prisma";
import { fromDbCycle } from "./billing";

export type CheckoutStatus = "pending" | "processing" | "failed" | "provisioning" | "completed";

/** ข้อมูลหน้า checkout จาก subscription id (null = ไม่พบ) */
export async function getCheckout(subscriptionId: string) {
  if (!/^[a-f0-9]{24}$/.test(subscriptionId)) return null;
  const sub = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    include: {
      tenant: { include: { owner: true } },
      payments: { where: { kind: "initial" }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!sub) return null;
  const plan = await prisma.plan.findUnique({ where: { code: sub.planCode } });
  if (!plan) return null;
  const last = sub.payments[0] ?? null;
  const cycle = fromDbCycle(sub.billingCycle);
  // ราคาที่ล็อกไว้ตอนสมัคร (ถ้ามี) ไม่เปลี่ยนตามการแก้ราคาแพลนภายหลัง
  const amount = sub.price ?? (cycle === "yearly" ? plan.yearlyPrice : plan.monthlyPrice);

  let status: CheckoutStatus = "pending";
  if (sub.tenant.status === "PROVISIONING") status = "provisioning"; // จ่ายแล้ว รอ POS สร้างร้าน
  else if (sub.tenant.status !== "PENDING_PAYMENT" && sub.status !== "INCOMPLETE") status = "completed";
  else if (last?.status === "PENDING") status = "processing";
  else if (last?.status === "FAILED" || last?.status === "EXPIRED") status = "failed";

  return { sub, tenant: sub.tenant, owner: sub.tenant.owner, plan, cycle, amount, last, status };
}
