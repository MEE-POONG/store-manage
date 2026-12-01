import { NextRequest, NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/server/cron-auth";
import { trackCron } from "@/lib/server/cron-runs";
import { runMaintenance } from "@/lib/server/maintenance";

export const dynamic = "force-dynamic";

/** ส่งอีเมลซ้ำ + ล้างข้อมูลหมดอายุ ให้ตัวตั้งเวลาเรียกทุก 10 นาที */
export async function POST(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const summary = await trackCron("maintenance", runMaintenance);
  return NextResponse.json({ ok: true, ...summary });
}
