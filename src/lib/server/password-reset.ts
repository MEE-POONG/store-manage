import crypto from "node:crypto";
import { prisma } from "./prisma";
import { withRetry } from "./tx-retry";
import { hashPassword } from "./password";
import { appUrl, sendMail } from "./mail";

const TTL_MIN = 60;
const sha = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
// MongoDB: แถวที่สร้างโดยไม่ใส่ usedAt จะ "ไม่มีช่องนี้" ซึ่ง Prisma ไม่นับว่าเท่ากับ null ต้องเช็กทั้งสองแบบ
const UNUSED = { OR: [{ usedAt: null }, { usedAt: { isSet: false } }] };

/**
 * ขอลิงก์ตั้งรหัสผ่านใหม่ (เจ้าของร้าน)
 * ตอบเหมือนกันเสมอไม่ว่าจะมีอีเมลนี้หรือไม่ (กันเดาว่าใครมีบัญชี) ลิงก์ใช้ได้ครั้งเดียวภายใน 60 นาที
 * ขอใหม่ = ลิงก์เก่าที่ยังไม่ได้ใช้ใช้ไม่ได้อีก
 */
export async function requestPasswordReset(emailRaw: string): Promise<void> {
  const email = emailRaw.trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
  const owner = await prisma.owner.findUnique({ where: { email } });
  if (!owner) return;
  const token = crypto.randomBytes(32).toString("base64url");
  // ขอซ้ำถี่ ๆ พร้อมกัน transaction จะชนกัน: ลองใหม่จนได้ทีละคำขอ (ลิงก์ล่าสุดใช้ได้ลิงก์เดียว)
  await withRetry(() =>
    prisma.$transaction([
      prisma.passwordResetToken.deleteMany({ where: { ownerId: owner.id, ...UNUSED } }),
      prisma.passwordResetToken.create({
        data: { ownerId: owner.id, tokenHash: sha(token), expiresAt: new Date(Date.now() + TTL_MIN * 60 * 1000) },
      }),
    ])
  );
  await sendMail({
    to: owner.email,
    kind: "password_reset",
    sensitive: true,
    subject: "ตั้งรหัสผ่านใหม่ SabaiPOS",
    body: [
      `เรียนคุณ ${owner.name}`,
      "มีคำขอตั้งรหัสผ่านใหม่สำหรับบัญชีเจ้าของร้านของคุณ กดลิงก์นี้ภายใน 60 นาที (ใช้ได้ครั้งเดียว):",
      appUrl(`/reset-password?token=${token}`),
      "ถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้ตามปกติ",
    ].join("\n"),
  });
}

export class ResetError extends Error {}

/** ตั้งรหัสผ่านใหม่ด้วยลิงก์ แล้วออกจากระบบทุกเครื่อง */
export async function resetPassword(token: string, password: string): Promise<void> {
  if (password.length < 8 || password.length > 200) throw new ResetError("รหัสผ่านอย่างน้อย 8 ตัวอักษร");
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new ResetError("ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว");
  const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha(token) } });
  if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) throw new ResetError("ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว ขอลิงก์ใหม่อีกครั้ง");
  const passwordHash = hashPassword(password);
  // กดส่งซ้ำพร้อมกัน: ตัวที่ชนจะลองใหม่ แล้วเจอว่าลิงก์ถูกใช้ไปแล้ว (ตอบ 400 ไม่ใช่ 500)
  await withRetry(() =>
    prisma.$transaction(async (tx) => {
      // ใช้ได้ครั้งเดียว: จองด้วยเงื่อนไข "ยังไม่ถูกใช้"
      const claimed = await tx.passwordResetToken.updateMany({ where: { id: row.id, ...UNUSED }, data: { usedAt: new Date() } });
      if (!claimed.count) throw new ResetError("ลิงก์นี้ถูกใช้ไปแล้ว");
      await tx.owner.update({ where: { id: row.ownerId }, data: { passwordHash } });
      await tx.session.deleteMany({ where: { ownerId: row.ownerId } });
    })
  );
}

/** ลบลิงก์ที่หมดอายุ/ใช้แล้วเกิน 1 วัน (cron maintenance) */
export async function cleanupResetTokens() {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  // usedAt ต้องมีค่าจริง: บน MongoDB เงื่อนไข lt ของ Prisma นับค่า null ว่าน้อยกว่าด้วย
  const r = await prisma.passwordResetToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: dayAgo } }, { usedAt: { not: null, lt: dayAgo } }] },
  });
  return r.count;
}
