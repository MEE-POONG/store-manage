import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { SESSION_SECRET } from "./secrets";

/**
 * cookie ผูกหน้า checkout กับ browser ที่สมัคร (กันคนอื่นเดา id แล้วเปิดหน้าชำระเงิน/เอาลิงก์เข้าร้าน)
 * ค่า = HMAC(subscriptionId) ไม่ต้องเก็บใน DB
 */
export const CHECKOUT_COOKIE = "sp_checkout";

function tokenFor(subscriptionId: string): string {
  return crypto.createHmac("sha256", SESSION_SECRET()).update(`checkout:${subscriptionId}`).digest("base64url");
}

export function setCheckoutCookie(res: NextResponse, subscriptionId: string) {
  res.cookies.set(CHECKOUT_COOKIE, `${subscriptionId}.${tokenFor(subscriptionId)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
}

/** ใช้ใน server component / route handler */
export async function hasCheckoutAccess(subscriptionId: string): Promise<boolean> {
  const raw = (await cookies()).get(CHECKOUT_COOKIE)?.value || "";
  const [id, sig] = raw.split(".");
  if (id !== subscriptionId || !sig) return false;
  const expected = Buffer.from(tokenFor(subscriptionId));
  const got = Buffer.from(sig);
  return expected.length === got.length && crypto.timingSafeEqual(expected, got);
}
