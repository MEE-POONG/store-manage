import type { DataMigration } from "../../scripts/db/migrate";

/**
 * เฟส 6: Payment.refundedAmount เป็นช่องใหม่ (default 0)
 * เอกสารเดิมไม่มีช่องนี้ -> ใส่ 0 ให้ เพื่อให้การจองยอดคืนเงินแบบมีเงื่อนไข (refundedAmount = 0) ทำงาน
 * รันซ้ำได้: แตะเฉพาะเอกสารที่ยังไม่มีช่อง
 */
const migration: DataMigration = {
  description: "ตั้ง refundedAmount = 0 ให้ payment เดิม",
  async up(prisma) {
    await prisma.$runCommandRaw({
      update: "saas_Payment",
      updates: [{ q: { refundedAmount: { $exists: false } }, u: { $set: { refundedAmount: 0 } }, multi: true }],
    });
  },
};
export default migration;
