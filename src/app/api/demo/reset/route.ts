import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { audit, requireAdminApi } from "@/lib/server/admin";

/** ล้างข้อมูลทดสอบ (ร้าน บัญชีเจ้าของ บิล webhook) เก็บแพลน admin และ audit log ไว้ — dev เท่านั้น, Super admin */
export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === "production" || (process.env.PAYMENT_PROVIDER || "mock") !== "mock")
    return NextResponse.json({ error: "disabled" }, { status: 403 });
  const auth = await requireAdminApi(req, "demo.reset");
  if (auth.error) return auth.error;
  await prisma.$transaction([
    prisma.invoice.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.subscription.deleteMany(),
    prisma.provisioningJob.deleteMany(),
    prisma.session.deleteMany({ where: { ownerId: { not: null } } }),
    prisma.tenant.deleteMany(),
    prisma.owner.deleteMany(),
    prisma.webhookEvent.deleteMany(),
    prisma.emailLog.deleteMany(),
    prisma.usedToken.deleteMany(),
  ]);
  await audit(prisma, {
    adminId: auth.admin.id,
    action: "demo.reset",
    targetType: "system",
    targetId: "demo",
    reason: "ล้างข้อมูลเดโม",
  });
  return NextResponse.json({ ok: true });
}
