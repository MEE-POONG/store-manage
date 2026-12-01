import crypto from "node:crypto";
import type { Prisma } from "@sabaipos/pos-db";
import { db, isUniqueViolation, withRetry } from "./db";
import type { ApiCtx } from "./shop";
import { allowedBranches } from "./shop";
import { ApiError, forbidden, invalid, notFound } from "./errors";
import { assertWithinLimit } from "./limits";
import { hashPin, PIN_RE, verifyPin } from "./pin";
import { rateLimit } from "./rate-limit";
import { buildBootstrap } from "./bootstrap";
import { toCategory, toDrawer, toProduct, toSale, toStockLog } from "./serialize";
import { computeTotals, round2, bangkokDateKey } from "@/lib/shared/money";
import { roleToDb } from "@/lib/shared/permissions";
import { normalizePromptPayId } from "@/lib/shared/promptpay";
import type { EmployeeRole, PaymentMethod } from "@/types/pos";

/**
 * คำสั่งทั้งหมดของหน้าร้าน (POST /api/pos/rpc { op, args })
 * ทุกคำสั่งกรองด้วย shopId ของ session เสมอ และตรวจสิทธิ์ตามบทบาทที่ server (ไม่เชื่อหน้าจอ)
 */

type Args = Record<string, unknown>;

// ---------- ตัวช่วยอ่านค่า ----------
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const oid = (v: unknown) => {
  const s = String(v ?? "");
  return /^[a-f0-9]{24}$/.test(s) ? s : null;
};
function num(v: unknown, name: string, { min = 0, max = 1e9, int = false } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw invalid(`${name} ไม่ถูกต้อง`);
  if (int && !Number.isInteger(n)) throw invalid(`${name} ต้องเป็นจำนวนเต็ม`);
  return n;
}
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const AVATAR = /^bg-[a-z]+-\d{3}$/;
const COLOR = /^(bg|text|border)-[a-z]+-\d{2,3}( (bg|text|border)-[a-z]+-\d{2,3})*$/;

async function audit(ctx: ApiCtx, action: string, detail?: Prisma.InputJsonValue) {
  await db.auditLog.create({
    data: { shopId: ctx.shop.id, branchId: ctx.branch.id, employeeId: ctx.employee.id, actor: ctx.employee.name, action, detail },
  });
}

function need(ok: boolean, msg?: string) {
  if (!ok) throw forbidden(msg);
}

/** ตรวจ PIN (กันเดา: 5 ครั้ง/5 นาที ต่อผู้ใช้ และ 30 ครั้ง/10 นาที ต่อร้าน) */
export async function checkPin(shopId: string, empId: string, pin: string): Promise<boolean> {
  const rl = rateLimit(`pin:${shopId}`, 30, 10 * 60_000);
  if (!rl.ok) throw new ApiError(429, `ใส่ PIN ผิดหลายครั้ง ลองใหม่ใน ${Math.ceil(rl.retryAfterSec / 60)} นาที`, "rate_limited");
  const e = await db.employee.findFirst({ where: { id: empId, shopId } });
  if (!e) return false;
  if (e.lockedUntil && e.lockedUntil > new Date())
    throw new ApiError(429, "ผู้ใช้นี้ถูกล็อกชั่วคราวเพราะใส่ PIN ผิดหลายครั้ง ลองใหม่ภายหลัง", "rate_limited");
  const ok = verifyPin(pin, e.pinHash);
  if (ok) {
    if (e.failedPins) await db.employee.update({ where: { id: e.id }, data: { failedPins: 0, lockedUntil: null } });
    return true;
  }
  const failed = e.failedPins + 1;
  await db.employee.update({
    where: { id: e.id },
    data: failed >= 5 ? { failedPins: 0, lockedUntil: new Date(Date.now() + 5 * 60_000) } : { failedPins: failed },
  });
  return false;
}

/** หาผู้อนุมัติ (เจ้าของ/ผู้จัดการ ที่ทำงานสาขานี้) จาก PIN */
async function findApprover(ctx: ApiCtx, pin: string) {
  if (!PIN_RE.test(pin)) return null;
  const rl = rateLimit(`approve:${ctx.shop.id}`, 20, 10 * 60_000);
  if (!rl.ok) throw new ApiError(429, "ใส่ PIN ผิดหลายครั้ง ลองใหม่ภายหลัง", "rate_limited");
  const cands = await db.employee.findMany({
    where: { shopId: ctx.shop.id, isActive: true, deletedAt: null, role: { in: ["OWNER", "MANAGER"] }, pinHash: { not: null } },
  });
  return (
    cands.find(
      (e) => (e.role === "OWNER" || e.branchIds.includes(ctx.branch.id)) && !(e.lockedUntil && e.lockedUntil > new Date()) && verifyPin(pin, e.pinHash)
    ) ?? null
  );
}

async function getStock(branchId: string, productId: string) {
  return (await db.stockLevel.findUnique({ where: { branchId_productId: { branchId, productId } } }))?.qty ?? 0;
}

