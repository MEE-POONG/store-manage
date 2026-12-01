import { NextRequest, NextResponse } from "next/server";
import { getCheckout } from "@/lib/server/checkout";
import { hasCheckoutAccess } from "@/lib/server/checkout-token";
import { signHandoff } from "@/lib/server/handoff";
import { shopOrigin } from "@/lib/saas/hosts";
import { refreshPending } from "@/lib/server/charge";
import { kickProvisioning } from "@/lib/server/provisioning";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!(await hasCheckoutAccess(params.id))) return NextResponse.json({ error: "not found" }, { status: 404 });
  let c = await getCheckout(params.id);
  if (!c) return NextResponse.json({ error: "not found" }, { status: 404 });
  // ยังรอผล: ถาม provider ตรง ๆ ด้วย (เผื่อ webhook มาไม่ถึง เช่น รันบนเครื่องไม่มี tunnel)
  if (c.status === "processing" && c.last) {
    await refreshPending(c.last.id);
    c = (await getCheckout(params.id)) ?? c;
  }

  // จ่ายแล้วรอ POS สร้างร้าน: ปลุกตัวส่งงานเผื่อ process เพิ่งเริ่มใหม่ (งานที่ยังไม่ถึงเวลา retry จะไม่ถูกทำ)
  if (c.status === "provisioning") kickProvisioning();

  let redirectUrl: string | null = null;
  if (c.status === "completed" && c.tenant.status === "ACTIVE") {
    const token = signHandoff({
      ownerId: c.owner.id,
      tenantId: c.tenant.id,
      slug: c.tenant.slug,
      email: c.owner.email,
      name: c.owner.name,
    });
    const origin = shopOrigin(c.tenant.slug, req.headers.get("host"), req.headers.get("x-forwarded-proto"));
    redirectUrl = `${origin}/auth/callback?token=${encodeURIComponent(token)}`;
  }
  return NextResponse.json({
    status: c.status,
    failureMessage: c.status === "failed" ? c.last?.failureMessage ?? "การชำระเงินไม่สำเร็จ" : null,
    chargeId: c.last?.providerChargeId?.startsWith("pending:") ? null : c.last?.providerChargeId ?? null,
    method: c.last?.method === "PROMPTPAY" ? "promptpay" : "card",
    qrImageUrl: c.status === "processing" ? c.last?.qrImageUrl ?? null : null,
    expiresAt: c.status === "processing" ? c.last?.expiresAt?.toISOString() ?? null : null,
    slug: c.tenant.slug,
    redirectUrl,
  });
}
