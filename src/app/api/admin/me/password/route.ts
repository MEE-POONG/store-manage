import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { ActionError } from "@/lib/server/tenant-actions";

const fail = (e: unknown) => {
  if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
};
import { changeOwnPassword } from "@/lib/server/admin-users";
import { ADMIN_COOKIE, clearSessionCookie } from "@/lib/server/session";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi(req, "view", { allowWithout2fa: true });
  if (auth.error) return auth.error;
  const rl = rateLimit(`admin-pw:${clientIp(req.headers)}:${auth.admin.id}`, 5, 15 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: "ลองหลายครั้งเกินไป รอสักครู่" }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  try {
    await changeOwnPassword(auth.admin, body);
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res, ADMIN_COOKIE);
    return res;
  } catch (e) {
    return fail(e);
  }
}
