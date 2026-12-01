import { NextRequest, NextResponse } from "next/server";
import { consumeHandoff } from "@/lib/server/handoff";
import { createSessionResponse, originFromHeaders } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";

export const dynamic = "force-dynamic";

/**
 * รับ handoff token จากเว็บเช่าแพลน (ใช้ได้ครั้งเดียว อายุ 60 วิ)
 * เฟส 4: route นี้ย้ายไปอยู่ในแอป POS / mock POS ตามสัญญา
 */
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  const token = req.nextUrl.searchParams.get("token") || "";
  const origin = originFromHeaders(req.headers);
  const claims = await consumeHandoff(token, params.slug);
  const tenant = claims ? await prisma.tenant.findUnique({ where: { slug: params.slug } }) : null;
  if (!claims || !tenant || tenant.id !== claims.tenantId || tenant.ownerId !== claims.sub)
    return NextResponse.redirect(`${origin}/login?expired=1`);
  if (tenant.status !== "ACTIVE" && tenant.status !== "PAST_DUE")
    return NextResponse.redirect(`${origin}/`);
  return createSessionResponse(`${origin}/?welcome=1`, claims.sub);
}
