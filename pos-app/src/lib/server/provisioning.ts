import type { Prisma } from "@sabaipos/pos-db";
import { db, isUniqueViolation, withRetry } from "./db";
import { isValidSlug } from "./host";
import { usageOf } from "./limits";

/**
 * ฝั่งรับคำสั่งจากเว็บเช่าแพลน (สัญญา v1: docs/pos-contract.yaml)
 * ทุกคำสั่งทำซ้ำได้ ผลไม่เปลี่ยน; ส่งผลเป็น { status, body } ให้ route ตอบตรง ๆ
 */
export interface Res {
  status: number;
  body: Record<string, unknown>;
}

type Json = Record<string, unknown>;
const o = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const s = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const intOrNull = (v: unknown) => (v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : null);

function planFrom(v: unknown) {
  const p = o(v);
  const l = o(p.limits);
  if (!s(p.code)) return null;
  return {
    code: s(p.code, 40),
    name: s(p.name, 80) || s(p.code, 40),
    branchLimit: intOrNull(l.branches),
    employeeLimit: intOrNull(l.employees),
    productLimit: intOrNull(l.products),
  };
}

const dateOrNull = (v: unknown) => {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};

async function log(tenantId: string, action: string, requestId: string | null, detail?: Prisma.InputJsonValue) {
  await db.provisioningLog.create({ data: { tenantId, action, requestId, detail } });
}

export async function createTenant(input: Json, requestId: string | null): Promise<Res> {
  const tenantId = s(input.tenantId, 64);
  const slug = s(input.slug, 63).toLowerCase();
  const missing = ["tenantId", "slug", "name", "plan", "owner", "store", "firstBranch"].filter((k) => input[k] == null || input[k] === "");
  if (missing.length) return { status: 422, body: { error: `missing: ${missing.join(",")}` } };
  if (!isValidSlug(slug)) return { status: 422, body: { error: "invalid slug" } };
  const plan = planFrom(input.plan);
  if (!plan) return { status: 422, body: { error: "invalid plan" } };
  const owner = o(input.owner);
  const ownerEmail = s(owner.email, 200).toLowerCase();
  if (!ownerEmail) return { status: 422, body: { error: "missing owner.email" } };

  const existing = await db.shop.findUnique({ where: { tenantId } });
  if (existing) return { status: 200, body: { posTenantRef: existing.id, created: false } };
  const clash = await db.shop.findUnique({ where: { slug } });
  if (clash) return { status: 422, body: { error: "slug already used by another tenant" } };

  const st = o(input.store);
  const addr = o(st.address);
  const vatRegistered = st.vatRegistered === true;
  const fb = o(input.firstBranch);
  const name = s(input.name, 100);

  try {
    const shop = await withRetry(() =>
      db.$transaction(async (tx) => {
        const shop = await tx.shop.create({
          data: {
            tenantId,
            slug,
            name,
            status: "ACTIVE",
            plan,
            currentPeriodEnd: dateOrNull(input.currentPeriodEnd),
            ownerEmail,
            store: {
              shopType: s(st.shopType, 20) || "retail",
              phone: s(st.phone, 30),
              addressLine: s(addr.line1, 300),
              subdistrict: s(addr.subdistrict, 80),
              district: s(addr.district, 80),
              province: s(addr.province, 80),
              postcode: s(addr.postcode, 10),
              promptPayId: s(st.promptPayId, 20).replace(/\D/g, ""),
              vatRegistered,
              taxpayerName: s(st.taxpayerName, 150),
              taxId: s(st.taxId, 13).replace(/\D/g, ""),
              rdBranchCode: s(st.rdBranchCode, 5) || "00000",
              // ร้านที่ไม่ได้จด VAT เก็บภาษีมูลค่าเพิ่มไม่ได้
              vatRate: vatRegistered ? Math.min(30, Math.max(0, Number(st.vatRate ?? 7) || 0)) : 0,
              vatIncluded: s(st.vatMode) !== "excluded",
              receiptFooter: s(st.receiptFooter, 300) || "ขอบคุณที่ใช้บริการ",
              defaultOpeningCash: 1000,
            },
          },
        });
        // สาขาที่ 1 = B01 (ร้านเปล่า: ไม่มีสินค้า/หมวดหมู่/บิล)
        const branch = await tx.branch.create({
          // เบอร์/ที่อยู่สาขาเว้นว่าง = ใช้ของร้าน (ไม่คัดลอก ไม่งั้นแก้เบอร์ร้านแล้วใบเสร็จยังเป็นเบอร์เดิม)
          data: { shopId: shop.id, no: 1, code: "B01", name: s(fb.name, 80) || "สาขาหลัก" },
        });
        await tx.employee.create({
          data: {
            shopId: shop.id,
            code: "EMP-001",
            name: s(owner.name, 80) || "เจ้าของร้าน",
            role: "OWNER",
            phone: s(owner.phone, 20),
            email: ownerEmail,
            isAccountOwner: true,
            branchIds: [branch.id],
            avatarColor: "bg-emerald-600",
            pinHash: null,
            deletedAt: null,
          },
        });
        return shop;
      })
    );
    await log(tenantId, "create", requestId, { slug, plan: plan.code });
    return { status: 201, body: { posTenantRef: shop.id, created: true } };
  } catch (e) {
    // ส่งมาพร้อมกันสองครั้ง: ครั้งที่สองชน unique -> ตอบแบบเรียกซ้ำ
    if (isUniqueViolation(e)) {
      const again = await db.shop.findUnique({ where: { tenantId } });
      if (again) return { status: 200, body: { posTenantRef: again.id, created: false } };
      return { status: 422, body: { error: "slug already used by another tenant" } };
    }
    throw e;
  }
}

