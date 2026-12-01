import { NextRequest, NextResponse } from "next/server";
import { hasCheckoutAccess } from "@/lib/server/checkout-token";
import { ChargeError, startCharge } from "@/lib/server/charge";
import { isSameOrigin, originFromHeaders } from "@/lib/server/auth";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { isMockMode } from "@/lib/server/providers";

/**
 * เริ่มจ่ายเงิน: { method: "card", token: "tokn_..." } หรือ { method: "promptpay" }
 * โหมด mock รับ { outcome: "success" | "fail" } เพื่อจำลองผลบัตร
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!isSameOrigin(req.headers)) return NextResponse.json({ error: "origin ไม่ถูกต้อง" }, { status: 403 });
  if (!(await hasCheckoutAccess(params.id))) return NextResponse.json({ error: "ไม่พบคำสั่งซื้อ" }, { status: 404 });
  const rl = rateLimit(`charge:${clientIp(req.headers)}:${params.id}`, 10, 10 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: "ลองหลายครั้งเกินไป รอสักครู่" }, { status: 429 });

  const body = await req.json().catch(() => ({}));
  const method = body.method === "promptpay" ? "promptpay" : "card";
  try {
    const view = await startCharge(params.id, {
      method,
      cardToken: typeof body.token === "string" ? body.token : undefined,
      mockOutcome: isMockMode() ? (body.outcome === "fail" ? "fail" : "success") : undefined,
      returnUri: `${originFromHeaders(req.headers)}/checkout/${params.id}?return=1`,
    });
    return NextResponse.json({ ok: true, ...view });
  } catch (e) {
    if (e instanceof ChargeError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
