import { NextRequest, NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/server/auth";
import { classifyHost } from "@/lib/saas/hosts";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { requestPasswordReset } from "@/lib/server/password-reset";

/** ขอลิงก์ตั้งรหัสผ่านใหม่: ตอบ ok เสมอ (ไม่บอกว่ามีอีเมลนี้หรือไม่) */
export async function POST(req: NextRequest) {
  if (classifyHost(req.headers.get("host")).kind !== "marketing" || !isSameOrigin(req.headers))
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  const ip = clientIp(req.headers);
  const byIp = rateLimit(`forgot-ip:${ip}`, 10, 60 * 60 * 1000);
  const byEmail = rateLimit(`forgot-email:${email}`, 3, 60 * 60 * 1000);
  if (!byIp.ok) return NextResponse.json({ error: "ขอบ่อยเกินไป ลองใหม่ภายหลัง" }, { status: 429 });
  // เกินโควตาต่ออีเมล: ตอบเหมือนสำเร็จแต่ไม่ส่งซ้ำ (กันส่งอีเมลรัว ๆ ใส่คนอื่น)
  // ไม่รอส่งอีเมลเสร็จ: เวลาตอบกลับจะได้เท่ากันไม่ว่ามีบัญชีหรือไม่ (server รันต่อเนื่อง งานเบื้องหลังทำต่อจนเสร็จ)
  if (byEmail.ok) void requestPasswordReset(email).catch((e) => console.error("[forgot]", e));
  return NextResponse.json({ ok: true });
}
