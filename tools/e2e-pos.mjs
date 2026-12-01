#!/usr/bin/env node
/**
 * ทดสอบครบวงจร: สมัคร + จ่าย (mock) บนเว็บเช่าแพลน -> สร้างร้านในแอป POS -> เข้าร้าน (handoff)
 * -> ใช้ POS จริงตามสิทธิ์แพ็กเกจ (สินค้า/พนักงาน/สาขา/ขาย/ยกเลิกบิล/ลิ้นชัก) -> อัปเกรดแพ็กเกจ -> ระงับ/เปิดร้าน
 *
 * ต้องรันอยู่ก่อน (ใช้ฐานข้อมูลทดสอบ ไม่ใช่ข้อมูลจริง):
 *   เว็บเช่าแพลน: PAYMENT_PROVIDER=mock, POS_CLIENT=http, POS_API_URL=<POS ภายใน>, POS_APP_URL_TEMPLATE=<หน้าร้าน POS>
 *   แอป POS:     PLAN_RENTAL_URL=<เว็บเช่าแพลนภายใน>
 *   POS_API_SECRET / POS_SIGNING_SECRET ตรงกันทั้งสองฝั่ง
 * ใช้:
 *   RENTAL_URL=http://store-management.localhost:3100 POS_PORT=3101 \
 *   DATABASE_URL=<ฐานข้อมูลทดสอบของเว็บเช่าแพลน> node tools/e2e-pos.mjs
 * ไม่พิมพ์รหัสผ่าน/โทเคน/secret · ข้อมูลทดสอบขึ้นต้นด้วย e2e-
 */
import crypto from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadEnv, posApiSecret, signHeaders } from "./lib-env.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
loadEnv(path.join(ROOT, "pos-app")); // POS_DATABASE_URL
loadEnv(ROOT);
if (!/e2e|test/i.test(process.env.DATABASE_URL || "") && !process.env.E2E_ALLOW_ANY_DB) {
  console.error("DATABASE_URL ต้องเป็นฐานข้อมูลทดสอบ (ชื่อมี e2e/test) หรือตั้ง E2E_ALLOW_ANY_DB=1");
  process.exit(2);
}
const require = createRequire(import.meta.url);
const { PrismaClient: RentalClient } = require("@prisma/client");
const { PrismaClient: PosClient } = require(path.join(ROOT, "pos-app/node_modules/@sabaipos/pos-db"));
const rental = new RentalClient();
const posDb = new PosClient();

const RENTAL = (process.env.RENTAL_URL || "http://store-management.localhost:3100").replace(/\/$/, "");
const POS_PORT = process.env.POS_PORT || "3101";
const POS_INTERNAL = `http://127.0.0.1:${POS_PORT}`;
const posHost = (slug) => `http://${slug}.localhost:${POS_PORT}`;

