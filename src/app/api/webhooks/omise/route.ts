import { NextRequest, NextResponse } from "next/server";
import { processOmiseEvent, type OmiseEventPayload } from "@/lib/server/payments";

/**
 * Webhook ของ Omise (ตั้ง URL นี้ใน Omise dashboard > Webhooks)
 * เนื้อหา event ใช้เป็นแค่สัญญาณ: ระบบดึง charge จริงจาก Omise API ด้วย secret key ทุกครั้ง
 * ตอบ 500 เมื่อประมวลผลพัง เพื่อให้ Omise ส่งซ้ำ
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 200_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let payload: OmiseEventPayload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  try {
    const result = await processOmiseEvent(payload);
    console.log(`[webhook:omise] ${payload.key} ${payload.data?.id} -> ${result}`);
    if (result.startsWith("rejected")) return NextResponse.json({ error: result }, { status: 400 });
    return NextResponse.json({ received: true, result });
  } catch (e) {
    console.error("[webhook:omise] error", e);
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }
}
