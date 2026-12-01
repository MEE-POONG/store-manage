// ค่าลับจาก env พร้อมค่าสำรองสำหรับ dev เท่านั้น (production ต้องตั้งเอง ไม่งั้นแอปจะไม่ยอมเริ่ม)
function secret(name: string, devFallback: string): string {
  const v = process.env[name];
  if (v && v.length >= 16) return v;
  if (process.env.NODE_ENV === "production") {
    throw new Error(`${name} ต้องตั้งค่าใน env และยาวอย่างน้อย 16 ตัวอักษร`);
  }
  return devFallback;
}

export const SESSION_SECRET = () => secret("SESSION_SECRET", "dev-only-session-secret-change-me");
export const POS_SIGNING_SECRET = () => secret("POS_SIGNING_SECRET", "dev-only-pos-signing-secret-change-me");
// POS_API_SECRET: เซ็นคำขอระหว่างเว็บเรากับ POS ทั้งสองทาง (HMAC) ต้องตรงกับฝั่ง POS
export const POS_API_SECRET = () => secret("POS_API_SECRET", "dev-only-pos-api-secret-change-me");
