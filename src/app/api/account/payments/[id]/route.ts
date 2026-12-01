import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { getOwnerSession } from "@/lib/server/session";
import { refreshPending } from "@/lib/server/charge";

export const dynamic = "force-dynamic";

/** สถานะการจ่ายบิล (หน้าจ่ายบิล poll) */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const owner = await getOwnerSession();
  if (!owner) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (!/^[a-f0-9]{24}$/.test(params.id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const find = () =>
    prisma.payment.findUnique({ where: { id: params.id }, include: { subscription: { include: { tenant: true } } } });
  let p = await find();
  if (!p || p.subscription.tenant.ownerId !== owner.id) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (p.status === "PENDING") {
    await refreshPending(p.id);
    p = (await find()) ?? p;
  }
  const map = { PENDING: "pending", SUCCESSFUL: "successful", FAILED: "failed", EXPIRED: "expired", REFUNDED: "successful" } as const;
  return NextResponse.json({
    status: map[p.status],
    method: p.method === "PROMPTPAY" ? "promptpay" : "card",
    qrImageUrl: p.status === "PENDING" ? p.qrImageUrl : null,
    expiresAt: p.status === "PENDING" ? p.expiresAt?.toISOString() ?? null : null,
    failureMessage: p.status === "FAILED" || p.status === "EXPIRED" ? p.failureMessage ?? "การชำระเงินไม่สำเร็จ" : null,
  });
}
