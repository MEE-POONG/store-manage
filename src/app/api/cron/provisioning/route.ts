import { NextRequest, NextResponse } from "next/server";
import { runDueJobs } from "@/lib/server/provisioning";
import { cronAuthorized } from "@/lib/server/cron-auth";
import { trackCron } from "@/lib/server/cron-runs";

export const dynamic = "force-dynamic";

/**
 * ตัวสำรองของการส่งงานให้ POS (ปกติปลุกเองทันทีหลังจ่ายเงิน/admin กดคำสั่ง)
 * ให้ cron ของ server เรียกทุก 1 นาที:  curl -X POST -H "Authorization: Bearer $CRON_SECRET" .../api/cron/provisioning
 */
export async function POST(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const summary = await trackCron("provisioning", () => runDueJobs());
  return NextResponse.json({ ok: true, ...summary });
}
