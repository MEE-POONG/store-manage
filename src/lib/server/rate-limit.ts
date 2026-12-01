/**
 * จำกัดจำนวนครั้งแบบง่ายในหน่วยความจำ (พอสำหรับเครื่องเดียว)
 * ขึ้นหลายเครื่องเมื่อไหร่ค่อยย้ายไปเก็บใน DB/Redis
 */
type Bucket = { count: number; resetAt: number };
// เก็บไว้บน globalThis: ตอน dev ที่ Next คอมไพล์หน้าใหม่ โมดูลถูกโหลดซ้ำ ถ้าเก็บในตัวแปรโมดูล ตัวนับจะถูกล้างเอง
const g = globalThis as unknown as { __sabaiRateLimit?: Map<string, Bucket> };
const buckets = (g.__sabaiRateLimit ??= new Map<string, Bucket>());

export function rateLimit(key: string, max: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  if (buckets.size > 10_000) {
    buckets.forEach((v, k) => {
      if (v.resetAt <= now) buckets.delete(k);
    });
  }
  return { ok: b.count <= max, retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
}

export function resetRateLimit(key: string) {
  buckets.delete(key);
}

/**
 * IP ของผู้ใช้ ใช้ค่า "ตัวสุดท้าย" ของ X-Forwarded-For = ค่าที่ reverse proxy ของเรา (Caddy/nginx) ใส่เอง
 * (ค่าตัวแรกผู้ใช้ปลอมส่งมาเองได้) จึงต้องรันแอปหลัง proxy 1 ชั้น และ bind แอปที่ 127.0.0.1 เท่านั้น
 */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  const last = xff ? xff.split(",").map((x) => x.trim()).filter(Boolean).pop() : "";
  return (last || headers.get("x-real-ip") || "local").trim();
}
