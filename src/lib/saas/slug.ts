export const RESERVED_SLUGS = new Set([
  "www", "app", "api", "admin", "store-management", "mail", "static",
  "assets", "billing", "support", "help", "login", "signup", "dashboard", "pos",
]);

export function normalizeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);
}

/**
 * ค่าในช่องขณะพิมพ์: แปลงแค่ตัวพิมพ์ใหญ่และช่องว่าง ไม่ตัดขีด/ตัวอักษรที่ใช้ไม่ได้ทิ้ง
 * (normalizeSlug ตัดขีดท้ายทุกครั้งที่กดแป้น จึงพิมพ์ "mt-shop1" ไม่ได้) ให้ validateSlugFormat บอกว่าผิดตรงไหนแทน
 */
export function slugInput(input: string): string {
  return input.toLowerCase().replace(/\s+/g, "-").slice(0, 40);
}

/** คืนข้อความผิดพลาด หรือ null ถ้ารูปแบบถูกต้อง */
export function validateSlugFormat(slug: string): string | null {
  if (slug.length < 3) return "ต้องมีอย่างน้อย 3 ตัวอักษร";
  if (slug.length > 30) return "ยาวได้ไม่เกิน 30 ตัวอักษร";
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(slug))
    return "ใช้ได้เฉพาะ a-z, 0-9 และขีด (-) และห้ามขึ้นต้น/ลงท้ายด้วยขีด";
  if (RESERVED_SLUGS.has(slug)) return "ชื่อนี้สงวนไว้สำหรับระบบ";
  return null;
}
