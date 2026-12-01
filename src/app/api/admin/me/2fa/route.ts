import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { ActionError } from "@/lib/server/tenant-actions";
import { confirm2fa, disable2fa, regenerateRecovery, start2fa } from "@/lib/server/admin-2fa";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

/** ตั้งค่า 2FA ของตัวเอง: action = start | confirm | regenerate | disable */
export async function POST(req: NextRequest) {
  const auth = await requireAdminApi(req, "view", { allowWithout2fa: true });
  if (auth.error) return auth.error;
  const rl = rateLimit(`admin-2fa:${clientIp(req.headers)}:${auth.admin.id}`, 10, 15 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: "ลองหลายครั้งเกินไป รอสักครู่" }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  const noStore = { headers: { "cache-control": "no-store" } };
  try {
    switch (body.action) {
      case "start":
        return NextResponse.json({ ok: true, ...(await start2fa(auth.admin)) }, noStore);
      case "confirm":
        return NextResponse.json({ ok: true, ...(await confirm2fa(auth.admin, String(body.code ?? ""))) }, noStore);
      case "regenerate":
        return NextResponse.json({ ok: true, ...(await regenerateRecovery(auth.admin, String(body.code ?? ""))) }, noStore);
      case "disable":
        await disable2fa(auth.admin, body);
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: "ไม่รู้จักคำสั่งนี้" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
