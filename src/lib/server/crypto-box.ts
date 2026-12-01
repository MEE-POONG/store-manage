import crypto from "node:crypto";

/**
 * เข้ารหัสค่าลับที่ต้องเก็บใน DB (เช่น secret ของ 2FA) ด้วย AES-256-GCM
 * key = sha256(TOTP_ENCRYPTION_KEY) — production ต้องตั้งเอง อย่างน้อย 32 ตัว และห้ามเปลี่ยนภายหลัง
 * (ถ้าเปลี่ยน key admin ทุกคนต้องรีเซ็ต 2FA ใหม่)
 */
function key(): Buffer {
  const raw = process.env.TOTP_ENCRYPTION_KEY || "";
  if (raw.length < 32) {
    if (process.env.NODE_ENV === "production") throw new Error("TOTP_ENCRYPTION_KEY ต้องตั้งค่าและยาวอย่างน้อย 32 ตัวอักษร");
    return crypto.createHash("sha256").update("dev-only-totp-key-change-me").digest();
  }
  return crypto.createHash("sha256").update(raw).digest();
}

export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(":");
}

export function unseal(box: string): string {
  const [v, iv, tag, ct] = box.split(":");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("bad sealed value");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}
