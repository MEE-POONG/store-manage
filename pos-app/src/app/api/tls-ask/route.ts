import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { slugFromHost } from "@/lib/server/host";

export const dynamic = "force-dynamic";

/**
 * Caddy on-demand TLS ถามก่อนออกใบรับรองให้โดเมน: ?domain=<slug>.<POS_ROOT_DOMAIN>
 * ตอบ 200 เฉพาะร้านที่มีอยู่จริง (กันคนยิงชื่อมั่วให้ออกใบรับรองจนติด rate limit) ดู ops/Caddyfile
 */
export async function GET(req: NextRequest) {
  if (slugFromHost(req.headers.get("host"))) return new NextResponse("not found", { status: 404 });
  const slug = slugFromHost(req.nextUrl.searchParams.get("domain"));
  const ok = slug ? !!(await db.shop.findUnique({ where: { slug }, select: { id: true } })) : false;
  return new NextResponse(ok ? "ok" : "unknown", { status: ok ? 200 : 404 });
}
