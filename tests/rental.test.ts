/**
 * เทสต์หน่วยของเว็บเช่าแพลน (บั๊กที่แก้แล้ว กันไม่ให้กลับมา): npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBaht } from "../src/lib/saas/plans";
import { buildMockEvent } from "../src/lib/server/providers/mock";

test("บั๊ก: หน้าอัปเกรดแสดง ฿299.93 ตรงกับยอดที่ตัดจริง (ไม่ปัดเป็น ฿300)", () => {
  assert.equal(formatBaht(299.93), "฿299.93");
  assert.equal(formatBaht(299), "฿299");
  assert.equal(formatBaht(1290), "฿1,290");
  assert.equal(formatBaht(0.5), "฿0.50");
});

test("บั๊ก: พร้อมเพย์ล้มเหลวไม่แสดงข้อความ 'บัตรถูกปฏิเสธ'", () => {
  const pp = buildMockEvent({ id: "c", amount: 100, paymentId: "p" }, "fail", "PROMPTPAY");
  assert.ok(!pp.data.failure_message?.includes("บัตร"));
  assert.ok(pp.data.failure_message?.includes("พร้อมเพย์"));
  const card = buildMockEvent({ id: "c", amount: 100, paymentId: "p" }, "fail", "CARD");
  assert.ok(card.data.failure_message?.includes("บัตร"));
});

// ---------- รอบแก้บั๊กหลังทดสอบ 173 เคส ----------
import { prorate } from "../src/lib/server/renewals";
import { slugInput, validateSlugFormat } from "../src/lib/saas/slug";

const sub = (start: string, end: string) =>
  ({ currentPeriodStart: new Date(start), currentPeriodEnd: new Date(end) }) as Parameters<typeof prorate>[0];

test("บั๊ก J-07: ส่วนต่างอัปเกรดคงที่ทั้งวัน (ยอดที่แสดง = ยอดที่ตัดแม้กดจ่ายช้ากว่าหลายนาที)", () => {
  const s = sub("2026-12-01T05:00:00Z", "2027-01-01T05:00:00Z"); // 31 วัน
  const a = prorate(s, 29900, 129000, new Date("2026-12-03T01:00:00Z"));
  const b = prorate(s, 29900, 129000, new Date("2026-12-03T01:07:30Z"));
  assert.equal(a, b);
  assert.equal(a, Math.round((99100 * 30) / 31)); // เหลือ 29 วัน 4 ชม. = นับ 30 วัน (เศษวันนับเป็นวันเต็ม)
  assert.equal(prorate(s, 29900, 129000, new Date("2026-12-01T05:00:00Z")), 99100); // ทั้งรอบ = ส่วนต่างเต็ม
  assert.equal(prorate(s, 29900, 129000, new Date("2027-01-02T00:00:00Z")), 0); // หมดรอบแล้ว
});

test("บั๊ก A-04/A-05: พิมพ์ slug ทีละตัวได้ขีด และค่าผิดรูปแบบถูกเตือน ไม่ถูกแก้เงียบ ๆ", () => {
  let typed = "";
  for (const ch of "mt-shop1") typed = slugInput(typed + ch);
  assert.equal(typed, "mt-shop1");
  assert.equal(validateSlugFormat(typed), null);
  assert.ok(validateSlugFormat(slugInput("-shop")));
  assert.ok(validateSlugFormat(slugInput("Shop_1")));
  assert.ok(validateSlugFormat(slugInput("store-management")));
  assert.ok(validateSlugFormat(slugInput("ab")));
  // SU-03: ช่องว่างและตัวพิมพ์ใหญ่ไม่ถูกแปลงให้เงียบ ๆ ต้องขึ้นว่ารูปแบบผิด
  assert.equal(slugInput("my shop"), "my shop");
  assert.ok(validateSlugFormat(slugInput("my shop")));
  assert.ok(validateSlugFormat(slugInput("MyShop")));
});
