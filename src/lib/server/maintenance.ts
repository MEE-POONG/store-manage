import { prisma } from "./prisma";
import { retryFailedEmails } from "./mail";
import { cleanupResetTokens } from "./password-reset";

/** งานดูแลระบบทุก ~10 นาที: ส่งอีเมลที่ล้มเหลวซ้ำ ล้าง session/token ที่หมดอายุ */
export async function runMaintenance() {
  const now = new Date();
  const mail = await retryFailedEmails();
  const sessions = await prisma.session.deleteMany({ where: { expiresAt: { lt: now } } });
  const usedTokens = await prisma.usedToken.deleteMany({ where: { expiresAt: { lt: now } } });
  const resetTokens = await cleanupResetTokens();
  return { mail, expiredSessions: sessions.count, expiredHandoffTokens: usedTokens.count, resetTokens };
}
