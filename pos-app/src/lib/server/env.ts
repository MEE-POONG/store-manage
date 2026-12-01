// ค่าตั้งของแอป POS (อ่านตอนรัน) ดู pos-app/.env.example
function secret(name: string, devFallback: string): string {
  const v = process.env[name];
  if (v && v.length >= 16) return v;
  if (process.env.NODE_ENV === "production") throw new Error(`${name} ต้องตั้งค่าใน env และยาวอย่างน้อย 16 ตัวอักษร`);
  return devFallback;
}

/** HMAC ของ API ระหว่างเว็บเช่าแพลน <-> POS (ต้องตรงกับฝั่งเช่าแพลน) */
export const POS_API_SECRET = () => secret("POS_API_SECRET", "dev-only-pos-api-secret-change-me");
/** ลายเซ็น handoff token (ต้องตรงกับฝั่งเช่าแพลน) */
export const POS_SIGNING_SECRET = () => secret("POS_SIGNING_SECRET", "dev-only-pos-signing-secret-change-me");

/** โดเมนของหน้าร้าน: <slug>.<POS_ROOT_DOMAIN> เช่น localhost (เครื่อง) / tech.com (จริง) */
export const rootDomain = () => (process.env.POS_ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost").toLowerCase();

/** ที่อยู่ภายในของเว็บเช่าแพลน (ถามสิทธิ์ร้าน) */
export const planRentalUrl = () => (process.env.PLAN_RENTAL_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
/** ที่อยู่สาธารณะของเว็บเช่าแพลน (ลิงก์ให้ผู้ใช้กด) */
export const planRentalPublicUrl = () =>
  (process.env.PLAN_RENTAL_PUBLIC_URL || `http://store-management.${rootDomain()}${rootDomain() === "localhost" ? ":3000" : ""}`).replace(/\/$/, "");

/** อายุ cache ของสิทธิ์ร้าน (วินาที) ค่าเริ่มต้น 5 นาทีตามสัญญา */
export const entitlementTtlMs = () => Math.max(10, Number(process.env.POS_ENTITLEMENT_TTL || 300)) * 1000;

export const isProd = () => process.env.NODE_ENV === "production";