// ---------- session ----------
async function selectBranch(ctx: ApiCtx, a: Args) {
  const id = oid(a.branchId);
  const allowed = await allowedBranches(ctx.shop.id, ctx.employee);
  if (!id || !allowed.some((b) => b.id === id)) throw forbidden("คุณไม่มีสิทธิ์เข้าสาขานี้");
  await db.posSession.update({ where: { id: ctx.session.id }, data: { branchId: id } });
  return { reload: true };
}

async function switchUser(ctx: ApiCtx, a: Args) {
  const id = oid(a.employeeId);
  const pin = str(a.pin, 6);
  const target = id ? await db.employee.findFirst({ where: { id, shopId: ctx.shop.id, deletedAt: null } }) : null;
  if (!target) throw notFound("ไม่พบข้อมูลพนักงาน");
  if (!target.isActive) throw invalid("บัญชีพนักงานนี้ถูกระงับการใช้งานชั่วคราว");
  if (target.role !== "OWNER" && !target.branchIds.includes(ctx.branch.id)) throw invalid(`${target.name} ไม่ได้ทำงานที่สาขานี้`);
  // เจ้าของร้านสลับไปเป็นคนอื่นได้โดยไม่ต้องใช้ PIN; นอกนั้นต้องใช้ PIN ของคนที่จะสลับไป
  const bypass = ctx.employee.role === "OWNER" && a.bypassPin === true;
  if (!bypass) {
    if (!target.pinHash) throw invalid(`${target.name} ยังไม่ได้ตั้ง PIN (เจ้าของร้านตั้งได้ที่เมนูพนักงาน)`);
    if (!(await checkPin(ctx.shop.id, target.id, pin))) throw invalid("รหัส PIN ไม่ถูกต้อง");
  }
  await db.posSession.update({ where: { id: ctx.session.id }, data: { employeeId: target.id } });
  await audit(ctx, "user.switch", { to: target.name, bypass });
  return { reload: true, message: `สลับผู้ใช้งานเป็น ${target.name} สำเร็จ` };
}

async function verifyApprover(ctx: ApiCtx, a: Args) {
  const ap = await findApprover(ctx, str(a.pin, 6));
  if (!ap) throw invalid("รหัส PIN ของเจ้าของร้านหรือผู้จัดการไม่ถูกต้อง");
  return { approver: { id: ap.id, name: ap.name, role: ap.role.toLowerCase() } };
}

// ---------- ขาย ----------
const METHODS: PaymentMethod[] = ["cash", "promptpay", "transfer", "card"];

