import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyPassword } from "@/lib/server/password";
import { ADMIN_COOKIE, ADMIN_SESSION_HOURS, createSession, setSessionCookie } from "@/lib/server/session";
import { clientIp, rateLimit, resetRateLimit } from "@/lib/server/rate-limit";
import { isSameOrigin } from "@/lib/server/auth";
import { classifyHost } from "@/lib/saas/hosts";
import { has2fa, verifyAdminSecondFactor } from "@/lib/server/admin-2fa";
import { needs2faSetup } from "@/lib/server/admin-2fa-policy";

export async function POST(req: NextRequest) {
  if (classifyHost(req.headers.get("host")).kind !== "marketing" || !isSameOrigin(req.headers))
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  const password = String(body.password || "").slice(0, 200);

  const key = `admin-login:${clientIp(req.headers)}:${email}`;
  const rl = rateLimit(key, 5, 15 * 60 * 1000);
  if (!rl.ok)
    return NextResponse.json(
      { error: `ลองผิดหลายครั้งเกินไป รอ ${Math.ceil(rl.retryAfterSec / 60)} นาที` },
      { status: 429 }
    );

  const admin = email ? await prisma.adminUser.findUnique({ where: { email } }) : null;
  if (!admin || !admin.isActive || !verifyPassword(password, admin.passwordHash))
    return NextResponse.json({ error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" }, { status: 401 });

  // ชั้นที่ 2: รหัส 6 หลักจากแอป หรือรหัสสำรอง (นับรวมในโควตาลองผิดเดียวกัน)
  if (has2fa(admin)) {
    const code = String(body.code || "").trim();
    if (!code) return NextResponse.json({ error: "กรอกรหัส 6 หลักจากแอปยืนยันตัวตน", need2fa: true }, { status: 401 });
    // จำกัดต่อบัญชีด้วย (ไม่ขึ้นกับ IP) กันคนที่รู้รหัสผ่านแล้วเดารหัส 6 หลักจากหลาย IP
    const acct = rateLimit(`admin-2fa-code:${admin.id}`, 10, 15 * 60 * 1000);
    if (!acct.ok)
      return NextResponse.json({ error: `กรอกรหัสยืนยันผิดหลายครั้งเกินไป รอ ${Math.ceil(acct.retryAfterSec / 60)} นาที`, need2fa: true }, { status: 429 });
    const used = await verifyAdminSecondFactor(admin, code);
    if (!used) return NextResponse.json({ error: "รหัสยืนยันไม่ถูกต้องหรือถูกใช้ไปแล้ว", need2fa: true }, { status: 401 });
  }

  resetRateLimit(key);
  resetRateLimit(`admin-2fa-code:${admin.id}`);
  const { token, expiresAt } = await createSession({ adminId: admin.id }, ADMIN_SESSION_HOURS * 3600 * 1000);
  const res = NextResponse.json({ ok: true, role: admin.role, setup2fa: needs2faSetup(admin) });
  setSessionCookie(res, ADMIN_COOKIE, token, expiresAt, "strict");
  return res;
}
