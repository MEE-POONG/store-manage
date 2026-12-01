import type { AdminUser, Plan, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { audit, can } from "./admin";
import { enqueueJob, kickProvisioning } from "./provisioning";
import { ActionError } from "./tenant-actions";

export interface PlanInput {
  code?: unknown;
  name?: unknown;
  tagline?: unknown;
  monthlyPrice?: unknown; // บาท
  yearlyPrice?: unknown; // บาท
  branches?: unknown; // ว่าง = ไม่จำกัด
  employees?: unknown;
  products?: unknown;
  features?: unknown; // string[] หรือข้อความหลายบรรทัด
  highlight?: unknown;
  isActive?: unknown;
  sortOrder?: unknown;
  reason?: unknown;
}

const satang = (v: unknown, label: string) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 20 || n > 1_000_000) throw new ActionError(`${label}ต้องอยู่ระหว่าง 20 ถึง 1,000,000 บาท`);
  return Math.round(n * 100);
};
const limit = (v: unknown, label: string) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1 || n > 1_000_000) throw new ActionError(`${label}ต้องเป็นตัวเลข 1 ขึ้นไป หรือเว้นว่าง = ไม่จำกัด`);
  return n;
};
const text = (v: unknown, label: string, max: number, min = 1) => {
  const s = String(v ?? "").trim();
  if (s.length < min || s.length > max) throw new ActionError(`${label}ต้องยาว ${min}-${max} ตัวอักษร`);
  return s;
};

function parse(input: PlanInput) {
  const featuresRaw = Array.isArray(input.features) ? input.features : String(input.features ?? "").split("\n");
  const features = featuresRaw.map((f) => String(f).trim()).filter(Boolean).slice(0, 20).map((f) => f.slice(0, 120));
  const monthlyPrice = satang(input.monthlyPrice, "ราคารายเดือน");
  const yearlyPrice = satang(input.yearlyPrice, "ราคารายปี");
  if (yearlyPrice > monthlyPrice * 12) throw new ActionError("ราคารายปีไม่ควรแพงกว่ารายเดือน x 12");
  const sortOrder = Math.floor(Number(input.sortOrder ?? 0));
  return {
    name: text(input.name, "ชื่อแพ็กเกจ", 40),
    tagline: text(input.tagline, "คำอธิบายสั้น", 120, 0),
    monthlyPrice,
    yearlyPrice,
    limits: {
      branches: limit(input.branches, "จำนวนสาขา"),
      employees: limit(input.employees, "จำนวนพนักงาน"),
      products: limit(input.products, "จำนวนสินค้า"),
    },
    features,
    highlight: input.highlight === true,
    isActive: input.isActive !== false,
    sortOrder: Number.isFinite(sortOrder) ? Math.max(0, Math.min(sortOrder, 999)) : 0,
  };
}

const snapshot = (p: Plan) => ({
  name: p.name,
  tagline: p.tagline,
  monthlyPrice: p.monthlyPrice,
  yearlyPrice: p.yearlyPrice,
  limits: p.limits,
  features: p.features,
  highlight: p.highlight,
  isActive: p.isActive,
  sortOrder: p.sortOrder,
});

function reasonOf(input: PlanInput) {
  const r = String(input.reason ?? "").trim().slice(0, 500);
  if (r.length < 3) throw new ActionError("กรุณากรอกเหตุผล (อย่างน้อย 3 ตัวอักษร)");
  return r;
}

/** ตั้ง highlight ได้ทีละแพลน */
async function clearOtherHighlights(tx: Prisma.TransactionClient, code: string) {
  await tx.plan.updateMany({ where: { code: { not: code }, highlight: true }, data: { highlight: false } });
}

export async function createPlan(admin: AdminUser, input: PlanInput) {
  if (!can(admin.role, "plan.update")) throw new ActionError("สิทธิ์ของคุณทำรายการนี้ไม่ได้", 403);
  const code = String(input.code ?? "").trim().toLowerCase();
  if (!/^[a-z0-9-]{2,30}$/.test(code)) throw new ActionError("รหัสแพ็กเกจใช้ a-z 0-9 และ - ยาว 2-30 ตัว");
  const reason = reasonOf(input);
  const data = parse(input);
  return prisma.$transaction(async (tx) => {
    if (await tx.plan.findUnique({ where: { code } })) throw new ActionError("มีรหัสแพ็กเกจนี้แล้ว", 409);
    if (data.highlight) await clearOtherHighlights(tx, code);
    const plan = await tx.plan.create({ data: { code, ...data } });
    await audit(tx, { adminId: admin.id, action: "plan.create", targetType: "plan", targetId: code, reason, after: snapshot(plan) });
    return plan;
  });
}

/**
 * แก้แพลน: ร้านที่สมัครไว้แล้วจ่ายราคาเดิม (ล็อกไว้ที่ Subscription.price)
 * ก่อนเปลี่ยนราคา เติม price ให้ subscription เก่าที่ยังไม่มีค่า (ใช้ราคาเดิม) กันราคาขึ้นตามโดยไม่ตั้งใจ
 * เปลี่ยนโควตา (limits): ส่ง update_plan ให้ POS ของทุกร้านที่ใช้แพลนนี้
 */
export async function updatePlan(admin: AdminUser, code: string, input: PlanInput) {
  if (!can(admin.role, "plan.update")) throw new ActionError("สิทธิ์ของคุณทำรายการนี้ไม่ได้", 403);
  const reason = reasonOf(input);
  const data = parse(input);
  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.plan.findUnique({ where: { code } });
    if (!before) throw new ActionError("ไม่พบแพ็กเกจ", 404);
    let locked = 0;
    if (before.monthlyPrice !== data.monthlyPrice || before.yearlyPrice !== data.yearlyPrice) {
      const noPrice = { OR: [{ price: null }, { price: { isSet: false } }] };
      const m = await tx.subscription.updateMany({
        where: { planCode: code, billingCycle: "MONTHLY", ...noPrice },
        data: { price: before.monthlyPrice },
      });
      const y = await tx.subscription.updateMany({
        where: { planCode: code, billingCycle: "YEARLY", ...noPrice },
        data: { price: before.yearlyPrice },
      });
      locked = m.count + y.count;
    }
    const lim = (l: Plan["limits"]) => JSON.stringify([l.branches ?? null, l.employees ?? null, l.products ?? null]);
    let pushed = 0;
    if (lim(before.limits) !== lim(data.limits)) {
      const subs = await tx.subscription.findMany({
        where: { planCode: code, status: { in: ["ACTIVE", "PAST_DUE"] } },
        select: { tenantId: true },
      });
      const tenants = await tx.tenant.findMany({
        where: { id: { in: subs.map((s) => s.tenantId) }, posTenantRef: { not: null }, status: { not: "CANCELED" } },
        select: { id: true },
      });
      for (const t of tenants) await enqueueJob(tx, t.id, "update_plan", { reason: "plan_limits_changed" });
      pushed = tenants.length;
    }
    if (data.highlight) await clearOtherHighlights(tx, code);
    const plan = await tx.plan.update({ where: { code }, data });
    await audit(tx, {
      adminId: admin.id,
      action: "plan.update",
      targetType: "plan",
      targetId: code,
      reason,
      before: snapshot(before),
      after: { ...snapshot(plan), lockedSubscriptions: locked, posUpdates: pushed },
    });
    return { plan, locked, pushed };
  });
  if (result.pushed) kickProvisioning();
  return result;
}
