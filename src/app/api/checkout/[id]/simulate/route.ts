import { NextRequest, NextResponse } from "next/server";
import { hasCheckoutAccess } from "@/lib/server/checkout-token";
import { ChargeError, simulateLatest } from "@/lib/server/charge";
import { isSameOrigin, originFromHeaders } from "@/lib/server/auth";

/** โหมดทดสอบเท่านั้น (mock หรือ Omise skey_test_): ทำให้ QR ที่รออยู่ "จ่ายแล้ว" หรือ "ล้มเหลว" */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!isSameOrigin(req.headers)) return NextResponse.json({ error: "origin ไม่ถูกต้อง" }, { status: 403 });
  if (!(await hasCheckoutAccess(params.id))) return NextResponse.json({ error: "ไม่พบคำสั่งซื้อ" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  try {
    await simulateLatest(params.id, body.outcome === "fail" ? "fail" : "success", originFromHeaders(req.headers));
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ChargeError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