async function createSale(ctx: ApiCtx, a: Args) {
  const clientRef = str(a.clientRef, 64);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clientRef)) throw invalid("clientRef ไม่ถูกต้อง");
  const method = String(a.paymentMethod) as PaymentMethod;
  if (!METHODS.includes(method)) throw invalid("วิธีชำระเงินไม่ถูกต้อง");
  const rawItems = Array.isArray(a.items) ? a.items : [];
  if (!rawItems.length || rawItems.length > 300) throw invalid("ไม่มีสินค้าในบิล");
  const qtyById = new Map<string, number>();
  for (const it of rawItems as Args[]) {
    const pid = oid(it.productId);
    if (!pid) throw invalid("รหัสสินค้าไม่ถูกต้อง");
    qtyById.set(pid, (qtyById.get(pid) ?? 0) + num(it.quantity, "จำนวน", { min: 1, max: 100000, int: true }));
  }
  const discountIn = num(a.discount ?? 0, "ส่วนลด", { max: 1e8 });
  const customerPhone = str(a.customerPhone, 20).replace(/[^\d+]/g, "") || null;

  const done = await db.sale.findUnique({ where: { shopId_clientRef: { shopId: ctx.shop.id, clientRef } } });
  if (done) return saleResult(ctx, done.id, true);

  // ปิดกะของวันนี้แล้ว = ห้ามขายต่อ (ยอดลิ้นชักที่นับปิดกะจะไม่ตรง) ต้องให้ผู้จัดการ/เจ้าของเปิดกะอีกครั้งก่อน
  const drawer = await db.cashDrawer.findUnique({ where: { branchId_dateKey: { branchId: ctx.branch.id, dateKey: bangkokDateKey() } } });
  if (drawer?.status === "closed")
    throw new ApiError(409, "ปิดกะของวันนี้แล้ว ขายต่อไม่ได้ ให้ผู้จัดการหรือเจ้าของร้านเปิดกะอีกครั้งที่ปุ่มลิ้นชัก", "drawer_closed");

  const products = await db.product.findMany({ where: { shopId: ctx.shop.id, id: { in: [...qtyById.keys()] }, deletedAt: null } });
  if (products.length !== qtyById.size) throw invalid("มีสินค้าที่ถูกลบไปแล้วในตะกร้า กรุณาลบออกแล้วลองใหม่");
  const inactive = products.find((p) => !p.isActive);
  if (inactive) throw invalid(`สินค้า "${inactive.name}" ปิดการขายอยู่`);

  const items = products.map((p) => {
    const quantity = qtyById.get(p.id)!;
    return {
      productId: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      price: p.price,
      cost: p.cost,
      quantity,
      unit: p.unit,
      subtotal: round2(p.price * quantity),
    };
  });
  const store = ctx.shop.store;
  const t = computeTotals({ lines: items, discount: discountIn, vatRate: store.vatRate, vatIncluded: store.vatIncluded });
  let cashReceived: number | null = null;
  let change: number | null = null;
  if (method === "cash") {
    cashReceived = a.cashReceived == null || a.cashReceived === "" ? t.total : round2(num(a.cashReceived, "เงินที่รับ", { max: 1e8 }));
    if (cashReceived < t.total) throw invalid("รับเงินสดไม่พอกับยอดชำระ");
    change = round2(cashReceived - t.total);
  }
  const totalCost = round2(items.reduce((s, i) => s + i.cost * i.quantity, 0));
  const actor = ctx.employee.name;

  try {
    const sale = await withRetry(() =>
      db.$transaction(async (tx) => {
        const logs: Prisma.StockLogCreateManyInput[] = [];
        for (const it of items) {
          const r = await tx.stockLevel.updateMany({
            where: { branchId: ctx.branch.id, productId: it.productId, qty: { gte: it.quantity } },
            data: { qty: { decrement: it.quantity } },
          });
          if (r.count !== 1) {
            const left = (await tx.stockLevel.findUnique({ where: { branchId_productId: { branchId: ctx.branch.id, productId: it.productId } } }))?.qty ?? 0;
            throw new ApiError(409, `สต็อก "${it.name}" เหลือเพียง ${left} ${it.unit}`, "conflict");
          }
          const after = (await tx.stockLevel.findUnique({ where: { branchId_productId: { branchId: ctx.branch.id, productId: it.productId } } }))!.qty;
          logs.push({
            shopId: ctx.shop.id,
            branchId: ctx.branch.id,
            productId: it.productId,
            productName: it.name,
            barcode: it.barcode,
            type: "sale",
            quantityChange: -it.quantity,
            previousStock: after + it.quantity,
            newStock: after,
            note: "",
            performedBy: actor,
          });
        }
        const br = await tx.branch.update({ where: { id: ctx.branch.id }, data: { receiptSeq: { increment: 1 } } });
        const receiptNo = `INV-${br.code}-${String(br.receiptSeq).padStart(4, "0")}`;
        const s = await tx.sale.create({
          data: {
            shopId: ctx.shop.id,
            branchId: ctx.branch.id,
            receiptNo,
            clientRef,
            items,
            subtotal: t.subtotal,
            discount: t.discount,
            vatRate: store.vatRate,
            vatIncluded: store.vatIncluded,
            vatAmount: t.vatAmount,
            total: t.total,
            totalCost,
            profit: round2(t.net - (store.vatIncluded ? t.vatAmount : 0) - totalCost),
            paymentMethod: method,
            cashReceived,
            changeAmount: change,
            customerPhone,
            cashierId: ctx.employee.id,
            cashierName: actor,
          },
        });
        await tx.stockLog.createMany({ data: logs.map((l) => ({ ...l, note: `ขายหน้าร้าน ${receiptNo} (${actor})` })) });
        return s;
      })
    );
    return saleResult(ctx, sale.id, false);
  } catch (e) {
    // กดซ้ำพร้อมกัน: บิลแรกบันทึกแล้ว คืนบิลเดิม
    if (isUniqueViolation(e)) {
      const s = await db.sale.findUnique({ where: { shopId_clientRef: { shopId: ctx.shop.id, clientRef } } });
      if (s) return saleResult(ctx, s.id, true);
    }
    throw e;
  }
}

async function saleResult(ctx: ApiCtx, saleId: string, duplicate: boolean) {
  const s = await db.sale.findUniqueOrThrow({ where: { id: saleId } });
  const ids = s.items.map((i) => i.productId);
  const [levels, logs] = await Promise.all([
    db.stockLevel.findMany({ where: { branchId: s.branchId, productId: { in: ids } } }),
    db.stockLog.findMany({ where: { shopId: ctx.shop.id, branchId: s.branchId, productId: { in: ids } }, orderBy: { createdAt: "desc" }, take: ids.length * 2 }),
  ]);
  return {
    sale: toSale(s, ctx.perms.canViewCostAndProfit),
    stock: Object.fromEntries(levels.map((l) => [l.productId, l.qty])),
    logs: logs.map(toStockLog),
    duplicate,
  };
}