let pass = 0;
const failures = [];
function check(name, ok, extra = "") {
  if (ok) pass++;
  else failures.push(name);
  console.log(`${ok ? "✓" : "✗"} ${name}${!ok && extra ? `  -> ${extra}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = crypto.randomBytes(3).toString("hex");

class Jar {
  c = {};
  take(res) {
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const kv = sc.split(";")[0];
      const i = kv.indexOf("=");
      const k = kv.slice(0, i).trim();
      const v = kv.slice(i + 1).trim();
      if (!v || /max-age=0(;|$)/i.test(sc)) delete this.c[k];
      else this.c[k] = v;
    }
  }
  header() {
    return Object.entries(this.c).map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function req(base, method, p, { jar, body, headers = {}, origin = true } = {}) {
  const h = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  if (origin && method !== "GET") h.origin = base;
  if (jar?.header()) h.cookie = jar.header();
  const res = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
  jar?.take(res);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, text, json };
}
const short = (r) => `HTTP ${r.status} ${String(r.text || "").replace(/\s+/g, " ").slice(0, 200)}`;

function internal(method, p, body) {
  const text = body === undefined ? "" : JSON.stringify(body);
  return fetch(POS_INTERNAL + p, {
    method,
    headers: { ...signHeaders(posApiSecret(), method, p, text), ...(text ? { "content-type": "application/json" } : {}) },
    body: text || undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
}

async function main() {
  // ---------- A. สมัคร + จ่าย ----------
  const slug = `e2e-shop-${rnd}`;
  const email = `e2e-owner-${rnd}@example.test`;
  const password = crypto.randomBytes(9).toString("base64url");
  const buyer = new Jar();
  const s = await req(RENTAL, "POST", "/api/signup", {
    jar: buyer,
    body: {
      plan: "starter",
      billingCycle: "monthly",
      slug,
      ownerName: "E2E Owner",
      email,
      ownerPhone: "0812345678",
      password,
      shopName: "ร้านทดสอบ E2E",
      shopType: "minimart",
      firstBranchName: "สาขาหลัก",
      shopPhone: "021234567",
      addressLine1: "1 ถนนทดสอบ",
      subdistrict: "ทดสอบ",
      district: "ทดสอบ",
      province: "กรุงเทพมหานคร",
      postcode: "10110",
      vatRegistered: true,
      taxpayerName: "บริษัท ทดสอบ จำกัด",
      taxId: "0105555555554",
      acceptTerms: true,
    },
  });
  const checkoutId = s.json?.checkoutId;
  check("A1 สมัครแพ็กเกจ Starter", s.status === 200 && !!checkoutId, short(s));
  const ch = await req(RENTAL, "POST", `/api/checkout/${checkoutId}/charge`, { jar: buyer, body: { method: "card", outcome: "success" } });
  check("A2 จ่ายบัตร (mock)", ch.status === 200, short(ch));
  let st = null;
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    st = await req(RENTAL, "GET", `/api/checkout/${checkoutId}`, { jar: buyer });
    if (st.json?.status === "completed" || st.json?.status === "failed") break;
  }
  check("A3 จ่ายสำเร็จ + POS สร้างร้าน", st?.json?.status === "completed" && !!st?.json?.redirectUrl, short(st));
  const shop = await posDb.shop.findUnique({ where: { slug } });
  check("A4 ร้านอยู่ในฐานข้อมูล POS (ร้านเปล่า B01)", !!shop && shop.plan.code === "starter" && shop.plan.branchLimit === 1 && shop.plan.employeeLimit === 2);
  const tenant = await rental.tenant.findUnique({ where: { slug } });
  check("A5 เว็บเช่าแพลนเก็บ posTenantRef ของ POS", tenant?.posTenantRef === shop?.id);

  // ---------- B. handoff ----------
  const POS = posHost(slug);
  const owner = new Jar();
  const redirectUrl = st.json.redirectUrl;
  check("B1 ลิงก์เข้าร้านชี้ไปแอป POS", redirectUrl.startsWith(`${POS}/auth/callback?token=`), redirectUrl.slice(0, 60));
  const cb = await req(POS, "GET", new URL(redirectUrl).pathname + new URL(redirectUrl).search, { jar: owner });
  check("B2 handoff สำเร็จ -> redirect / + cookie", cb.status === 303 && cb.headers.get("location")?.endsWith("/") && !!owner.c.pos_sid, short(cb));
  const replay = await req(POS, "GET", new URL(redirectUrl).pathname + new URL(redirectUrl).search, { jar: new Jar() });
  check("B3 ใช้ token ซ้ำไม่ได้ (jti)", replay.status === 303 && replay.headers.get("location")?.includes("/login?error=handoff"), short(replay));
  const page = await req(POS, "GET", "/", { jar: owner });
  check("B4 หน้าร้านโหลดได้ (มีชื่อร้าน)", page.status === 200 && page.text.includes("ร้านทดสอบ E2E"), short(page));
  const noLogin = await req(POS, "GET", "/", { jar: new Jar() });
  check("B5 ไม่มี session -> ไปหน้า login", [307, 308].includes(noLogin.status) && noLogin.headers.get("location")?.includes("/login"), short(noLogin));

  const rpc = (jar, op, args = {}) => req(POS, "POST", "/api/pos/rpc", { jar, body: { op, args } });
  let boot = (await req(POS, "GET", "/api/pos/bootstrap", { jar: owner })).json;
  check(
    "B6 ร้านเปล่า: 0 สินค้า, 1 สาขา B01, เจ้าของ 1 คน, ลิ้นชัก/บิลว่าง",
    boot?.products.length === 0 && boot.branches.length === 1 && boot.branch.code === "B01" && boot.employees.length === 1 && boot.me.role === "owner" && boot.sales.length === 0,
    JSON.stringify(boot?.shop)
  );
  check("B7 ใบเสร็จได้ข้อมูลร้าน/ภาษีจากฟอร์มสมัคร", boot?.settings.taxId === "0105555555554" && boot.settings.vatRegistered === true && boot.settings.vatRate === 7);

  // ---------- C. ตั้งค่าเริ่มต้น + สินค้า ----------
  let r = await rpc(owner, "employee.save", { id: boot.me.id, pin: "135790" });
  check("C1 เจ้าของตั้ง PIN ของตัวเอง", r.status === 200, short(r));
  r = await rpc(owner, "category.add", { name: "เครื่องดื่ม", color: "bg-sky-500" });
  const catId = r.json?.category?.id;
  check("C2 เพิ่มหมวดหมู่", r.status === 200 && !!catId, short(r));
  r = await rpc(owner, "product.save", { name: "น้ำดื่ม 600ml", sku: "W600", barcode: "8850000000011", price: 7, cost: 4.5, stock: 10, minStock: 3, unit: "ขวด", categoryId: catId });
  const pA = r.json?.product;
  check("C3 เพิ่มสินค้า A + สต็อกเริ่มต้น 10", r.status === 200 && pA?.stock === 10 && pA.cost === 4.5, short(r));
  r = await rpc(owner, "product.save", { name: "ขนมปัง", sku: "BR01", barcode: "8850000000028", price: 25.5, cost: 18, stock: 2, unit: "ห่อ" });
  const pB = r.json?.product;
  check("C4 เพิ่มสินค้า B", r.status === 200 && pB?.stock === 2, short(r));
  r = await rpc(owner, "product.save", { name: "ซ้ำ", sku: "W600", price: 1 });
  check("C5 SKU ซ้ำถูกปฏิเสธ", r.status === 422, short(r));
  r = await rpc(owner, "product.save", { name: "รูป", sku: "IMG1", price: 1, imageUrl: "javascript:alert(1)" });
  check("C6 ลิงก์รูปที่ไม่ใช่ https ถูกปฏิเสธ", r.status === 422, short(r));

  // ---------- D. ลิมิตแพ็กเกจ Starter (ผู้ใช้ 2 คน, สาขา 1) ----------
  r = await rpc(owner, "employee.save", { name: "แคชเชียร์ 1", role: "cashier", pin: "2468", phone: "", avatarColor: "bg-sky-600", isActive: true, branchIds: [boot.branch.id] });
  check("D1 เพิ่มแคชเชียร์ (ผู้ใช้ 2/2)", r.status === 200 && r.json?.data?.shop.usage.employees === 2, short(r));
  r = await rpc(owner, "employee.save", { name: "แคชเชียร์ 2", role: "cashier", pin: "3579", phone: "", avatarColor: "bg-sky-600", isActive: true, branchIds: [boot.branch.id] });
  check("D2 เกินจำนวนผู้ใช้ของแพ็กเกจ -> 402 + ลิงก์อัปเกรด", r.status === 402 && r.json?.code === "limit" && !!r.json?.manageUrl, short(r));
  r = await rpc(owner, "employee.save", { name: "PIN ซ้ำ", role: "cashier", pin: "2468", phone: "", avatarColor: "bg-sky-600", isActive: false, branchIds: [boot.branch.id] });
  check("D3 PIN ซ้ำกับคนอื่นในร้านถูกปฏิเสธ", r.status === 422, short(r));
  r = await rpc(owner, "branch.save", { name: "สาขา 2", address: "", phone: "", isActive: true });
  check("D4 เกินจำนวนสาขาของแพ็กเกจ -> 402", r.status === 402 && r.json?.code === "limit", short(r));
  const usage = await internal("GET", `/internal/v1/tenants/${tenant.id}/usage`);
  check("D5 usage ตามสัญญา = 1 สาขา 2 ผู้ใช้ 2 สินค้า", usage.json?.activeBranches === 1 && usage.json?.employees === 2 && usage.json?.products === 2, JSON.stringify(usage.json));

  // ---------- E. ขาย ----------
  const ref1 = crypto.randomBytes(12).toString("hex");
  const saleArgs = { clientRef: ref1, items: [{ productId: pA.id, quantity: 3 }, { productId: pB.id, quantity: 1 }], discount: 0.5, paymentMethod: "cash", cashReceived: 100 };
  r = await rpc(owner, "sale.create", saleArgs);
  const sale1 = r.json?.sale;
  check("E1 ขายเงินสด -> ใบเสร็จ INV-B01-0001", r.status === 200 && sale1?.receiptNo === "INV-B01-0001", short(r));
  check("E2 ยอดคำนวณที่ server (46.50 - 0.50 = 46.00, VAT รวมใน 3.01, ทอน 54)", sale1?.total === 46 && sale1.vatAmount === 3.01 && sale1.changeAmount === 54, JSON.stringify(sale1));
  check("E3 ตัดสต็อก A=7 B=1", r.json?.stock?.[pA.id] === 7 && r.json?.stock?.[pB.id] === 1, JSON.stringify(r.json?.stock));
  r = await rpc(owner, "sale.create", saleArgs);
  check("E4 ส่งบิลเดิมซ้ำ (clientRef เดิม) ไม่สร้างบิลใหม่", r.status === 200 && r.json?.sale?.id === sale1.id && r.json?.duplicate === true, short(r));
  r = await rpc(owner, "sale.create", { clientRef: crypto.randomBytes(12).toString("hex"), items: [{ productId: pB.id, quantity: 5 }], paymentMethod: "promptpay" });
  check("E5 ขายเกินสต็อก -> 409", r.status === 409, short(r));
  r = await rpc(owner, "sale.create", { clientRef: crypto.randomBytes(12).toString("hex"), items: [{ productId: pA.id, quantity: 1 }], paymentMethod: "cash", cashReceived: 1 });
  check("E6 รับเงินสดไม่พอ -> 422", r.status === 422, short(r));
  r = await rpc(owner, "sale.create", { clientRef: crypto.randomBytes(12).toString("hex"), items: [{ productId: pA.id, quantity: 1 }], paymentMethod: "promptpay" });
  const sale2 = r.json?.sale;
  check("E7 บิลถัดไป INV-B01-0002", sale2?.receiptNo === "INV-B01-0002", short(r));

  // ---------- F. พนักงาน (แคชเชียร์) ----------
  const cashier = new Jar();
  r = await req(POS, "POST", "/api/pos/login", { jar: cashier, body: { code: "EMP-002", pin: "2468" } });
  check("F1 แคชเชียร์เข้าสู่ระบบด้วยรหัส + PIN", r.status === 200 && !!cashier.c.pos_sid, short(r));
  const cb2 = (await req(POS, "GET", "/api/pos/bootstrap", { jar: cashier })).json;
  check(
    "F2 แคชเชียร์มองไม่เห็นต้นทุน/กำไร",
    cb2?.me.role === "cashier" && cb2.products.every((p) => p.cost === 0) && cb2.sales.every((x) => x.profit === 0 && x.totalCost === 0),
    JSON.stringify(cb2?.permissions)
  );
  r = await rpc(cashier, "product.save", { name: "แอบเพิ่ม", price: 1 });
  check("F3 แคชเชียร์เพิ่มสินค้าไม่ได้ -> 403", r.status === 403, short(r));
  r = await rpc(cashier, "sale.void", { saleId: sale2.id });
  check("F4 แคชเชียร์ยกเลิกบิลเองไม่ได้", r.status === 422, short(r));
  r = await rpc(cashier, "sale.void", { saleId: sale2.id, approverPin: "135790" });
  check("F5 ยกเลิกบิลด้วย PIN เจ้าของ -> คืนสต็อก A=7", r.status === 200 && r.json?.sale?.status === "voided" && r.json?.stock?.[pA.id] === 7, short(r));
  r = await rpc(cashier, "drawer.setOpening", { amount: 1000 });
  check("F6 แคชเชียร์เปิดกะ (เงินทอน 1,000)", r.status === 200 && r.json?.drawer?.openingCash === 1000, short(r));
  r = await rpc(cashier, "drawer.addMovement", { type: "in", amount: 200, note: "แลกเหรียญ" });
  check("F7 นำเงินเข้าลิ้นชัก", r.status === 200 && r.json?.drawer?.movements?.length === 1, short(r));
  r = await rpc(cashier, "drawer.close", { actualClosingCash: 1246 });
  check("F8 ปิดกะ", r.status === 200 && r.json?.drawer?.status === "closed", short(r));
  r = await rpc(cashier, "drawer.addMovement", { type: "out", amount: 10 });
  check("F9 ปิดกะแล้วเพิ่มรายการไม่ได้", r.status === 422, short(r));
  r = await rpc(cashier, "drawer.reopen", {});
  check("F10 แคชเชียร์เปิดกะที่ปิดแล้วไม่ได้", r.status === 403, short(r));
  r = await req(POS, "GET", "/api/pos/export", { jar: cashier });
  check("F11 แคชเชียร์ส่งออกข้อมูลไม่ได้", r.status === 403, short(r));
  r = await rpc(cashier, "user.switch", { employeeId: boot.me.id, pin: "135790" });
  check("F12 สลับเป็นเจ้าของด้วย PIN", r.status === 200 && r.json?.data?.me.role === "owner", short(r));
  for (let i = 0; i < 5; i++) await req(POS, "POST", "/api/pos/login", { jar: new Jar(), body: { code: "EMP-002", pin: "0000" }, headers: { "x-forwarded-for": `10.0.0.${i}` } });
  r = await req(POS, "POST", "/api/pos/login", { jar: new Jar(), body: { code: "EMP-002", pin: "2468" }, headers: { "x-forwarded-for": "10.0.1.1" } });
  check("F13 ใส่ PIN ผิด 5 ครั้ง -> ล็อกชั่วคราว (แม้ PIN ถูก)", r.status === 429, short(r));
  await posDb.employee.updateMany({ where: { shopId: shop.id, code: "EMP-002" }, data: { lockedUntil: null, failedPins: 0 } });

  // ---------- G. อัปเกรดแพ็กเกจบนเว็บเช่าแพลน -> POS ได้ลิมิตใหม่ ----------
  const site = new Jar();
  r = await req(RENTAL, "POST", "/api/auth/login", { jar: site, body: { email, password } });
  check("G1 เจ้าของเข้าสู่ระบบเว็บเช่าแพลน", r.status === 200, short(r));
  const payPage = await req(RENTAL, "GET", `/account/pay/${tenant.id}?upgrade=business`, { jar: site });
  const shown = payPage.text.match(/ยอดชำระ<\/span><b>฿([\d,.]+)<\/b>/)?.[1];
  r = await req(RENTAL, "POST", "/api/account/pay", { jar: site, body: { tenantId: tenant.id, purpose: "upgrade", planCode: "business", method: "card", outcome: "success" } });
  const payId = r.json?.paymentId;
  check("G2 จ่ายอัปเกรดเป็น Business (mock)", r.status === 200 && !!payId, short(r));
  const charged = payId ? (await rental.payment.findUnique({ where: { id: payId } }))?.amount : null;
  check(
    "G2b หน้าอัปเกรดแสดงยอดตรงกับที่ตัดจริงถึงสตางค์",
    !!shown && charged != null && Number(shown.replace(/,/g, "")) === charged / 100,
    `แสดง ${shown} / ตัด ${charged != null ? charged / 100 : "-"}`
  );
  let biz = null;
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    biz = await posDb.shop.findUnique({ where: { slug } });
    if (biz?.plan.code === "business") break;
  }
  check("G3 POS ได้แพ็กเกจ Business (สาขา 5 ผู้ใช้ไม่จำกัด)", biz?.plan.code === "business" && biz.plan.branchLimit === 5 && biz.plan.employeeLimit === null, JSON.stringify(biz?.plan));
  r = await rpc(owner, "branch.save", { name: "สาขาสยาม", address: "สยาม", phone: "", isActive: true });
  const b2 = r.json?.branchId;
  check("G4 เพิ่มสาขาที่ 2 (B02) ได้หลังอัปเกรด", r.status === 200 && r.json?.data?.branches.some((b) => b.code === "B02"), short(r));
  r = await rpc(owner, "employee.save", { name: "แคชเชียร์ 2", role: "cashier", pin: "3579", phone: "", avatarColor: "bg-sky-600", isActive: true, branchIds: [b2] });
  check("G5 เพิ่มพนักงานคนที่ 3 ได้หลังอัปเกรด", r.status === 200, short(r));
  r = await rpc(owner, "branch.select", { branchId: b2 });
  check("G6 สลับไปสาขา B02 (สต็อกแยกสาขา = 0)", r.status === 200 && r.json?.data?.branch.code === "B02" && r.json.data.products.every((p) => p.stock === 0), short(r));
  r = await rpc(owner, "stock.adjust", { productId: pA.id, type: "in", quantity: 5, note: "รับของ" });
  check("G7 รับสินค้าเข้า B02", r.status === 200 && r.json?.stock === 5, short(r));
  r = await rpc(owner, "sale.create", { clientRef: crypto.randomBytes(12).toString("hex"), items: [{ productId: pA.id, quantity: 2 }], paymentMethod: "transfer" });
  check("G8 เลขใบเสร็จแยกสาขา INV-B02-0001", r.json?.sale?.receiptNo === "INV-B02-0001", short(r));
  const lvA = await posDb.stockLevel.findMany({ where: { productId: pA.id } });
  check("G9 สต็อก A: B01=7, B02=3", lvA.find((l) => l.branchId === boot.branch.id)?.qty === 7 && lvA.find((l) => l.branchId === b2)?.qty === 3, JSON.stringify(lvA.map((l) => l.qty)));
  const c2 = new Jar();
  r = await req(POS, "POST", "/api/pos/login", { jar: c2, body: { code: "EMP-003", pin: "3579" } });
  const c2boot = (await req(POS, "GET", "/api/pos/bootstrap", { jar: c2 })).json;
  check("G10 พนักงานสาขา B02 เข้าได้เฉพาะสาขาตัวเอง", r.status === 200 && c2boot?.branch.code === "B02" && c2boot.branches.length === 1, short(r));
  r = await rpc(c2, "branch.select", { branchId: boot.branch.id });
  check("G11 พนักงานสลับไปสาขาที่ไม่ได้ผูกไม่ได้", r.status === 403, short(r));

  // ---------- H. ระงับ / เปิด / สิทธิ์จากเว็บเช่าแพลน ----------
  r = await internal("POST", `/internal/v1/tenants/${tenant.id}/suspend`, { reason: "e2e" });
  check("H1 คำสั่งระงับร้าน", r.status === 200 && r.json?.status === "suspended", JSON.stringify(r));
  r = await req(POS, "GET", "/api/pos/bootstrap", { jar: owner });
  check("H2 ร้านถูกระงับ: API ตอบ 403 suspended", r.status === 403 && r.json?.code === "suspended", short(r));
  r = await req(POS, "GET", "/", { jar: owner });
  check("H3 หน้าร้านแสดง 'ถูกระงับ' + ลิงก์จัดการแพ็กเกจ", r.status === 200 && r.text.includes("ถูกระงับการใช้งาน") && r.text.includes("/account"), short(r));
  r = await req(POS, "POST", "/api/pos/login", { jar: new Jar(), body: { code: "EMP-002", pin: "2468" }, headers: { "x-forwarded-for": "10.0.2.1" } });
  check("H4 ร้านถูกระงับ: พนักงาน login ไม่ได้", r.status === 403, short(r));
  r = await internal("POST", `/internal/v1/tenants/${tenant.id}/resume`, {});
  r = await req(POS, "GET", "/api/pos/bootstrap", { jar: owner });
  check("H5 เปิดร้านอีกครั้ง: ข้อมูลยังอยู่ครบ", r.status === 200 && r.json?.products.length === 2, short(r));
  // เว็บเช่าแพลนระงับ แต่คำสั่งมาไม่ถึง POS: POS ต้องรู้จาก entitlement (cache หมดอายุ)
  await rental.tenant.update({ where: { id: tenant.id }, data: { status: "SUSPENDED" } });
  await posDb.shop.update({ where: { id: shop.id }, data: { entitlementAt: null } });
  r = await req(POS, "GET", "/api/pos/bootstrap", { jar: owner });
  check("H6 สถานะจาก entitlement (suspend หายระหว่างทาง) -> ระงับ", r.status === 403 && r.json?.code === "suspended", short(r));
  await rental.tenant.update({ where: { id: tenant.id }, data: { status: "PAST_DUE" } });
  await posDb.shop.update({ where: { id: shop.id }, data: { entitlementAt: null } });
  r = await req(POS, "GET", "/api/pos/bootstrap", { jar: owner });
  check("H7 ค้างชำระ (past_due) ยังใช้ได้ + มีสถานะเตือน", r.status === 200 && r.json?.shop.status === "past_due", short(r));
  await rental.tenant.update({ where: { id: tenant.id }, data: { status: "ACTIVE" } });
  await posDb.shop.update({ where: { id: shop.id }, data: { entitlementAt: null } });

  // ---------- I. ความปลอดภัยข้ามร้าน ----------
  const otherId = crypto.randomBytes(12).toString("hex");
  const otherSlug = `e2e-other-${rnd}`;
  r = await internal("POST", "/internal/v1/tenants", {
    tenantId: otherId,
    slug: otherSlug,
    name: "อีกร้าน",
    status: "active",
    plan: { code: "pro", name: "Pro", limits: { branches: 1, employees: 10, products: null } },
    owner: { email: `e2e-other-${rnd}@example.test`, name: "อื่น", phone: "0800000000" },
    store: { vatRegistered: false },
    firstBranch: { no: 1, code: "B01", name: "หลัก" },
    seed: "empty",
  });
  check("I1 สร้างร้านที่สอง", r.status === 201, JSON.stringify(r));
  r = await req(posHost(otherSlug), "GET", "/api/pos/bootstrap", { jar: owner });
  check("I2 cookie ร้าน A ใช้กับร้าน B ไม่ได้ -> 401", r.status === 401, short(r));
  r = await req(POS, "GET", "/internal/v1/tenants/x/usage");
  check("I3 API ภายในเปิดผ่านโดเมนหน้าร้านไม่ได้ -> 404", r.status === 404, short(r));
  r = await req(POS, "POST", "/api/pos/rpc", { jar: owner, body: { op: "category.add", args: { name: "csrf" } }, headers: { origin: "http://evil.example" }, origin: false });
  check("I4 คำขอจากเว็บอื่น (Origin ไม่ตรง) -> 403", r.status === 403, short(r));
  await internal("POST", `/internal/v1/tenants/${otherId}/cancel`, { reason: "e2e cleanup" });

  // ---------- R. บั๊กจากรอบทดสอบ 173 เคส (กันไม่ให้กลับมา) ----------
  let ob = (await req(POS, "GET", "/api/pos/bootstrap", { jar: owner })).json;
  r = await rpc(owner, "settings.update", { ...ob.settings, phone: "029999999" });
  check("R1 (D-03) แก้เบอร์ร้านแล้วฟอร์มแสดงเบอร์ใหม่", r.status === 200 && r.json?.data?.settings.phone === "029999999", short(r));
  r = await rpc(owner, "settings.update", { ...ob.settings, promptPayId: "12345" });
  check("R2 หมายเลขพร้อมเพย์ผิดรูปแบบถูกปฏิเสธ", r.status === 422, short(r));
  r = await rpc(owner, "settings.update", { ...ob.settings, phone: "029999999", promptPayId: "081-234-5678" });
  check("R3 หมายเลขพร้อมเพย์ที่ถูกต้องบันทึกเป็นตัวเลขล้วน", r.status === 200 && r.json?.data?.settings.promptPayId === "0812345678", short(r));
  const drB01 = await posDb.cashDrawer.findFirst({ where: { branchId: boot.branch.id } });
  check("R4 (H-03) รายการเงินเข้าลิ้นชักเก็บชื่อผู้ทำ", drB01?.movements?.[0]?.performedBy === "แคชเชียร์ 1", JSON.stringify(drB01?.movements));
  r = await rpc(cashier, "sale.create", { clientRef: crypto.randomBytes(12).toString("hex"), items: [{ productId: pA.id, quantity: 1 }], paymentMethod: "promptpay" });
  check("R5 ปิดกะวันนี้แล้ว (F-08) ขายต่อไม่ได้", r.status === 409 && r.json?.code === "drawer_closed", short(r));
  r = await rpc(owner, "branch.save", { id: b2, name: "สาขาสยาม", address: "สยาม", phone: "", isActive: false });
  check("R6 ปิดสาขา B02 ที่พนักงาน EMP-003 ผูกไว้สาขาเดียว", r.status === 200, short(r));
  r = await rpc(c2, "drawer.addMovement", { type: "in", amount: 1 });
  check("R7 (K-08) เครื่องพนักงานที่ค้าง login ได้ code no_branch (หน้าจอพาออกจากระบบ)", r.status === 403 && r.json?.code === "no_branch", short(r));
  r = await req(POS, "GET", "/", { jar: c2 });
  const loc1 = r.headers.get("location") || "";
  check("R8 (K-08) หน้าร้านส่งไป /auth/signout ไม่ใช่ /login", [303, 307].includes(r.status) && loc1.includes("/auth/signout?reason=branch"), short(r) + " " + loc1);
  r = await req(POS, "GET", "/auth/signout?reason=branch", { jar: c2 });
  check("R9 (K-08) signout ลบ session แล้วไป /login?error=branch", r.status === 303 && (r.headers.get("location") || "").includes("/login?error=branch") && !c2.c.pos_sid, short(r));
  r = await req(POS, "GET", "/login?error=branch", { jar: c2 });
  check("R10 (K-08) หน้า login แสดงได้ ไม่วนรีไดเรกต์", r.status === 200 && r.text.includes("ยังไม่ได้ผูกกับสาขาที่เปิดอยู่"), short(r));
  r = await req(POS, "GET", "/", { jar: c2 });
  check("R11 (K-08) เข้า / อีกครั้งไปหน้า login ตามปกติ", [307, 308].includes(r.status) && (r.headers.get("location") || "").endsWith("/login"), short(r));
  await rpc(owner, "branch.save", { id: b2, name: "สาขาสยาม", address: "สยาม", phone: "", isActive: true });
  if (process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD) {
    const adm = new Jar();
    r = await req(RENTAL, "POST", "/api/admin/login", { jar: adm, body: { email: process.env.E2E_ADMIN_EMAIL, password: process.env.E2E_ADMIN_PASSWORD } });
    const job = await rental.provisioningJob.create({
      data: { tenantId: tenant.id, action: "update_plan", payload: {}, status: "pending", attempts: 3, nextRunAt: new Date(Date.now() + 3600e3) },
    });
    r = await req(RENTAL, "POST", `/api/admin/tenants/${tenant.id}/actions`, { jar: adm, body: { action: "retry", reason: "e2e: ส่งงานที่รอลองใหม่ทันที" } });
    let jobNow = null;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      jobNow = await rental.provisioningJob.findUnique({ where: { id: job.id } });
      if (jobNow?.status === "done") break;
    }
    check("R12 (Q-04) กดส่งงานให้ POS ใหม่ได้ตอนงานรอลองใหม่ แล้วงานส่งสำเร็จทันที", r.status === 200 && jobNow?.status === "done", `${short(r)} job=${jobNow?.status}`);
  } else console.log("- R12 (Q-04) ข้าม: ตั้ง E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (admin ที่ไม่ได้เปิด 2FA บนฐานข้อมูลทดสอบ) เพื่อทดสอบ");

  // ---------- K. พร้อมเพย์ล้มเหลวต้องไม่บอกว่า "บัตรถูกปฏิเสธ" ----------
  const buyer2 = new Jar();
  const s2 = await req(RENTAL, "POST", "/api/signup", {
    jar: buyer2,
    body: {
      plan: "starter", billingCycle: "monthly", slug: `e2e-pp-${rnd}`, ownerName: "E2E PP", email: `e2e-pp-${rnd}@example.test`,
      ownerPhone: "0812345678", password, shopName: "ร้านพร้อมเพย์", shopType: "retail", firstBranchName: "สาขาหลัก",
      shopPhone: "021234567", addressLine1: "1", subdistrict: "ก", district: "ข", province: "กรุงเทพมหานคร", postcode: "10110", acceptTerms: true,
    },
  });
  const co2 = s2.json?.checkoutId;
  r = await req(RENTAL, "POST", `/api/checkout/${co2}/charge`, { jar: buyer2, body: { method: "promptpay" } });
  r = await req(RENTAL, "POST", `/api/checkout/${co2}/simulate`, { jar: buyer2, body: { outcome: "fail" } });
  let pp = null;
  for (let i = 0; i < 20; i++) {
    await sleep(700);
    pp = await req(RENTAL, "GET", `/api/checkout/${co2}`, { jar: buyer2 });
    if (pp.json?.status === "failed") break;
  }
  check(
    "K1 พร้อมเพย์ล้มเหลว: ข้อความพูดถึงพร้อมเพย์ ไม่ใช่บัตร",
    pp?.json?.status === "failed" && /พร้อมเพย์/.test(pp.json.failureMessage || "") && !/บัตร/.test(pp.json.failureMessage || ""),
    short(pp)
  );

  // ---------- J. ส่งออก / ออกจากระบบ ----------
  r = await req(POS, "GET", "/api/pos/export", { jar: owner });
  check("J1 เจ้าของส่งออกข้อมูลร้าน (JSON)", r.status === 200 && r.json?.sales?.length >= 3 && /attachment/.test(r.headers.get("content-disposition") || ""), short(r));
  r = await req(POS, "POST", "/api/pos/logout", { jar: owner });
  r = await req(POS, "GET", "/api/pos/bootstrap", { jar: owner });
  check("J2 ออกจากระบบแล้วใช้ API ไม่ได้", r.status === 401, short(r));

  console.log(`\n${pass} ผ่าน, ${failures.length} ไม่ผ่าน${failures.length ? `: ${failures.join(" | ")}` : ""}`);
  if (failures.length) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await rental.$disconnect();
    await posDb.$disconnect();
  });
