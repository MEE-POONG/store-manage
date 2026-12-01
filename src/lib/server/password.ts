import crypto from "node:crypto";

// scrypt จาก node:crypto (ไม่ต้องติดตั้ง native module) รูปแบบที่เก็บ: "salt:hash" (hex)
// รูปแบบเดียวกับ hashPassword เดิมใน db.ts เพื่อให้รหัสผ่านเดิมยังใช้ได้

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, "hex");
  return expected.length === test.length && crypto.timingSafeEqual(expected, test);
}
