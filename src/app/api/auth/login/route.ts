import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyPassword } from "@/lib/server/password";
import { createSession, OWNER_COOKIE, setSessionCookie } from "@/lib/server/session";
import { clientIp, rateLimit, resetRateLimit } from "@/lib/server/rate-limit";
import { isSameOrigin } from "@/lib/server/auth";
import { classifyHost } from "@/lib/saas/hosts";

/** เจ้าของร้าน login ที่เว็บเช่าแพลน (ดูร้านทั้งหมดของตัวเองที่ /account) */
export async function POST(req: NextRequest) {
  if (classifyHost(req.headers.get("host")).kind !== "marketing" || !isSameOrigin(req.headers))
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  const password = String(body.password || "").slice(0, 200);

  const key = `owner-login:${clientIp(req.headers)}:${email}`;
  const rl = rateLimit(key, 10, 15 * 60 * 1000);
  if (!rl.ok)
    return NextResponse.json(
      { error: `ลองผิดหลายครั้งเกินไป รอ ${Math.ceil(rl.retryAfterSec / 60)} นาที` },
      { status: 429 }
    );

  const owner = email ? await prisma.owner.findUnique({ where: { email } }) : null;
  if (!owner || !verifyPassword(password, owner.passwordHash))
    return NextResponse.json({ error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" }, { status: 401 });

  resetRateLimit(key);
  const { token, expiresAt } = await createSession({ ownerId: owner.id });
  const res = NextResponse.json({ ok: true });
  setSessionCookie(res, OWNER_COOKIE, token, expiresAt);
  return res;
}
