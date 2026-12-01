import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/server/prisma";
import { hashPassword, verifyPassword } from "@/lib/server/password";
import { isSlugTaken } from "@/lib/server/tenants";
import { toDbCycle } from "@/lib/server/billing";
import { setCheckoutCookie } from "@/lib/server/checkout-token";
import { coerceSignup, toShopProfile, validateSignup } from "@/lib/saas/signup-schema";
import { TERMS_VERSION } from "@/lib/saas/legal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

/** สมัคร: สร้าง/ใช้บัญชีเจ้าของ + จอง slug (ร้านสถานะรอจ่าย) + subscription รอชำระ */
export async function POST(req: NextRequest) {
  // กันสคริปต์สมัครรัว ๆ จองชื่อร้าน (ร้านรอจ่ายเงิน) และเดารหัสผ่านของอีเมลที่มีบัญชีแล้ว
  const rl = rateLimit(`signup:${clientIp(req.headers)}`, 20, 60 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ errors: { form: "สมัครหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่" } }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  const input = coerceSignup(body);
  const errors = validateSignup(input);
  if (Object.keys(errors).length) return NextResponse.json({ errors }, { status: 400 });

  if (await isSlugTaken(input.slug))
    return NextResponse.json({ errors: { slug: "ชื่อนี้มีร้านใช้แล้ว ลองชื่ออื่น" } }, { status: 409 });

  // อีเมลเดิม: ต้องใส่รหัสผ่านถูก (เจ้าของคนเดิมเปิดร้านเพิ่ม หรือสมัครใหม่หลังจ่ายไม่ผ่าน)
  const existing = await prisma.owner.findUnique({ where: { email: input.email } });
  if (existing && !verifyPassword(input.password, existing.passwordHash)) {
    return NextResponse.json(
      { errors: { email: "อีเมลนี้มีบัญชีแล้ว ใส่รหัสผ่านเดิมให้ถูก หรือใช้อีเมลอื่น" } },
      { status: 409 }
    );
  }

  try {
    const sub = await prisma.$transaction(async (tx) => {
      const accepted = { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION };
      const owner = existing
        ? await tx.owner.update({ where: { id: existing.id }, data: accepted })
        : await tx.owner.create({
            data: {
              email: input.email,
              name: input.ownerName,
              phone: input.ownerPhone,
              passwordHash: hashPassword(input.password),
              ...accepted,
            },
          });
      const plan = await tx.plan.findUnique({ where: { code: input.plan } });
      if (!plan || !plan.isActive) throw new Error("PLAN_NOT_FOUND");
      const tenant = await tx.tenant.create({
        data: { slug: input.slug, name: input.shopName, ownerId: owner.id, profile: toShopProfile(input) },
      });
      return tx.subscription.create({
        data: {
          tenantId: tenant.id,
          planCode: input.plan,
          billingCycle: toDbCycle(input.billingCycle),
          paymentMethod: "CARD",
          // ล็อกราคา ณ วันสมัคร
          price: input.billingCycle === "yearly" ? plan.yearlyPrice : plan.monthlyPrice,
        },
      });
    });
    const res = NextResponse.json({ checkoutId: sub.id });
    setCheckoutCookie(res, sub.id);
    return res;
  } catch (e) {
    if (e instanceof Error && e.message === "PLAN_NOT_FOUND")
      return NextResponse.json({ errors: { plan: "ไม่พบแพ็กเกจนี้" } }, { status: 400 });
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return NextResponse.json({ errors: { slug: "ชื่อนี้มีร้านใช้แล้ว ลองชื่ออื่น" } }, { status: 409 });
    }
    throw e;
  }
}