async function voidSale(ctx: ApiCtx, a: Args) {
  const id = oid(a.saleId);
  const sale = id ? await db.sale.findFirst({ where: { id, shopId: ctx.shop.id, branchId: ctx.branch.id } }) : null;
  if (!sale) throw notFound("ไม่พบบิลในสาขานี้");
  let approver = ctx.employee.name;
  if (!ctx.perms.canVoidSales) {
    const ap = await findApprover(ctx, str(a.approverPin, 6));
    if (!ap) throw invalid("ต้องใช้ PIN ของเจ้าของร้านหรือผู้จัดการเพื่อยกเลิกบิล");
    approver = ap.name;
  }
  if (sale.status === "voided") return saleResult(ctx, sale.id, true);
  await withRetry(() =>
    db.$transaction(async (tx) => {
      const r = await tx.sale.updateMany({
        where: { id: sale.id, status: "completed" },
        data: { status: "voided", voidedBy: approver, voidedAt: new Date() },
      });
      if (r.count !== 1) return; // มีคนยกเลิกไปแล้ว
      for (const it of sale.items) {
        const lv = await tx.stockLevel.upsert({
          where: { branchId_productId: { branchId: sale.branchId, productId: it.productId } },
          create: { shopId: ctx.shop.id, branchId: sale.branchId, productId: it.productId, qty: it.quantity },
          update: { qty: { increment: it.quantity } },
        });
        await tx.stockLog.create({
          data: {
            shopId: ctx.shop.id,
            branchId: sale.branchId,
            productId: it.productId,
            productName: it.name,
            barcode: it.barcode,
            type: "void",
            quantityChange: it.quantity,
            previousStock: lv.qty - it.quantity,
            newStock: lv.qty,
            note: `ยกเลิกบิล ${sale.receiptNo} (อนุมัติโดย ${approver})`,
            performedBy: approver,
          },
        });
      }
    })
  );
  await audit(ctx, "sale.void", { receiptNo: sale.receiptNo, total: sale.total, approvedBy: approver, reason: str(a.reason, 200) || null });
  return saleResult(ctx, sale.id, false);
}

// ---------- สินค้า / สต็อก ----------
const IMAGE_PATH = /^\/api\/pos\/images\/([a-f0-9]{24})$/;
const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/;

/** รูปสินค้า: ลิงก์ https ภายนอก / รูปที่อัปโหลดไว้แล้วของร้านนี้ / data URL ใหม่ (เก็บแยกใน ProductImage) */
async function resolveImage(ctx: ApiCtx, raw: string): Promise<string> {
  if (!raw) return "";
  if (/^https:\/\/[^\s"'<>]+$/i.test(raw)) {
    if (raw.length > 500) throw invalid("ลิงก์รูปยาวเกินไป");
    return raw;
  }
  const own = raw.match(IMAGE_PATH);
  if (own) {
    if (!(await db.productImage.findFirst({ where: { id: own[1], shopId: ctx.shop.id }, select: { id: true } }))) throw invalid("ไม่พบรูปสินค้า");
    return raw;
  }
  const m = raw.match(DATA_URL);
  if (!m) throw invalid("รูปสินค้าต้องเป็นลิงก์ https:// หรือไฟล์รูปที่อัปโหลด");
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length > 300 * 1024) throw invalid("ไฟล์รูปใหญ่เกิน 300KB");
  const img = await db.productImage.create({ data: { shopId: ctx.shop.id, mime: m[1], data: bytes } });
  return `/api/pos/images/${img.id}`;
}

