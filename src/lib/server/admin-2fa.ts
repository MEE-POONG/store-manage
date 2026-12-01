import crypto from "node:crypto";
import type { AdminUser } from "@prisma/client";
import { prisma } from "./prisma";
import { audit } from "./admin";
import { seal, unseal } from "./crypto-box";
import { newTotpSecret, otpauthUri, verifyTotp } from "./totp";
import { verifyPassword } from "./password";
import { ActionError } from "./tenant-actions";

import { has2fa, twoFactorRequired } from "./admin-2fa-policy";

/** ยืนยันตัวตน 2 ชั้นของ admin (TOTP + รหัสสำรอง 10 รหัส) นโยบายบังคับใช้อยู่ใน admin-2fa-policy.ts */
export { has2fa, twoFactorRequired };

const ISSUER = "SabaiPOS Admin";
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const normRecovery = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function newRecoveryCodes(): { plain: string[]; hashes: string[] } {
  const plain = Array.from({ length: 10 }, () => {
    const r = crypto.randomBytes(5).toString("hex"); // 10 ตัว
    return `${r.slice(0, 5)}-${r.slice(5)}`;
  });
  return { plain, hashes: plain.map((p) => sha(normRecovery(p))) };
}

/** เริ่มตั้งค่า: สร้าง secret รอยืนยัน คืนข้อมูลให้สแกน QR */
export async function start2fa(admin: AdminUser) {
  if (has2fa(admin)) throw new ActionError("เปิด 2FA อยู่แล้ว");
  const secret = newTotpSecret();
  await prisma.adminUser.update({ where: { id: admin.id }, data: { totpPendingSecret: seal(secret) } });
  const uri = otpauthUri(admin.email, ISSUER, secret);
  const QR = await import("qrcode");
  const qr = await QR.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
  return { secret, uri, qr };
}

/** ยืนยันรหัสแรกจากแอป แล้วเปิดใช้ คืนรหัสสำรอง (แสดงครั้งเดียว) */
export async function confirm2fa(admin: AdminUser, code: string) {
  if (has2fa(admin)) throw new ActionError("เปิด 2FA อยู่แล้ว");
  if (!admin.totpPendingSecret) throw new ActionError("กรุณากดเริ่มตั้งค่าใหม่");
  const secret = unseal(admin.totpPendingSecret);
  const step = verifyTotp(secret, code);
  if (step == null) throw new ActionError("รหัสไม่ถูกต้อง ตรวจเวลาในมือถือให้ตรง แล้วลองรหัสใหม่");
  const codes = newRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    await tx.adminUser.update({
      where: { id: admin.id },
      data: {
        totpSecret: seal(secret),
        totpPendingSecret: null,
        totpEnabledAt: new Date(),
        totpLastStep: step,
        recoveryCodes: codes.hashes,
      },
    });
    await audit(tx, { adminId: admin.id, action: "admin.2fa_enable", targetType: "admin", targetId: admin.id, reason: "เปิดใช้ 2FA" });
  });
  return { recoveryCodes: codes.plain };
}

/**
 * ตรวจรหัสตอน login: รหัส 6 หลักจากแอป (ใช้ซ้ำไม่ได้) หรือรหัสสำรอง (ใช้แล้วหมดไป)
 * คืน "totp" | "recovery" | null
 */
export async function verifyAdminSecondFactor(admin: AdminUser, codeRaw: string): Promise<"totp" | "recovery" | null> {
  if (!has2fa(admin)) return null;
  const code = String(codeRaw || "").trim().slice(0, 40);
  if (/^\d{3}\s?\d{3}$/.test(code)) {
    const step = verifyTotp(unseal(admin.totpSecret!), code.replace(/\s/g, ""));
    if (step == null) return null;
    // จองช่วงเวลาแบบมีเงื่อนไข: รหัสเดิม/ช่วงก่อนหน้า ใช้ซ้ำไม่ได้แม้ยิงพร้อมกัน
    const r = await prisma.adminUser.updateMany({
      where: { id: admin.id, OR: [{ totpLastStep: null }, { totpLastStep: { isSet: false } }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    return r.count ? "totp" : null;
  }
  const h = sha(normRecovery(code));
  if (!admin.recoveryCodes.includes(h)) return null;
  const r = await prisma.adminUser.updateMany({
    where: { id: admin.id, recoveryCodes: { has: h } },
    data: { recoveryCodes: admin.recoveryCodes.filter((x) => x !== h) },
  });
  if (!r.count) return null;
  await audit(prisma, {
    adminId: admin.id,
    action: "admin.2fa_recovery_used",
    targetType: "admin",
    targetId: admin.id,
    reason: `ใช้รหัสสำรอง เหลือ ${admin.recoveryCodes.length - 1} รหัส`,
  });
  return "recovery";
}

async function requireCurrent(admin: AdminUser, code: string) {
  const ok = await verifyAdminSecondFactor(admin, code);
  if (!ok) throw new ActionError("รหัส 2FA ไม่ถูกต้อง");
}

/** สร้างรหัสสำรองชุดใหม่ (ชุดเก่าใช้ไม่ได้) */
export async function regenerateRecovery(admin: AdminUser, code: string) {
  if (!has2fa(admin)) throw new ActionError("ยังไม่ได้เปิด 2FA");
  await requireCurrent(admin, code);
  const codes = newRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    await tx.adminUser.update({ where: { id: admin.id }, data: { recoveryCodes: codes.hashes } });
    await audit(tx, { adminId: admin.id, action: "admin.2fa_recovery_regen", targetType: "admin", targetId: admin.id, reason: "สร้างรหัสสำรองใหม่" });
  });
  return { recoveryCodes: codes.plain };
}

/** ปิด 2FA ของตัวเอง (ทำไม่ได้เมื่อระบบบังคับ) */
export async function disable2fa(admin: AdminUser, input: { password?: unknown; code?: unknown }) {
  if (twoFactorRequired()) throw new ActionError("ระบบบังคับใช้ 2FA ปิดไม่ได้ (ถ้าเปลี่ยนมือถือ ให้ Super admin รีเซ็ต 2FA ให้)");
  if (!has2fa(admin)) throw new ActionError("ยังไม่ได้เปิด 2FA");
  if (!verifyPassword(String(input.password ?? ""), admin.passwordHash)) throw new ActionError("รหัสผ่านไม่ถูกต้อง");
  await requireCurrent(admin, String(input.code ?? ""));
  await prisma.$transaction(async (tx) => {
    await tx.adminUser.update({
      where: { id: admin.id },
      data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] },
    });
    await audit(tx, { adminId: admin.id, action: "admin.2fa_disable", targetType: "admin", targetId: admin.id, reason: "ปิด 2FA ด้วยตัวเอง" });
  });
}

/** ค่าที่ใช้ล้าง 2FA (Super admin รีเซ็ตให้คนที่ทำมือถือหาย) */
export const CLEAR_2FA = { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] as string[] };
