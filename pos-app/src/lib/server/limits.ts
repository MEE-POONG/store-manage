import type { Shop } from "@sabaipos/pos-db";
import { db } from "./db";
import { ApiError } from "./errors";
import { manageUrlOf, type Entitlement } from "./entitlement";

/** การใช้งานจริงของร้าน (ตาม /usage ในสัญญา): สาขาที่เปิด, ผู้ใช้ที่เปิดใช้งาน (รวมเจ้าของ), สินค้าที่ยังไม่ลบ */
export async function usageOf(shopId: string) {
  const [branches, employees, products] = await Promise.all([
    db.branch.count({ where: { shopId, isActive: true } }),
    db.employee.count({ where: { shopId, isActive: true, deletedAt: null } }),
    db.product.count({ where: { shopId, deletedAt: null } }),
  ]);
  return { branches, employees, products };
}

export type LimitKind = "branches" | "employees" | "products";
const LABEL: Record<LimitKind, string> = { branches: "สาขา", employees: "ผู้ใช้งาน", products: "สินค้า" };

export function limitOf(shop: Shop, kind: LimitKind): number | null {
  if (kind === "branches") return shop.plan.branchLimit ?? null;
  if (kind === "employees") return shop.plan.employeeLimit ?? null;
  return shop.plan.productLimit ?? null;
}

/** เพิ่มได้อีก `adding` รายการไหม ไม่ได้ = โยน 402 พร้อมลิงก์อัปเกรด */
export async function assertWithinLimit(shop: Shop, kind: LimitKind, adding = 1) {
  const limit = limitOf(shop, kind);
  if (limit == null) return;
  const used = (await usageOf(shop.id))[kind];
  if (used + adding > limit) {
    throw new ApiError(
      402,
      `แพ็กเกจ ${shop.plan.name} ใช้${LABEL[kind]}ได้สูงสุด ${limit.toLocaleString("th-TH")} รายการ (ใช้อยู่ ${used.toLocaleString("th-TH")}) อัปเกรดแพ็กเกจเพื่อเพิ่ม`,
      "limit",
      { kind, limit, used, manageUrl: manageUrlOf(shop.entitlement as Entitlement | null) }
    );
  }
}
