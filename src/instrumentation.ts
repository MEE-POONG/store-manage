/**
 * Next.js เรียกครั้งเดียวตอน server เริ่ม: บน production พิมพ์ผลตรวจค่าตั้งลง log (ไม่แสดงค่าลับ)
 * ไม่หยุด server เมื่อมีข้อผิด เพื่อให้เปิดหน้าเว็บ/หลังบ้านมาดูได้ รายละเอียดเต็มที่ npm run check:prod หรือ หลังบ้าน > สถานะระบบ
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { envChecks, summarize } = await import("./lib/server/readiness");
  const checks = envChecks();
  const { errors, warnings } = summarize(checks);
  if (!errors && !warnings) {
    console.log("[readiness] ค่าตั้ง production ครบทุกข้อ");
    return;
  }
  console.warn(`[readiness] ค่าตั้ง production: ต้องแก้ ${errors} ข้อ, ควรตรวจ ${warnings} ข้อ (ดู npm run check:prod หรือ หลังบ้าน > สถานะระบบ)`);
  for (const c of checks) {
    if (c.level !== "ok") console.warn(`  ${c.level === "error" ? "✗" : "!"} [${c.group}] ${c.label}${c.detail ? `: ${c.detail}` : ""}`);
  }
}
