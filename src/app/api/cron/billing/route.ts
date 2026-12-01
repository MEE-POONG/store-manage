import { NextRequest, NextResponse } from "next/server";
import { runBilling } from "@/lib/server/renewals";
import { cronAuthorized } from "@/lib/server/cron-auth";
import { trackCron } from "@/lib/server/cron-runs";

export const dynamic = "force-dynamic";

/**
 * ต่ออายุ + ตามหนี้ ให้ cron เรียกวันละครั้งขึ้นไป (แนะนำทุกชั่วโมง ทำซ้ำได้ไม่ตัดเงินซ้ำ)
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" .../api/cron/billing
 * ทดสอบบนเครื่อง (ไม่ใช่ production เท่านั้น): ?now=2026-12-30T10:00:00Z จำลองว่าวันนี้คือวันนั้น
 */
export async function POST(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let now = new Date();
  const q = req.nextUrl.searchParams.get("now");
  if (q) {
    if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "now ใช้ได้เฉพาะตอนทดสอบ" }, { status: 400 });
    const d = new Date(q);
    if (Number.isNaN(d.getTime())) return NextResponse.json({ error: "now ไม่ถูกต้อง" }, { status: 400 });
    now = d;
  }
  // ?now= (ทดสอบ) ไม่บันทึกเป็นการรันจริง
  const summary = q ? await runBilling(now) : await trackCron("billing", () => runBilling(now));
  return NextResponse.json({ ok: true, now: now.toISOString(), ...summary });
}
