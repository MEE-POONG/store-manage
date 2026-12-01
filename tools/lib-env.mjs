// อ่าน .env.local / .env แบบง่าย (ไม่ต้องติดตั้งแพ็กเกจ) ค่าใน environment จริงมาก่อนเสมอ
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function loadEnv(root = process.cwd()) {
  for (const f of [".env.local", ".env"]) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m || m[1] in process.env) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      process.env[m[1]] = v;
    }
  }
}

// ค่า dev เดียวกับ src/lib/server/secrets.ts (ใช้เมื่อไม่ได้ตั้งค่า หรือสั้นกว่า 16 ตัว)
export function secret(name, devFallback) {
  const v = process.env[name];
  return v && v.length >= 16 ? v : devFallback;
}
export const posApiSecret = () => secret("POS_API_SECRET", "dev-only-pos-api-secret-change-me");
export const posSigningSecret = () => secret("POS_SIGNING_SECRET", "dev-only-pos-signing-secret-change-me");

export function computeSignature(sec, ts, method, pathWithQuery, body) {
  return crypto.createHmac("sha256", sec).update(`${ts}.${method.toUpperCase()}.${pathWithQuery}.${body}`).digest("hex");
}

export function signHeaders(sec, method, pathWithQuery, body, now = Date.now()) {
  const ts = String(Math.floor(now / 1000));
  return { "X-Pos-Timestamp": ts, "X-Pos-Signature": computeSignature(sec, ts, method, pathWithQuery, body) };
}
