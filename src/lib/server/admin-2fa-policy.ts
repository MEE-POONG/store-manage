import type { AdminUser } from "@prisma/client";

/**
 * ADMIN_REQUIRE_2FA: "1" บังคับทุกคน | "0" ไม่บังคับ | ไม่ตั้ง = บังคับเฉพาะ production
 * ถูกบังคับแต่ยังไม่ตั้งค่า: login ได้ แต่ใช้งานได้แค่หน้า "บัญชีของฉัน" จนกว่าจะเปิด 2FA
 */
export function twoFactorRequired(): boolean {
  const v = process.env.ADMIN_REQUIRE_2FA;
  if (v === "1" || v === "true") return true;
  if (v === "0" || v === "false") return false;
  return process.env.NODE_ENV === "production";
}

export const has2fa = (a: Pick<AdminUser, "totpEnabledAt" | "totpSecret">) => Boolean(a.totpEnabledAt && a.totpSecret);

/** admin คนนี้ต้องไปตั้ง 2FA ก่อนใช้งานส่วนอื่น */
export const needs2faSetup = (a: Pick<AdminUser, "totpEnabledAt" | "totpSecret">) => twoFactorRequired() && !has2fa(a);
