#!/usr/bin/env node
/**
 * ทดสอบว่าแอป POS ทำตามสัญญา v1 (docs/pos-contract.yaml) ครบไหม
 *   npm run pos:contract-test                      (ยิงไป POS_API_URL หรือ http://127.0.0.1:3001)
 *   POS_API_URL=https://pos-staging.example node tools/pos-contract-test.mjs
 * ทีม POS ใช้ตัวนี้เช็กของจริงได้ ต้องใช้ POS_API_SECRET เดียวกัน
 * สร้างร้านทดสอบ slug "contract-test-xxxxxx" ทิ้งไว้ (ยกเลิกแล้วตอนจบ) อย่ารันกับ production
 */
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv, posApiSecret, signHeaders } from "./lib-env.mjs";

loadEnv(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const BASE = (process.env.POS_API_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
if (/prod/i.test(BASE) && !process.env.I_KNOW_THIS_IS_PROD) {
  console.error("ดูเหมือนเป็น production ไม่รันให้ (ตั้ง I_KNOW_THIS_IS_PROD=1 ถ้าแน่ใจ)");
  process.exitCode = 2;
  throw new Error("refused");
}

let pass = 0;
let fail = 0;
const check = (name, ok, extra = "") => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "✓" : "✗"} ${name}${!ok && extra ? `  -> ${extra}` : ""}`);
};

async function call(method, p, body, { sign = true, tamper = false, skew = 0, requestId } = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  const headers = { accept: "application/json", "X-Pos-Contract": "1" };
  if (text) headers["content-type"] = "application/json";
  if (sign) Object.assign(headers, signHeaders(posApiSecret(), method, p, tamper ? text + " " : text, Date.now() + skew * 1000));
  if (requestId) {
    headers["X-Request-Id"] = requestId;
    headers["Idempotency-Key"] = requestId;
  }
  const r = await fetch(BASE + p, { method, headers, body: text || undefined });
  let data = null;
  try {
    data = await r.json();
  } catch {}
  return { status: r.status, data };
}

const tenantId = crypto.randomBytes(12).toString("hex");
const slug = `contract-test-${crypto.randomBytes(3).toString("hex")}`;
const plan = { code: "pro", name: "Pro", limits: { branches: 1, employees: 10, products: null } };
const createBody = {
  tenantId,
  slug,
  name: "ร้านทดสอบสัญญา",
  status: "active",
  plan: { code: "starter", name: "Starter", limits: { branches: 1, employees: 2, products: 500 } },
  currentPeriodEnd: new Date(Date.now() + 30 * 864e5).toISOString(),
  owner: { email: `${slug}@example.test`, name: "ทดสอบ", phone: "0800000000" },
  store: {
    shopType: "retail",
    phone: "0800000000",
    address: { line1: "1 ถ.ทดสอบ", subdistrict: "ทดสอบ", district: "ทดสอบ", province: "กรุงเทพมหานคร", postcode: "10100" },
    promptPayId: null,
    vatRegistered: false,
    taxpayerName: null,
    taxId: null,
    rdBranchCode: "00000",
    vatRate: 7,
    vatMode: "included",
    receiptFooter: null,
  },
  firstBranch: { no: 1, code: "B01", name: "สาขาหลัก" },
  seed: "empty",
};
const T = `/internal/v1/tenants`;
const P = (a) => `${T}/${tenantId}${a}`;

console.log(`POS contract v1 test -> ${BASE}  (tenant ${tenantId}, slug ${slug})\n`);
try {
  // ความปลอดภัย
  let r = await call("POST", T, createBody, { sign: false });
  check("ไม่มีลายเซ็น -> 401", r.status === 401, r.status);
  r = await call("POST", T, createBody, { tamper: true });
  check("ลายเซ็นไม่ตรง body -> 401", r.status === 401, r.status);
  r = await call("POST", T, createBody, { skew: -600 });
  check("timestamp เก่าเกิน 300 วิ -> 401", r.status === 401, r.status);

  // สร้างร้าน + idempotent
  r = await call("POST", T, createBody, { requestId: crypto.randomUUID() });
  check("สร้างร้าน -> 201 + posTenantRef", r.status === 201 && typeof r.data?.posTenantRef === "string", JSON.stringify(r));
  const ref = r.data?.posTenantRef;
  r = await call("POST", T, createBody, { requestId: crypto.randomUUID() });
  check("สร้างซ้ำ tenantId เดิม -> 200 ref เดิม", r.status === 200 && r.data?.posTenantRef === ref, JSON.stringify(r));
  r = await call("POST", T, { ...createBody, tenantId: crypto.randomBytes(12).toString("hex") });
  check("slug ซ้ำกับร้านอื่น -> 422", r.status === 422, r.status);
  r = await call("POST", T, { tenantId: crypto.randomBytes(12).toString("hex") });
  check("ข้อมูลไม่ครบ -> 422", r.status === 422, r.status);

  // ร้านเปล่า
  r = await call("GET", P("/usage"));
  check(
    "usage ร้านใหม่ = 1 สาขา 1 ผู้ใช้ 0 สินค้า",
    r.status === 200 && r.data?.activeBranches === 1 && r.data?.employees === 1 && r.data?.products === 0,
    JSON.stringify(r)
  );

  // เปลี่ยนแพลน / ระงับ / เปิด (ทำซ้ำได้)
  r = await call("PATCH", P("/plan"), { plan, currentPeriodEnd: createBody.currentPeriodEnd });
  check("เปลี่ยนแพลน -> 200", r.status === 200, JSON.stringify(r));
  r = await call("POST", P("/suspend"), { reason: "contract test" });
  check("ระงับ -> 200", r.status === 200, JSON.stringify(r));
  r = await call("POST", P("/suspend"), { reason: "contract test" });
  check("ระงับซ้ำ -> 200", r.status === 200, JSON.stringify(r));
  r = await call("POST", P("/resume"), { currentPeriodEnd: createBody.currentPeriodEnd });
  check("เปิดอีกครั้ง -> 200", r.status === 200, JSON.stringify(r));

  // ไม่พบร้าน
  r = await call("POST", `${T}/${"0".repeat(24)}/suspend`, { reason: "x" });
  check("ร้านที่ไม่มี -> 404", r.status === 404, r.status);

  r = await call("POST", P("/cancel"), { reason: "contract test cleanup" });
  check("ยกเลิกร้าน -> 200", r.status === 200, JSON.stringify(r));
} catch (e) {
  fail++;
  console.log(`✗ เชื่อมต่อ ${BASE} ไม่ได้: ${e.message}`);
}

console.log(`\n${pass} ผ่าน, ${fail} ไม่ผ่าน`);
// ใช้ exitCode แทน process.exit() (Node 24 บน Windows crash ตอนออกด้วย process.exit)
process.exitCode = fail ? 1 : 0;
