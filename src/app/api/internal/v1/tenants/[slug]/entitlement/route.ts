import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifySignature } from "@/lib/server/pos/signature";
import { toPosPlan } from "@/lib/server/provisioning";
import { marketingOrigin } from "@/lib/saas/hosts";

export const dynamic = "force-dynamic";

/**
 * POS ถามว่าร้านนี้ใช้งานได้ไหม / แพลนอะไร / ลิมิตเท่าไร (สัญญา v1)
 * ต้องเซ็นด้วย POS_API_SECRET (ดู lib/server/pos/signature.ts) ฝั่ง POS ควร cache ผลไว้ ~5 นาที
 */
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const path = req.nextUrl.pathname + req.nextUrl.search;
  const v = verifySignature(req.headers, "GET", path, "");
  if (!v.ok) return NextResponse.json({ error: v.reason }, { status: 401 });

  const slug = String(params.slug || "").toLowerCase();
  if (!/^[a-z0-9-]{1,63}$/.test(slug)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    include: { subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!tenant) return NextResponse.json({ error: "not found" }, { status: 404 });
  const sub = tenant.subscriptions[0] ?? null;
  const plan = sub ? await prisma.plan.findUnique({ where: { code: sub.planCode } }) : null;
  const posPlan = toPosPlan(plan, sub?.planCode);

  // PAST_DUE ยังใช้ได้ (ช่วงผ่อนผัน) แต่ POS ควรแสดงแถบเตือนให้ต่ออายุ
  const active = tenant.status === "ACTIVE" || tenant.status === "PAST_DUE";
  return NextResponse.json(
    {
      contract: 1,
      tenantId: tenant.id,
      posTenantRef: tenant.posTenantRef,
      slug: tenant.slug,
      name: tenant.name,
      status: tenant.status.toLowerCase(),
      active,
      planCode: posPlan.code,
      planName: posPlan.name,
      limits: posPlan.limits,
      currentPeriodEnd: sub?.currentPeriodEnd?.toISOString() ?? null,
      manageUrl: `${marketingOrigin(req.headers.get("host"), req.headers.get("x-forwarded-proto"))}/account`,
      checkedAt: new Date().toISOString(),
    },
    { headers: { "cache-control": "no-store" } }
  );
}
