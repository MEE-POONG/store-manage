import type { DataMigration } from "../../scripts/db/migrate";

/**
 * เฟส 7: ช่องใหม่ที่ query กรองด้วยค่า -> ใส่ค่าเริ่มต้นให้เอกสารเดิม (รันซ้ำได้)
 * - AdminUser.recoveryCodes = []
 * - EmailLog.attempts = 0, retryable = true
 */
const migration: DataMigration = {
  description: "ค่าเริ่มต้นของช่อง 2FA และการส่งอีเมลซ้ำ",
  async up(prisma) {
    await prisma.$runCommandRaw({
      update: "saas_AdminUser",
      updates: [{ q: { recoveryCodes: { $exists: false } }, u: { $set: { recoveryCodes: [] } }, multi: true }],
    });
    await prisma.$runCommandRaw({
      update: "saas_EmailLog",
      updates: [
        { q: { attempts: { $exists: false } }, u: { $set: { attempts: 0 } }, multi: true },
        { q: { retryable: { $exists: false } }, u: { $set: { retryable: true } }, multi: true },
      ],
    });
  },
};
export default migration;
