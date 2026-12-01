import crypto from "node:crypto";
import { POS_SIGNING_SECRET } from "./secrets";

/**
 * Handoff token: ส่งเจ้าของร้านจากเว็บเช่าแพลนไปเข้าร้าน <slug> โดยไม่ต้อง login ซ้ำ
 * รูปแบบ JWT HS256 อายุ 60 วินาที ใช้ได้ครั้งเดียว (จำ jti ใน UsedToken)
 * ฝั่ง POS ตรวจลายเซ็น อายุ aud slug และจำ jti กันใช้ซ้ำเอง (ดู docs/pos-requirements.md, ตัวอย่างใน tools/mock-pos)
 */
export interface HandoffClaims {
  aud: "pos";
  sub: string; // ownerId
  tenantId: string;
  slug: string;
  email: string;
  name: string;
  jti: string;
  iat: number;
  exp: number;
}

const TTL_SECONDS = 60;
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");

function hmac(data: string) {
  return crypto.createHmac("sha256", POS_SIGNING_SECRET()).update(data).digest("base64url");
}

export function signHandoff(input: { ownerId: string; tenantId: string; slug: string; email: string; name: string }): string {
  const now = Math.floor(Date.now() / 1000);
  const claims: HandoffClaims = {
    aud: "pos",
    sub: input.ownerId,
    tenantId: input.tenantId,
    slug: input.slug,
    email: input.email,
    name: input.name,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + TTL_SECONDS,
  };
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64(JSON.stringify(claims));
  return `${head}.${body}.${hmac(`${head}.${body}`)}`;
}