async function shopOf(tenantId: string) {
  return db.shop.findUnique({ where: { tenantId } });
}

/** คำสั่งที่เปลี่ยนสถานะร้าน: ล้าง cache สิทธิ์ เพื่อถามเว็บเช่าแพลนใหม่ครั้งหน้า */
export async function tenantAction(tenantId: string, action: string, input: Json, requestId: string | null): Promise<Res> {
  const shop = await shopOf(tenantId);
  if (!shop) return { status: 404, body: { error: "tenant not found" } };
  const reset = { entitlementAt: null };
  let status = shop.status;
  switch (action) {
    case "plan": {
      const plan = planFrom(input.plan);
      if (!plan) return { status: 422, body: { error: "missing plan" } };
      const cpe = "currentPeriodEnd" in input ? dateOrNull(input.currentPeriodEnd) : shop.currentPeriodEnd;
      await db.shop.update({ where: { id: shop.id }, data: { plan, currentPeriodEnd: cpe, ...reset } });
      break;
    }
    case "suspend":
      if (shop.status !== "CANCELED") status = "SUSPENDED";
      await db.shop.update({ where: { id: shop.id }, data: { status, suspendReason: s(input.reason, 200) || null, ...reset } });
      break;
    case "resume": {
      if (shop.status === "CANCELED") return { status: 422, body: { error: "tenant canceled" } };
      status = "ACTIVE";
      const cpe = "currentPeriodEnd" in input ? dateOrNull(input.currentPeriodEnd) : shop.currentPeriodEnd;
      await db.shop.update({ where: { id: shop.id }, data: { status, suspendReason: null, currentPeriodEnd: cpe, ...reset } });
      break;
    }
    case "cancel":
      status = "CANCELED";
      // ข้อมูลร้านยังเก็บไว้ (ไม่ลบ) แค่เข้าใช้งานไม่ได้
      await db.shop.update({
        where: { id: shop.id },
        data: { status, canceledAt: shop.canceledAt ?? new Date(), suspendReason: s(input.reason, 200) || null, ...reset },
      });
      break;
    default:
      return { status: 404, body: { error: "unknown endpoint" } };
  }
  await log(tenantId, action === "plan" ? "update_plan" : action, requestId, input as Prisma.InputJsonValue);
  return { status: 200, body: { ok: true, status: status.toLowerCase() } };
}

export async function tenantUsage(tenantId: string): Promise<Res> {
  const shop = await shopOf(tenantId);
  if (!shop) return { status: 404, body: { error: "tenant not found" } };
  const u = await usageOf(shop.id);
  return { status: 200, body: { activeBranches: u.branches, employees: u.employees, products: u.products } };
}
