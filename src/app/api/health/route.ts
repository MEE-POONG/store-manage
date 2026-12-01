import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";

export const dynamic = "force-dynamic";

/** สำหรับ uptime monitor / load balancer: 200 = แอป + ฐานข้อมูลใช้ได้, 503 = ฐานข้อมูลมีปัญหา (ไม่เปิดเผยรายละเอียด) */
export async function GET() {
  const started = Date.now();
  try {
    await Promise.race([
      prisma.$runCommandRaw({ ping: 1 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 3000)),
    ]);
    return NextResponse.json({ ok: true, db: "ok", ms: Date.now() - started }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, db: "down" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
