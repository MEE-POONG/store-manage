import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { mailDriver, sendMail, verifySmtp } from "@/lib/server/mail";
import { rateLimit } from "@/lib/server/rate-limit";

/**
 * หน้า สถานะระบบ: action = verify (ต่อ SMTP ดูเฉย ๆ) | send (ส่งอีเมลทดสอบถึงอีเมลของ admin ที่กดเอง)
 * ส่งได้เฉพาะถึงตัวเอง กันใช้เป็นช่องส่งอีเมลหาคนอื่น
 */
export async function POST(req: NextRequest) {
  const auth = await requireAdminApi(req, "system.manage");
  if (auth.error) return auth.error;
  const rl = rateLimit(`admin-test-mail:${auth.admin.id}`, 5, 10 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: `ลองบ่อยเกินไป รออีก ${rl.retryAfterSec} วินาที` }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  const driver = mailDriver();

  if (body.action === "verify") {
    const r = await verifySmtp();
    return NextResponse.json({ ok: r.ok, driver, error: r.ok ? undefined : r.error, message: r.ok ? "เชื่อมต่อ SMTP และยืนยันตัวตนผ่าน" : undefined });
  }
  if (body.action === "send") {
    const now = new Date().toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "medium" });
    const r = await sendMail({
      to: auth.admin.email,
      kind: "test",
      subject: "ทดสอบส่งอีเมลจาก SabaiPOS",
      body: `อีเมลทดสอบจากหน้า หลังบ้าน > สถานะระบบ\nส่งโดย ${auth.admin.name} เมื่อ ${now}\n\nถ้าได้รับอีเมลนี้ แปลว่าระบบส่งอีเมลใช้งานได้ (ลองดูโฟลเดอร์สแปมด้วย ถ้าอยู่ในสแปมให้ตรวจ SPF/DKIM ของโดเมนผู้ส่ง)`,
    });
    const message =
      driver === "log"
        ? `โหมด log: บันทึกไว้ใน EmailLog แต่ไม่ได้ส่งจริง (ตั้ง MAIL_DRIVER=smtp เพื่อส่งจริง)`
        : r.ok
          ? `ส่งแล้วถึง ${auth.admin.email}`
          : undefined;
    return NextResponse.json({ ok: r.ok, driver, error: r.ok ? undefined : r.error, message });
  }
  return NextResponse.json({ error: "ไม่รู้จักคำสั่งนี้" }, { status: 400 });
}
