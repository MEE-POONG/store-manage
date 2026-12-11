import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { getOwnerSession } from "@/lib/server/session";
import { isSameOrigin } from "@/lib/server/auth";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { activeProvider, isMockMode, ProviderError, reusableCustomer } from "@/lib/server/providers";
import { posClient } from "@/lib/server/pos";
import { loadOwnedSub, PlanChangeError, scheduleChange } from "@/lib/server/renewals";
import { sendMail } from "@/lib/server/mail";

/**
 * เจ้าของจัดการแพ็กเกจ { tenantId, action, ... }
 *   schedule      { planCode, cycle: "monthly"|"yearly" } เปลี่ยนแพลน/รอบบิล มีผลรอบถัดไป (กันดาวน์เกรดสาขาเกิน)
 *   cancel        ยกเลิกเมื่อสิ้นรอบ   | undo_cancel  ไม่ยกเลิกแล้ว
 *   change_card   { token } (mock: { outcome }) บันทึกบัตรใหม่เป็นบัตรหลัก + ใช้ตัดอัตโนมัติ
 *   use_promptpay เลิกตัดบัตรอัตโนมัติ จ่ายเองด้วยพร้อมเพย์ทุกรอบ
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req.headers)) return NextResponse.json({ error: "origin ไม่ถูกต้อง" }, { status: 403 });
  const owner = await getOwnerSession();
  if (!owner) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const ctx = await loadOwnedSub(owner.id, String(body.tenantId || ""));
  if (!ctx) return NextResponse.json({ error: "ไม่พบร้าน" }, { status: 404 });
  const rl = rateLimit(`sub:${clientIp(req.headers)}:${ctx.tenant.id}`, 20, 10 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: "ลองหลายครั้งเกินไป รอสักครู่" }, { status: 429 });
  const { sub, tenant } = ctx;
  if (sub.status === "CANCELED" || tenant.status === "CANCELED") return NextResponse.json({ error: "ร้านนี้ยกเลิกแล้ว" }, { status: 409 });

  try {
    switch (body.action) {
      case "schedule": {
        const cycle = body.cycle === "yearly" ? "YEARLY" : "MONTHLY";
        const r = await scheduleChange(ctx, String(body.planCode || ""), cycle, async () => {
          try {
            return (await posClient().getUsage(tenant.id)).activeBranches;
          } catch {
            return null;
          }
        });
        return NextResponse.json({ ok: true, ...r });
      }
      case "cancel":
      case "undo_cancel": {
        const on = body.action === "cancel";
        await prisma.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: on, noticeForPeriodEnd: null, reminderForPeriodEnd: null } });
        if (on)
          await sendMail({
            to: ctx.tenant.owner.email, kind: "canceled", tenantId: tenant.id,
            subject: `รับเรื่องยกเลิกร้าน ${tenant.name} แล้ว`,
            body: `ร้านจะใช้งานได้ถึงสิ้นรอบปัจจุบัน แล้วหยุดต่ออายุ เปลี่ยนใจได้ที่หน้าร้านของฉันก่อนวันหมดอายุ`,
          });
        return NextResponse.json({ ok: true, cancelAtPeriodEnd: on });
      }
      case "change_card": {
        const provider = activeProvider();
        const token = typeof body.token === "string" ? body.token : undefined;
        if (!token && !isMockMode()) return NextResponse.json({ error: "ข้อมูลบัตรไม่ถูกต้อง" }, { status: 400 });
        const cur = ctx.tenant.owner.providerCustomerId;
        const { customerId } = await provider.saveCard({
          cardToken: token,
          customerId: reusableCustomer(provider, cur),
          email: ctx.tenant.owner.email,
          description: `${ctx.tenant.owner.name} (${ctx.tenant.owner.id})`,
          mockOutcome: isMockMode() ? (body.outcome === "fail" ? "fail" : "success") : undefined,
        });
        await prisma.$transaction([
          prisma.owner.update({ where: { id: ctx.tenant.owner.id }, data: { providerCustomerId: customerId } }),
          // บัตรใหม่ = เริ่มนับการลองตัดใหม่ (ค้างอยู่ก็จะลองตัดในรอบ cron ถัดไป)
          prisma.subscription.update({ where: { id: sub.id }, data: { paymentMethod: "CARD", failedAttempts: 0 } }),
        ]);
        return NextResponse.json({ ok: true });
      }
      case "use_promptpay": {
        await prisma.subscription.update({ where: { id: sub.id }, data: { paymentMethod: "PROMPTPAY" } });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "ไม่รู้จักคำสั่ง" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof PlanChangeError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof ProviderError) return NextResponse.json({ error: e.userMessage }, { status: 502 });
    throw e;
  }
}
