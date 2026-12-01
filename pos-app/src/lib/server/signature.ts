import crypto from "node:crypto";
import { POS_API_SECRET } from "./env";

/**
 * ลายเซ็นคำขอระหว่างเว็บเช่าแพลน <-> POS (สัญญา v1 ใช้ทั้งสองทาง)
 *   X-Pos-Timestamp: วินาที unix
 *   X-Pos-Signature: hex(HMAC-SHA256(POS_API_SECRET, `${ts}.${METHOD}.${path}.${body}`))
 */
export const MAX_SKEW_SECONDS = 300;

export function computeSignature(secret: string, ts: string, method: string, path: string, body: string) {
  return crypto.createHmac("sha256", secret).update(`${ts}.${method.toUpperCase()}.${path}.${body}`).digest("hex");
}

export function signHeaders(method: string, path: string, body: string, now = Date.now()): Record<string, string> {
  const ts = String(Math.floor(now / 1000));
  return { "X-Pos-Timestamp": ts, "X-Pos-Signature": computeSignature(POS_API_SECRET(), ts, method, path, body) };
}

export function verifySignature(headers: Headers, method: string, path: string, body: string, now = Date.now()): string | null {
  const ts = headers.get("x-pos-timestamp") || "";
  const sig = headers.get("x-pos-signature") || "";
  if (!/^\d{9,11}$/.test(ts) || !/^[a-f0-9]{64}$/.test(sig)) return "missing signature";
  if (Math.abs(Math.floor(now / 1000) - Number(ts)) > MAX_SKEW_SECONDS) return "timestamp out of range";
  const want = Buffer.from(computeSignature(POS_API_SECRET(), ts, method, path, body), "hex");
  const got = Buffer.from(sig, "hex");
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return "bad signature";
  return null;
}
