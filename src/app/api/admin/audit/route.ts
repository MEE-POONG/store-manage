import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { requireAdminApi } from "@/lib/server/admin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAdminApi(req, "view");
  if (auth.error) return auth.error;
  const sp = req.nextUrl.searchParams;
  const targetId = sp.get("targetId") || undefined;
  const take = Math.min(Number(sp.get("take")) || 50, 200);
  const logs = await prisma.auditLog.findMany({
    where: targetId ? { targetId } : undefined,
    orderBy: { createdAt: "desc" },
    take,
    include: { admin: { select: { email: true, name: true, role: true } } },
  });
  return NextResponse.json({ logs });
}
