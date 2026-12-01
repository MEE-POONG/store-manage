import crypto from "node:crypto";
import type { NextRequest } from "next/server";

/** cron ของ server เรียกด้วย Authorization: Bearer $CRON_SECRET (production ต้องตั้ง, dev ไม่ตั้งก็เรียกได้) */
export function cronAuthorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  const got = Buffer.from(req.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
