/**
 * เทสต์หน่วย (ไม่ต้องมีฐานข้อมูล/เซิร์ฟเวอร์): npm test
 * ครอบคลุมสูตรเงินของหน้าขาย, การแยก host ร้าน, สิทธิ์ตามบทบาท, ลายเซ็นสัญญา และ PIN
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTotals, bangkokDateKey } from "../src/lib/shared/money";
import { permissionsFor } from "../src/lib/shared/permissions";
import { slugFromHost } from "../src/lib/server/host";
import { computeSignature, signHeaders, verifySignature } from "../src/lib/server/signature";
import { hashPin, verifyPin } from "../src/lib/server/pin";

test("VAT รวมในราคา: ยอดจ่าย = ราคาหลังส่วนลด, VAT = 7/107", () => {
  const t = computeTotals({ lines: [{ price: 7, quantity: 3 }, { price: 25.5, quantity: 1 }], discount: 0.5, vatRate: 7, vatIncluded: true });
  assert.deepEqual(t, { subtotal: 46.5, discount: 0.5, net: 46, vatAmount: 3.01, total: 46 });
});

test("VAT แยกนอก: ยอดจ่าย = ราคา + VAT", () => {
  const t = computeTotals({ lines: [{ price: 100, quantity: 1 }], discount: 0, vatRate: 7, vatIncluded: false });
  assert.equal(t.vatAmount, 7);
  assert.equal(t.total, 107);
});

test("ส่วนลดเกินยอดถูกจำกัด และไม่มี VAT เมื่อร้านไม่ได้จด VAT", () => {
  const t = computeTotals({ lines: [{ price: 10, quantity: 2 }], discount: 50, vatRate: 0, vatIncluded: true });
  assert.equal(t.discount, 20);
  assert.equal(t.total, 0);
  assert.equal(t.vatAmount, 0);
});

test("คำนวณเป็นสตางค์ ไม่มีเศษทศนิยมลอย (0.1 + 0.2)", () => {
  const t = computeTotals({ lines: [{ price: 0.1, quantity: 1 }, { price: 0.2, quantity: 1 }], discount: 0, vatRate: 0, vatIncluded: true });
  assert.equal(t.total, 0.3);
});

test("วันที่ลิ้นชักใช้เวลาไทย", () => {
  assert.equal(bangkokDateKey(new Date("2026-12-01T18:30:00Z")), "2026-12-02");
});

test("แยก slug ร้านจาก host", () => {
  assert.equal(slugFromHost("my-shop.localhost:3001"), "my-shop");
  assert.equal(slugFromHost("127.0.0.1:3001"), null);
  assert.equal(slugFromHost("store-management.localhost:3000"), null); // ชื่อสงวน
  assert.equal(slugFromHost("a.b.localhost"), null);
  assert.equal(slugFromHost("evil.example.com"), null);
});

test("สิทธิ์ตามบทบาท", () => {
  assert.equal(permissionsFor("owner").canViewCostAndProfit, true);
  assert.equal(permissionsFor("manager").canViewCostAndProfit, false);
  assert.equal(permissionsFor("manager").canVoidSales, true);
  assert.equal(permissionsFor("cashier").canManageProducts, false);
  assert.equal(permissionsFor("cashier").canVoidSales, false);
});

test("ลายเซ็นสัญญา v1: ผ่านเมื่อถูก ไม่ผ่านเมื่อ body/เวลา ผิด", () => {
  const body = JSON.stringify({ a: 1 });
  const h = new Headers(signHeaders("POST", "/internal/v1/tenants", body));
  assert.equal(verifySignature(h, "POST", "/internal/v1/tenants", body), null);
  assert.equal(verifySignature(h, "POST", "/internal/v1/tenants", body + " "), "bad signature");
  const old = new Headers(signHeaders("POST", "/x", "", Date.now() - 301_000));
  assert.equal(verifySignature(old, "POST", "/x", ""), "timestamp out of range");
  assert.equal(computeSignature("s", "1", "get", "/p", "").length, 64);
});

test("PIN เก็บเป็น hash และตรวจได้", () => {
  const h = hashPin("2468");
  assert.ok(!h.includes("2468"));
  assert.equal(verifyPin("2468", h), true);
  assert.equal(verifyPin("2469", h), false);
  assert.equal(verifyPin("12", h), false);
});
