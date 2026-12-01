import { NextRequest, NextResponse } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin";
import { prisma } from "@/lib/server/prisma";
import { replayWebhookEvent } from "@/lib/server/payments";

/** เล่น webhook ซ้ำ (Support ขึ้นไป) บันทึก audit ทุกครั้ง */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireAdminApi(req, "webhook.replay");
  if (auth.error) return auth.error;
  if (!/^[a-f0-9]{24}$/.test(params.id)) return NextResponse.json({ error: "ไม่พบ event" }, { status: 404 });
  const before = await prisma.webhookEvent.findUnique({ where: { id: params.id } });
  if (!before) return NextResponse.json({ error: "ไม่พบ event" }, { status: 404 });
  const r = await replayWebhookEvent(before.id);
  await audit(prisma, {
    adminId: auth.admin.id,
    action: "webhook.replay",
    targetType: "webhook",
    targetId: before.id,
    reason: `เล่นซ้ำ ${before.provider} ${before.type}`,
    before: { status: before.status, error: before.error, attempts: before.attempts },
    after: r,
  });
  return NextResponse.json({ ok: !r.result.startsWith("rejected") && r.status !== "failed", ...r });
}
