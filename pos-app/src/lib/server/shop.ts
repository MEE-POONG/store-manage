import { headers } from "next/headers";
import type { Branch, Employee, Shop } from "@sabaipos/pos-db";
import { db } from "./db";
import { slugFromHost } from "./host";
import { accessOf, getEntitlement, type Entitlement } from "./entitlement";
import { readSession, type SessionCtx } from "./session";
import { ApiError } from "./errors";
import { permissionsFor, roleFromDb } from "@/lib/shared/permissions";
import type { RolePermissions } from "@/types/pos";

export async function currentSlug(): Promise<string | null> {
  return slugFromHost((await headers()).get("host"));
}

export async function findShopBySlug(slug: string | null): Promise<Shop | null> {
  if (!slug) return null;
  return db.shop.findUnique({ where: { slug } });
}

/** สาขาที่ผู้ใช้คนนี้เข้าได้ (เจ้าของ = ทุกสาขาที่เปิดอยู่) */
export async function allowedBranches(shopId: string, emp: Employee): Promise<Branch[]> {
  const all = await db.branch.findMany({ where: { shopId, isActive: true }, orderBy: { no: "asc" } });
  if (emp.role === "OWNER") return all;
  return all.filter((b) => emp.branchIds.includes(b.id));
}

export interface ApiCtx extends SessionCtx {
  shop: Shop;
  branch: Branch;
  perms: RolePermissions;
  ent: Entitlement | null;
  entStale: boolean;
  pastDue: boolean;
}

/** ตรวจ origin ของคำขอที่เปลี่ยนข้อมูล (กัน CSRF): Origin ต้องเป็น host เดียวกับร้าน */
export async function assertSameOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("host");
  if (!origin) return; // fetch จากหน้าเดียวกันบางเบราว์เซอร์ไม่ส่ง Origin กับ GET; POST ส่งเสมอ (cookie เป็น SameSite=Lax อีกชั้น)
  try {
    if (new URL(origin).host !== host) throw new Error();
  } catch {
    throw new ApiError(403, "origin ไม่ถูกต้อง", "forbidden");
  }
}

/** ใช้ใน API ของหน้าร้าน: ต้องมีร้าน + session + ร้านใช้งานได้ */
export async function requireApi(): Promise<ApiCtx> {
  const shop = await findShopBySlug(await currentSlug());
  if (!shop) throw new ApiError(404, "ไม่พบร้าน", "not_found");
  const s = await readSession(shop);
  if (!s) throw new ApiError(401, "กรุณาเข้าสู่ระบบอีกครั้ง", "unauthorized");
  const { ent, stale } = await getEntitlement(shop);
  const fresh = await db.shop.findUniqueOrThrow({ where: { id: shop.id } });
  const access = accessOf(fresh, ent);
  if (!access.ok) throw new ApiError(403, "ร้านนี้ถูกระงับการใช้งาน", "suspended", { reason: access.reason });

  let branch = await db.branch.findFirst({ where: { id: s.session.branchId, shopId: shop.id, isActive: true } });
  const allowed = await allowedBranches(shop.id, s.employee);
  if (!branch || !allowed.some((b) => b.id === branch!.id)) {
    branch = allowed[0] ?? null;
    // สาขาที่ผูกไว้ถูกปิดหมด: ให้หน้าจอออกจากระบบเครื่องนี้ (code แยก ไม่ใช่ forbidden ทั่วไป)
    if (!branch) throw new ApiError(403, "บัญชีนี้ยังไม่ได้ผูกกับสาขาที่เปิดอยู่ ติดต่อเจ้าของร้าน", "no_branch");
    await db.posSession.update({ where: { id: s.session.id }, data: { branchId: branch.id } });
  }
  return {
    ...s,
    shop: fresh,
    branch,
    perms: permissionsFor(roleFromDb(s.employee.role)),
    ent,
    entStale: stale,
    pastDue: access.pastDue,
  };
}
