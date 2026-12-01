import { NextRequest, NextResponse } from "next/server";
import { processMockEvent, verifySignature, type ChargeWebhookPayload } from "@/lib/server/payments";

/** Webhook ของ mock gateway (Omise ใช้ /api/webhooks/omise) — production ปิด ยกเว้นตั้ง ALLOW_MOCK_PAYMENTS=1 */
export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_MOCK_PAYMENTS !== "1")
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 200_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  const valid = verifySignature(raw, req.headers.get("x-mock-signature"));
  let payload: ChargeWebhookPayload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  try {
    const result = await processMockEvent(payload, valid);
    console.log(`[webhook] ${payload.key} ${payload.data?.id} -> ${result}`);
    if (!valid) return NextResponse.json({ error: "invalid signature" }, { status: 401 });
    return NextResponse.json({ received: true, result });
  } catch (e) {
    console.error("[webhook] error", e);
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }
}
