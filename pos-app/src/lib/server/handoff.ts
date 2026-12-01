import crypto from "node:crypto";
import { db, isUniqueViolation } from "./db";
import { POS_SIGNING_SECRET } from "./env";

/** claims ของ handoff token ที่เว็บเช่าแพลนเซ็น (JWT HS256 อายุ 60 วินาที ใช้ครั้งเดียว) */
export interface HandoffClaims {
  aud: string;
  sub: string; // ownerId ฝั่งเช่าแพลน
  tenantId: string;
  slug: string;
  email: string;
  name: string;
  jti: string;
  iat: number;
  exp: number;
}

/**
 * ตรวจ handoff token ตามสัญญา v1: ลายเซ็น HS256, aud == "pos", ยังไม่หมดอายุ, slug ตรงกับร้าน, jti ไม่เคยใช้
 * ผ่านแล้วจด jti ทันที (unique index กันใช้ซ้ำแม้ยิงพร้อมกัน)
 */
export async function consumeHandoff(token: string, slug: string): Promise<HandoffClaims | string> {
  const [h, b, s] = String(token || "").split(".");
  if (!h || !b || !s) return "malformed";
  let header: { alg?: string };
  try {
    header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
  } catch {
    return "malformed";
  }
  if (header.alg !== "HS256") return "bad algorithm";
  const want = Buffer.from(crypto.createHmac("sha256", POS_SIGNING_SECRET()).update(`${h}.${b}`).digest("base64url"));
  const got = Buffer.from(s);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return "bad signature";
  let c: HandoffClaims;
  try {
    c = JSON.parse(Buffer.from(b, "base64url").toString("utf8"));
  } catch {
    return "bad payload";
  }
  const now = Math.floor(Date.now() / 1000);
  if (c.aud !== "pos") return "wrong audience";
  if (c.slug !== slug) return "wrong shop";
  if (typeof c.exp !== "number" || c.exp < now) return "expired";
  if (typeof c.iat === "number" && c.iat > now + 120) return "issued in the future";
  if (!c.jti || typeof c.jti !== "string") return "missing jti";
  try {
    await db.usedHandoff.create({ data: { jti: c.jti, expiresAt: new Date((c.exp + 3600) * 1000) } });
  } catch (e) {
    if (isUniqueViolation(e)) return "already used";
    throw e;
  }
  // เก็บกวาด jti ที่หมดอายุแล้ว (ไม่ต้องรอ)
  void db.usedHandoff.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
  return c;
}
