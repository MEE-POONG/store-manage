/** จำกัดจำนวนครั้งในหน่วยความจำ (เครื่องเดียว) ใช้กันเดา PIN */
type Bucket = { count: number; resetAt: number };
const g = globalThis as unknown as { __posRateLimit?: Map<string, Bucket> };
const buckets = (g.__posRateLimit ??= new Map<string, Bucket>());

export function rateLimit(key: string, max: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  if (buckets.size > 10_000) buckets.forEach((v, k) => v.resetAt <= now && buckets.delete(k));
  return { ok: b.count <= max, retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
}

/** IP จริงของผู้ใช้ = ค่าตัวสุดท้ายของ X-Forwarded-For (ใส่โดย Caddy ของเรา) */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  const last = xff ? xff.split(",").map((x) => x.trim()).filter(Boolean).pop() : "";
  return (last || headers.get("x-real-ip") || "local").trim();
}
