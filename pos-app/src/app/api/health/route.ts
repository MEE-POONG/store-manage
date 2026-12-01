import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";

export const dynamic = "force-dynamic";

/** ตรวจว่าแอป POS และฐานข้อมูลพร้อม (ใช้กับ monitor) */
export async function GET() {
  try {
    await db.$runCommandRaw({ ping: 1 });
    return NextResponse.json({ ok: true, app: "sabaipos-pos", db: "ok", time: new Date().toISOString() });
  } catch {
    return NextResponse.json({ ok: false, app: "sabaipos-pos", db: "down" }, { status: 503 });
  }
}
