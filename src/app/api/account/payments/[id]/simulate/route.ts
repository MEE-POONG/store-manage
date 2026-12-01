import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { getOwnerSession } from "@/lib/server/session";
import { isSameOrigin, originFromHeaders } from "@/lib/server/auth";
import { providerFor } from "@/lib/server/providers";
import { refreshPending } from "@/lib/server/charge";

/** โหมดทดสอบเท่านั้น: จำลองลูกค้าสแกน QR จ่ายบิลแล้ว / ไม่สำเร็จ */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!isSameOrigin(req.headers)) return NextResponse.json({ error: "origin ไม่ถูกต้อง" }, { status: 403 });
  const owner = await getOwnerSession();
  if (!owner) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (!/^[a-f0-9]{24}$/.test(params.id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const p = await prisma.payment.findUnique({ where: { id: params.id }, include: { subscription: { include: { tenant: true } } } });
  if (!p || p.subscription.tenant.ownerId !== owner.id) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (p.status !== "PENDING" || !p.providerChargeId || p.providerChargeId.startsWith("pending:"))
    return NextResponse.json({ error: "ไม่มีรายการที่รอชำระ" }, { status: 409 });
  const provider = providerFor(p.provider);
  if (!provider.isTestMode || !provider.simulate) return NextResponse.json({ error: "ใช้ได้เฉพาะโหมดทดสอบ" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  try {
    await provider.simulate(p.providerChargeId, body.outcome === "fail" ? "fail" : "success", { baseUrl: originFromHeaders(req.headers) });
  } catch (e) {
    console.error("[account] simulate failed", e);
    return NextResponse.json({ error: "จำลองไม่สำเร็จ ลองกด Mark as paid ใน Omise dashboard (test mode) แทน" }, { status: 502 });
  }
  if (provider.name !== "MOCK") await refreshPending(p.id, true);
  return NextResponse.json({ ok: true });
}
