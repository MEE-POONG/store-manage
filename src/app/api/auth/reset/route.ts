import { NextRequest, NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/server/auth";
import { classifyHost } from "@/lib/saas/hosts";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { resetPassword, ResetError } from "@/lib/server/password-reset";
import { clearSessionCookie, OWNER_COOKIE } from "@/lib/server/session";

export async function POST(req: NextRequest) {
  if (classifyHost(req.headers.get("host")).kind !== "marketing" || !isSameOrigin(req.headers))
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const rl = rateLimit(`reset:${clientIp(req.headers)}`, 10, 15 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: "ลองหลายครั้งเกินไป รอสักครู่" }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  try {
    await resetPassword(String(body.token || ""), String(body.password || ""));
  } catch (e) {
    if (e instanceof ResetError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, OWNER_COOKIE);
  return res;
}
