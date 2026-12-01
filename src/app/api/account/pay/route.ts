import { NextRequest, NextResponse } from "next/server";
import { getOwnerSession } from "@/lib/server/session";
import { isSameOrigin, originFromHeaders } from "@/lib/server/auth";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { isMockMode } from "@/lib/server/providers";
import { ChargeError } from "@/lib/server/charge";
import { loadOwnedSub, ownerPay } from "@/lib/server/renewals";

/**
 * เจ้าของจ่ายบิล: { tenantId, purpose: "renewal" | "upgrade", planCode?, method: "card"|"promptpay", token?, useSavedCard?, outcome? }
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req.headers)) return NextResponse.json({ error: "origin ไม่ถูกต้อง" }, { status: 403 });
  const owner = await getOwnerSession();
  if (!owner) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const ctx = await loadOwnedSub(owner.id, String(body.tenantId || ""));
  if (!ctx) return NextResponse.json({ error: "ไม่พบร้าน" }, { status: 404 });
  const rl = rateLimit(`pay:${clientIp(req.headers)}:${ctx.tenant.id}`, 10, 10 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: "ลองหลายครั้งเกินไป รอสักครู่" }, { status: 429 });

  const purpose =
    body.purpose === "upgrade" ? { kind: "upgrade" as const, planCode: String(body.planCode || "") } : { kind: "renewal" as const };
  const returnPath = `/account/pay/${ctx.tenant.id}${purpose.kind === "upgrade" ? `?upgrade=${encodeURIComponent(purpose.planCode)}&` : "?"}return=1`;
  try {
    const v = await ownerPay(ctx, purpose, {
      method: body.method === "promptpay" ? "promptpay" : "card",
      cardToken: typeof body.token === "string" ? body.token : undefined,
      useSavedCard: body.useSavedCard === true,
      mockOutcome: isMockMode() && !body.useSavedCard ? (body.outcome === "fail" ? "fail" : "success") : undefined,
      returnUri: `${originFromHeaders(req.headers)}${returnPath}`,
      expectedAmount: Number.isInteger(body.expectedAmount) ? body.expectedAmount : undefined,
    });
    return NextResponse.json({ ok: true, ...v });
  } catch (e) {
    if (e instanceof ChargeError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
