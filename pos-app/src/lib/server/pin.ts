import crypto from "node:crypto";

/** PIN พนักงาน 4-6 หลัก เก็บเป็น scrypt "salt:hash" */
export const PIN_RE = /^\d{4,6}$/;

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(pin, salt, 32, { N: 4096 }).toString("hex")}`;
}

export function verifyPin(pin: string, stored: string | null | undefined): boolean {
  if (!stored || !PIN_RE.test(pin)) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pin, salt, 32, { N: 4096 });
  const want = Buffer.from(hash, "hex");
  return want.length === test.length && crypto.timingSafeEqual(want, test);
}
