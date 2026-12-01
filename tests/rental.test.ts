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