async function saveProduct(ctx: ApiCtx, a: Args) {
  need(ctx.perms.canManageProducts);
  const id = a.id ? oid(a.id) : null;
  const name = str(a.name, 120);
  if (!name) throw invalid("กรุณาใส่ชื่อสินค้า");
  const sku = str(a.sku, 40) || `SKU-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const barcode = str(a.barcode, 40).replace(/\s+/g, "");
  const price = round2(num(a.price, "ราคาขาย", { max: 1e7 }));
  const minStock = num(a.minStock ?? 0, "จุดแจ้งเตือนสต็อก", { max: 1e7, int: true });
  const categoryId = a.categoryId ? oid(a.categoryId) : null;
  if (categoryId && !(await db.category.findFirst({ where: { id: categoryId, shopId: ctx.shop.id, deletedAt: null } })))
    throw invalid("ไม่พบหมวดหมู่");
  const imageUrl = await resolveImage(ctx, String(a.imageUrl ?? "").trim());
  const data = {
    name,
    sku,
    barcode,
    price,
    minStock,
    categoryId,
    unit: str(a.unit, 20) || "ชิ้น",
    imageUrl,
    emoji: str(a.emoji, 8) || null,
    isActive: a.isActive !== false,
  };
  // SKU / บาร์โค้ดห้ามซ้ำในร้าน
  const dup = await db.product.findFirst({
    where: {
      shopId: ctx.shop.id,
      deletedAt: null,
      id: id ? { not: id } : undefined,
      OR: [{ sku }, ...(barcode ? [{ barcode }] : [])],
    },
  });
  if (dup) throw invalid(dup.sku === sku ? `รหัส SKU "${sku}" ซ้ำกับสินค้า "${dup.name}"` : `บาร์โค้ด "${barcode}" ซ้ำกับสินค้า "${dup.name}"`);

  if (id) {
    const cur = await db.product.findFirst({ where: { id, shopId: ctx.shop.id, deletedAt: null } });
    if (!cur) throw notFound("ไม่พบสินค้า");
    const cost = ctx.perms.canViewCostAndProfit ? round2(num(a.cost ?? cur.cost, "ราคาทุน", { max: 1e7 })) : cur.cost;
    const p = await db.product.update({ where: { id }, data: { ...data, cost } });
    return { product: toProduct(p, await getStock(ctx.branch.id, id), ctx.perms.canViewCostAndProfit) };
  }

  await assertWithinLimit(ctx.shop, "products");
  const cost = ctx.perms.canViewCostAndProfit ? round2(num(a.cost ?? 0, "ราคาทุน", { max: 1e7 })) : 0;
  const initial = num(a.stock ?? 0, "จำนวนเริ่มต้น", { max: 1e7, int: true });
  const p = await db.product.create({ data: { ...data, cost, shopId: ctx.shop.id, deletedAt: null } });
  let log = null;
  await db.stockLevel.create({ data: { shopId: ctx.shop.id, branchId: ctx.branch.id, productId: p.id, qty: initial } });
  if (initial > 0) {
    log = await db.stockLog.create({
      data: {
        shopId: ctx.shop.id,
        branchId: ctx.branch.id,
        productId: p.id,
        productName: p.name,
        barcode: p.barcode,
        type: "in",
        quantityChange: initial,
        previousStock: 0,
        newStock: initial,
        note: `เพิ่มสินค้าใหม่เข้าคลัง (${ctx.employee.name})`,
        performedBy: ctx.employee.name,
      },
    });
  }
  return { product: toProduct(p, initial, ctx.perms.canViewCostAndProfit), log: log ? toStockLog(log) : null };
}

async function deleteProduct(ctx: ApiCtx, a: Args) {
  need(ctx.perms.canDeleteProducts, "เฉพาะเจ้าของร้านลบสินค้าได้");
  const id = oid(a.id);
  const p = id ? await db.product.findFirst({ where: { id, shopId: ctx.shop.id, deletedAt: null } }) : null;
  if (!p) throw notFound("ไม่พบสินค้า");
  await db.product.update({ where: { id: p.id }, data: { deletedAt: new Date(), isActive: false } });
  await audit(ctx, "product.delete", { name: p.name, sku: p.sku });
  return { id: p.id };
}

async function adjustStock(ctx: ApiCtx, a: Args) {
  need(ctx.perms.canManageProducts, "ปรับสต็อกได้เฉพาะเจ้าของร้านหรือผู้จัดการ");
  const id = oid(a.productId);
  const p = id ? await db.product.findFirst({ where: { id, shopId: ctx.shop.id, deletedAt: null } }) : null;
  if (!p) throw notFound("ไม่พบสินค้า");
  const type = String(a.type);
  if (!["in", "out", "adjust"].includes(type)) throw invalid("ประเภทการปรับสต็อกไม่ถูกต้อง");
  const q = num(a.quantity, "จำนวน", { max: 1e7, int: true });
  const baseNote =
    str(a.note, 200) || (type === "in" ? "รับสินค้าเข้าสต็อก" : type === "out" ? "ตัดสต็อกสินค้า" : "ปรับปรุงยอดสต็อกคงเหลือ");
  const res = await withRetry(() =>
    db.$transaction(async (tx) => {
      const cur = await tx.stockLevel.upsert({
        where: { branchId_productId: { branchId: ctx.branch.id, productId: p.id } },
        create: { shopId: ctx.shop.id, branchId: ctx.branch.id, productId: p.id, qty: 0 },
        update: {},
      });
      const next = type === "in" ? cur.qty + q : type === "out" ? Math.max(0, cur.qty - q) : q;
      await tx.stockLevel.update({ where: { id: cur.id }, data: { qty: next } });
      const log = await tx.stockLog.create({
        data: {
          shopId: ctx.shop.id,
          branchId: ctx.branch.id,
          productId: p.id,
          productName: p.name,
          barcode: p.barcode,
          type,
          quantityChange: next - cur.qty,
          previousStock: cur.qty,
          newStock: next,
          note: `${baseNote} (${ctx.employee.name})`,
          performedBy: ctx.employee.name,
        },
      });
      return { next, log };
    })
  );
  return { productId: p.id, stock: res.next, log: toStockLog(res.log) };
}

async function addCategory(ctx: ApiCtx, a: Args) {
  need(ctx.perms.canManageProducts);
  const name = str(a.name, 60);
  if (!name) throw invalid("กรุณาใส่ชื่อหมวดหมู่");
  const color = str(a.color, 80);
  if (await db.category.findFirst({ where: { shopId: ctx.shop.id, name, deletedAt: null } })) throw invalid("มีหมวดหมู่นี้แล้ว");
  const c = await db.category.create({ data: { shopId: ctx.shop.id, deletedAt: null, name, color: COLOR.test(color) ? color : "bg-slate-100 text-slate-700" } });
  return { category: toCategory(c) };
}

async function deleteCategory(ctx: ApiCtx, a: Args) {
  need(ctx.perms.canManageProducts);
  const id = oid(a.id);
  const c = id ? await db.category.findFirst({ where: { id, shopId: ctx.shop.id, deletedAt: null } }) : null;
  if (!c) throw notFound("ไม่พบหมวดหมู่");
  await db.$transaction([
    db.category.update({ where: { id: c.id }, data: { deletedAt: new Date() } }),
    db.product.updateMany({ where: { shopId: ctx.shop.id, categoryId: c.id }, data: { categoryId: null } }),
  ]);
  return { id: c.id };
}

// ---------- ตั้งค่าร้าน / สาขา ----------
/** หมายเลขพร้อมเพย์ของร้าน (ใช้สร้าง QR รับเงิน): ว่าง หรือ เบอร์ 10 หลัก / เลข 13 หลัก / e-Wallet 15 หลัก */
function promptPayIdOf(raw: unknown): string {
  const s = str(raw, 30);
  if (!s) return "";
  const id = normalizePromptPayId(s);
  if (!id) throw invalid("หมายเลขพร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก เลขบัตรประชาชน/ผู้เสียภาษี 13 หลัก หรือ e-Wallet 15 หลัก");
  return id;
}

async function updateSettings(ctx: ApiCtx, a: Args) {
  need(ctx.perms.canManageSettings, "เฉพาะเจ้าของร้านแก้ไขการตั้งค่าได้");
  const storeName = str(a.storeName, 100);
  if (!storeName) throw invalid("กรุณาใส่ชื่อร้าน");
  const taxId = str(a.taxId, 13).replace(/\D/g, "");
  if (taxId && taxId.length !== 13) throw invalid("เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก");
  const vatRegistered = a.vatRegistered === true;
  const vatRate = num(a.vatRate ?? 0, "อัตรา VAT", { max: 30 });
  const rd = str(a.rdBranchCode, 5).replace(/\D/g, "") || "00000";
  const s = ctx.shop.store;
  await db.shop.update({
    where: { id: ctx.shop.id },
    data: {
      name: storeName,
      store: {
        ...s,
        phone: str(a.phone, 30),
        addressLine: str(a.address, 300),
        subdistrict: "",
        district: "",
        province: "",
        postcode: "",
        taxId,
        taxpayerName: str(a.taxpayerName, 150),
        vatRegistered,
        rdBranchCode: rd.padStart(5, "0").slice(-5),
        promptPayId: promptPayIdOf(a.promptPayId),
        vatRate: vatRegistered ? vatRate : 0,
        vatIncluded: a.vatIncluded !== false,
        receiptFooter: str(a.receiptFooter, 300),
        defaultOpeningCash: round2(num(a.defaultOpeningCash ?? s.defaultOpeningCash, "เงินทอนตั้งต้น", { max: 1e7 })),
      },
    },
  });
  const branchName = str(a.branchName, 80);
  if (branchName && branchName !== ctx.branch.name) await db.branch.update({ where: { id: ctx.branch.id }, data: { name: branchName } });
  await audit(ctx, "settings.update");
  return { reload: true };
}

async function saveBranch(ctx: ApiCtx, a: Args) {
  need(ctx.perms.canManageSettings, "เฉพาะเจ้าของร้านจัดการสาขาได้");
  const id = a.id ? oid(a.id) : null;
  const name = str(a.name, 80);
  if (!name) throw invalid("กรุณาใส่ชื่อสาขา");
  const data = { name, address: str(a.address, 300), phone: str(a.phone, 30) };
  const isActive = a.isActive !== false;
  if (id) {
    const b = await db.branch.findFirst({ where: { id, shopId: ctx.shop.id } });
    if (!b) throw notFound("ไม่พบสาขา");
    if (b.isActive && !isActive && (await db.branch.count({ where: { shopId: ctx.shop.id, isActive: true } })) <= 1)
      throw invalid("ต้องเปิดใช้งานอย่างน้อย 1 สาขา");
    if (!b.isActive && isActive) await assertWithinLimit(ctx.shop, "branches");
    await db.branch.update({ where: { id }, data: { ...data, isActive } });
    await audit(ctx, isActive === b.isActive ? "branch.update" : isActive ? "branch.reopen" : "branch.close", { code: b.code, name });
    return { reload: true };
  }
  await assertWithinLimit(ctx.shop, "branches");
  for (let i = 0; i < 3; i++) {
    const last = await db.branch.findFirst({ where: { shopId: ctx.shop.id }, orderBy: { no: "desc" } });
    const no = (last?.no ?? 0) + 1;
    try {
      const b = await db.branch.create({ data: { ...data, shopId: ctx.shop.id, no, code: `B${String(no).padStart(2, "0")}` } });
      await audit(ctx, "branch.create", { code: b.code, name });
      return { reload: true, branchId: b.id };
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  throw new ApiError(409, "สร้างสาขาไม่สำเร็จ ลองใหม่อีกครั้ง", "conflict");
}

// ---------- พนักงาน ----------
const ROLES: EmployeeRole[] = ["owner", "manager", "cashier"];

async function assertPinFree(shopId: string, pin: string, exceptId?: string) {
  const others = await db.employee.findMany({ where: { shopId, deletedAt: null, pinHash: { not: null }, id: exceptId ? { not: exceptId } : undefined } });
  if (others.some((e) => verifyPin(pin, e.pinHash))) throw invalid("PIN นี้ซ้ำกับผู้ใช้อื่นในร้าน กรุณาใช้ PIN อื่น");
}

async function saveEmployee(ctx: ApiCtx, a: Args) {
  const id = a.id ? oid(a.id) : null;
  const self = id === ctx.employee.id;
  // ทุกคนเปลี่ยน PIN ของตัวเองได้ นอกนั้นต้องเป็นเจ้าของร้าน
  const pinOnly = self && (!ctx.perms.canManageEmployees || a.name === undefined);
  if (!pinOnly) need(ctx.perms.canManageEmployees, "เฉพาะเจ้าของร้านจัดการพนักงานได้");
  const pin = str(a.pin, 6);
  if (pin && !PIN_RE.test(pin)) throw invalid("PIN ต้องเป็นตัวเลข 4-6 หลัก");
  if (pinOnly) {
    if (!pin) throw invalid("กรุณาใส่ PIN ใหม่");
    await assertPinFree(ctx.shop.id, pin, ctx.employee.id);
    await db.employee.update({ where: { id: ctx.employee.id }, data: { pinHash: hashPin(pin), failedPins: 0, lockedUntil: null } });
    return { reload: true };
  }

  const name = str(a.name, 80);
  if (!name) throw invalid("กรุณาใส่ชื่อพนักงาน");
  const role = String(a.role) as EmployeeRole;
  if (!ROLES.includes(role)) throw invalid("บทบาทไม่ถูกต้อง");
  const isActive = a.isActive !== false;
  const branches = await db.branch.findMany({ where: { shopId: ctx.shop.id } });
  const branchIds = (Array.isArray(a.branchIds) ? a.branchIds : []).map(oid).filter((x): x is string => !!x && branches.some((b) => b.id === x));
  if (role !== "owner" && !branchIds.length) throw invalid("กรุณาเลือกสาขาที่พนักงานทำงานอย่างน้อย 1 สาขา");
  const avatarColor = AVATAR.test(String(a.avatarColor)) ? String(a.avatarColor) : "bg-emerald-600";
  const data = { name, role: roleToDb(role), phone: str(a.phone, 20), avatarColor, isActive, branchIds };

  if (id) {
    const cur = await db.employee.findFirst({ where: { id, shopId: ctx.shop.id, deletedAt: null } });
    if (!cur) throw notFound("ไม่พบพนักงาน");
    if (cur.isAccountOwner && (role !== "owner" || !isActive)) throw invalid("บัญชีเจ้าของร้านหลักเปลี่ยนบทบาทหรือปิดการใช้งานไม่ได้");
    if (self && (role !== "owner" || !isActive)) throw invalid("ไม่สามารถลดสิทธิ์หรือปิดบัญชีของตัวเองได้");
    if (!cur.isActive && isActive) await assertWithinLimit(ctx.shop, "employees");
    if (pin) await assertPinFree(ctx.shop.id, pin, id);
    await db.employee.update({ where: { id }, data: { ...data, ...(pin ? { pinHash: hashPin(pin), failedPins: 0, lockedUntil: null } : {}) } });
    await audit(ctx, "employee.update", { code: cur.code, name, role, isActive, pinChanged: !!pin });
    return { reload: true };
  }

  if (!pin) throw invalid("กรุณาตั้ง PIN 4-6 หลักให้พนักงาน");
  if (isActive) await assertWithinLimit(ctx.shop, "employees");
  await assertPinFree(ctx.shop.id, pin);
  for (let i = 0; i < 3; i++) {
    const count = await db.employee.count({ where: { shopId: ctx.shop.id } });
    const code = `EMP-${String(count + 1 + i).padStart(3, "0")}`;
    try {
      const e = await db.employee.create({ data: { ...data, shopId: ctx.shop.id, code, pinHash: hashPin(pin), deletedAt: null } });
      await audit(ctx, "employee.create", { code: e.code, name, role });
      return { reload: true };
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  throw new ApiError(409, "บันทึกพนักงานไม่สำเร็จ ลองใหม่อีกครั้ง", "conflict");
}

async function deleteEmployee(ctx: ApiCtx, a: Args) {
  need(ctx.perms.canManageEmployees, "เฉพาะเจ้าของร้านจัดการพนักงานได้");
  const id = oid(a.id);
  const e = id ? await db.employee.findFirst({ where: { id, shopId: ctx.shop.id, deletedAt: null } }) : null;
  if (!e) throw notFound("ไม่พบพนักงาน");
  if (e.isAccountOwner) throw invalid("ลบบัญชีเจ้าของร้านหลักไม่ได้");
  if (e.id === ctx.employee.id) throw invalid("ไม่สามารถลบบัญชีของตัวเองได้");
  await db.employee.update({ where: { id: e.id }, data: { deletedAt: new Date(), isActive: false, pinHash: null } });
  await audit(ctx, "employee.delete", { code: e.code, name: e.name });
  return { reload: true };
}

// ---------- ลิ้นชักเงินสด ----------
async function drawerOp(ctx: ApiCtx, op: string, a: Args) {
  const dateKey = String(a.dateKey || bangkokDateKey());
  if (!DATE_KEY.test(dateKey)) throw invalid("วันที่ไม่ถูกต้อง");
  if (dateKey > bangkokDateKey(new Date(Date.now() + 864e5))) throw invalid("ยังไม่ถึงวันที่นี้");
  const where = { branchId_dateKey: { branchId: ctx.branch.id, dateKey } };
  const actor = ctx.employee.name;
  const result = await withRetry(() =>
    db.$transaction(async (tx) => {
      const d = await tx.cashDrawer.upsert({
        where,
        create: { shopId: ctx.shop.id, branchId: ctx.branch.id, dateKey, openingCash: ctx.shop.store.defaultOpeningCash, movements: [] },
        update: {},
      });
      const closed = d.status === "closed";
      switch (op) {
        case "drawer.setOpening": {
          if (closed) throw invalid("กะนี้ปิดแล้ว ต้องเปิดกะใหม่ก่อน");
          const amount = round2(num(a.amount, "จำนวนเงิน", { max: 1e8 }));
          return tx.cashDrawer.update({ where: { id: d.id }, data: { openingCash: amount, note: a.note === undefined ? d.note : str(a.note, 200) } });
        }
        case "drawer.addMovement": {
          if (closed) throw invalid("กะนี้ปิดแล้ว ต้องเปิดกะใหม่ก่อน");
          const type = a.type === "out" ? "out" : "in";
          const amount = round2(Math.abs(num(a.amount, "จำนวนเงิน", { min: 0.01, max: 1e8 })));
          const m = {
            id: `mvm_${crypto.randomBytes(6).toString("hex")}`,
            type,
            amount,
            note: str(a.note, 200) || (type === "in" ? "นำเงินทอนเข้าลิ้นชักเพิ่ม" : "นำเงินสดออกจากลิ้นชัก"),
            performedBy: actor,
            createdAt: new Date(),
          };
          return tx.cashDrawer.update({ where: { id: d.id }, data: { movements: { push: m } } });
        }
        case "drawer.deleteMovement": {
          need(ctx.perms.canManageDrawer, "ลบรายการเงินสดได้เฉพาะเจ้าของร้านหรือผู้จัดการ");
          if (closed) throw invalid("กะนี้ปิดแล้ว ต้องเปิดกะใหม่ก่อน");
          const mid = str(a.movementId, 40);
          return tx.cashDrawer.update({ where: { id: d.id }, data: { movements: d.movements.filter((m) => m.id !== mid) } });
        }
        case "drawer.close": {
          if (closed) return d;
          const actual = round2(num(a.actualClosingCash, "ยอดเงินที่นับได้", { max: 1e9 }));
          return tx.cashDrawer.update({
            where: { id: d.id },
            data: { status: "closed", actualClosingCash: actual, closedAt: new Date(), closedBy: actor, note: a.note === undefined ? d.note : str(a.note, 200) },
          });
        }
        case "drawer.reopen": {
          need(ctx.perms.canManageDrawer, "เปิดกะที่ปิดแล้วได้เฉพาะเจ้าของร้านหรือผู้จัดการ");
          return tx.cashDrawer.update({ where: { id: d.id }, data: { status: "open" } });
        }
      }
      throw invalid("คำสั่งไม่ถูกต้อง");
    })
  );
  if (op === "drawer.close" || op === "drawer.reopen")
    await audit(ctx, op, { dateKey, actualClosingCash: result.actualClosingCash ?? null });
  return { drawer: toDrawer(result) };
}

// ---------- ตัวกระจายคำสั่ง ----------
export async function runOp(ctx: ApiCtx, op: string, args: Args) {
  switch (op) {
    case "branch.select":
      return selectBranch(ctx, args);
    case "user.switch":
      return switchUser(ctx, args);
    case "approver.verify":
      return verifyApprover(ctx, args);
    case "sale.create":
      return createSale(ctx, args);
    case "sale.void":
      return voidSale(ctx, args);
    case "product.save":
      return saveProduct(ctx, args);
    case "product.delete":
      return deleteProduct(ctx, args);
    case "stock.adjust":
      return adjustStock(ctx, args);
    case "category.add":
      return addCategory(ctx, args);
    case "category.delete":
      return deleteCategory(ctx, args);
    case "settings.update":
      return updateSettings(ctx, args);
    case "branch.save":
      return saveBranch(ctx, args);
    case "employee.save":
      return saveEmployee(ctx, args);
    case "employee.delete":
      return deleteEmployee(ctx, args);
    case "drawer.setOpening":
    case "drawer.addMovement":
    case "drawer.deleteMovement":
    case "drawer.close":
    case "drawer.reopen":
      return drawerOp(ctx, op, args);
  }
  throw new ApiError(400, "ไม่รู้จักคำสั่ง", "invalid");
}

export { buildBootstrap };
