import type { Shop } from "@sabaipos/pos-db";
import { db } from "./db";
import { entitlementTtlMs, planRentalUrl, planRentalPublicUrl } from "./env";
import { signHeaders } from "./signature";

/** ผลจาก GET /api/internal/v1/tenants/{slug}/entitlement ของเว็บเช่าแพลน (สัญญา v1) */
export interface Entitlement {
  tenantId?: string;
  status?: string; // pending_payment | provisioning | active | past_due | suspended | canceled
  active?: boolean;
  planCode?: string;
  planName?: string;
  limits?: { branches: number | null; employees: number | null; products: number | null };
  currentPeriodEnd?: string | null;
  manageUrl?: string;
  checkedAt?: string;
}

export interface EntitlementView {
  ent: Entitlement | null;
  /** true = ติดต่อเว็บเช่าแพลนไม่ได้ ใช้ค่าล่าสุดที่จำไว้ */
  stale: boolean;
}

async function fetchEntitlement(slug: string): Promise<{ ok: true; data: Entitlement } | { ok: false; notFound?: boolean }> {
  const p = `/api/internal/v1/tenants/${encodeURIComponent(slug)}/entitlement`;
  try {
    const r = await fetch(planRentalUrl() + p, {
      headers: { ...signHeaders("GET", p, ""), accept: "application/json", "X-Pos-Contract": "1" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (r.status === 404) return { ok: false, notFound: true };
    if (!r.ok) return { ok: false };
    return { ok: true, data: (await r.json()) as Entitlement };
  } catch {
    return { ok: false };
  }
}

/**
 * สิทธิ์ของร้านจากเว็บเช่าแพลน: cache ในฐานข้อมูล 5 นาที (ใช้ได้หลายเครื่อง/หลัง restart)
 * เรียกไม่ได้ -> ใช้ค่าเดิมต่อ (ร้านต้องขายได้แม้เว็บเช่าแพลนล่ม)
 * ได้ค่าใหม่ -> อัปเดตแพลน/ลิมิตของร้านตามนั้นด้วย
 */
export async function getEntitlement(shop: Shop, force = false): Promise<EntitlementView> {
  const cached = (shop.entitlement as Entitlement | null) ?? null;
  const fresh = shop.entitlementAt && Date.now() - shop.entitlementAt.getTime() < entitlementTtlMs();
  if (!force && fresh) return { ent: cached, stale: false };

  const r = await fetchEntitlement(shop.slug);
  if (!r.ok) {
    if (r.notFound) {
      // เว็บเช่าแพลนไม่รู้จักร้านนี้แล้ว: ถือว่าใช้งานไม่ได้
      const ent: Entitlement = { status: "canceled", active: false, checkedAt: new Date().toISOString() };
      await db.shop.update({ where: { id: shop.id }, data: { entitlement: ent as object, entitlementAt: new Date() } });
      return { ent, stale: false };
    }
    return { ent: cached, stale: true };
  }
  const ent = r.data;
  const data: Record<string, unknown> = { entitlement: ent as object, entitlementAt: new Date() };
  if (ent.limits && ent.planCode) {
    data.plan = {
      code: ent.planCode,
      name: ent.planName || ent.planCode,
      branchLimit: ent.limits.branches ?? null,
      employeeLimit: ent.limits.employees ?? null,
      productLimit: ent.limits.products ?? null,
    };
  }
  if (ent.currentPeriodEnd !== undefined) data.currentPeriodEnd = ent.currentPeriodEnd ? new Date(ent.currentPeriodEnd) : null;
  await db.shop.update({ where: { id: shop.id }, data });
  return { ent, stale: false };
}

export type Access =
  | { ok: true; pastDue: boolean }
  | { ok: false; reason: "suspended" | "canceled" | "not_ready" };

/** ใช้งานได้ไหม: สถานะในฐานข้อมูล POS (จากคำสั่ง suspend/cancel) และสิทธิ์จากเว็บเช่าแพลน ต้องผ่านทั้งคู่ */
export function accessOf(shop: Shop, ent: Entitlement | null): Access {
  if (shop.status === "CANCELED" || ent?.status === "canceled") return { ok: false, reason: "canceled" };
  if (shop.status === "SUSPENDED" || ent?.status === "suspended") return { ok: false, reason: "suspended" };
  if (ent && ent.active === false) return { ok: false, reason: ent.status === "pending_payment" || ent.status === "provisioning" ? "not_ready" : "suspended" };
  return { ok: true, pastDue: ent?.status === "past_due" };
}

export function manageUrlOf(ent: Entitlement | null) {
  return ent?.manageUrl || `${planRentalPublicUrl()}/account`;
}
