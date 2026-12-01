export function originFromHeaders(headers: Headers): string {
  const proto = headers.get("x-forwarded-proto") === "https" ? "https" : "http";
  return `${proto}://${headers.get("host")}`;
}

/** กัน CSRF สำหรับ POST ที่ใช้ cookie: Origin (ถ้ามี) ต้องตรงกับ host ที่รับ request */
export function isSameOrigin(headers: Headers): boolean {
  const origin = headers.get("origin");
  if (!origin) return true; // curl / server-to-server ไม่มี Origin; browser ส่งเสมอสำหรับ POST
  try {
    return new URL(origin).host === headers.get("host");
  } catch {
    return false;
  }
}
