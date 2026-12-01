import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { getOwnerSession } from "@/lib/server/session";
import { signHandoff } from "@/lib/server/handoff";
import { isSameOrigin } from "@/lib/server/auth";
import { setCheckoutCookie } from "@/lib/server/checkout-token";
import { shopOrigin } from "@/lib/saas/hosts";

/**
 * เจ้าของเลือกร้านจาก /account แล้วกดเข้า:
 * - ร้านที่ใช้งานได้ -> ออก handoff token ใช้ครั้งเดียว 60 วิ แล้วให้ browser ไป <slug>/auth/callback
 * - ร้านที่ยังไม่จ่าย -> ให้สิทธิ์หน้า checkout แล้วส่งไปจ่ายต่อ
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req.headers)) return NextResponse.json({ error: "origin ไม่ถูกต้อง" }, { status: 403 });
  const owner = await getOwnerSession();
  if (!owner) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const tenantId = String(body.tenantId || "");
  if (!/^[a-f0-9]{24}$/.test(tenantId)) return NextResponse.json({ error: "ไม่พบร้าน" }, { status: 404 });

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!tenant || tenant.ownerId !== owner.id) return NextResponse.json({ error: "ไม่พบร้าน" }, { status: 404 });

  if (tenant.status === "PENDING_PAYMENT") {
    const sub = tenant.subscriptions[0];
    if (!sub) return NextResponse.json({ error: "ไม่พบคำสั่งซื้อ" }, { status: 404 });
    const res = NextResponse.json({ redirectUrl: `/checkout/${sub.id}` });
    setCheckoutCookie(res, sub.id);
    return res;
  }
  if (tenant.status === "PROVISIONING")
    return NextResponse.json({ error: "กำลังเตรียมร้าน กรุณาลองใหม่ในอีกสักครู่" }, { status: 409 });
  if (tenant.status !== "ACTIVE" && tenant.status !== "PAST_DUE")
    return NextResponse.json({ error: "ร้านนี้ยังเข้าใช้งานไม่ได้ ติดต่อทีมงาน" }, { status: 409 });

  const token = signHandoff({
    ownerId: owner.id,
    tenantId: tenant.id,
    slug: tenant.slug,
    email: owner.email,
    name: owner.name,
  });
  const origin = shopOrigin(tenant.slug, req.headers.get("host"), req.headers.get("x-forwarded-proto"));
  return NextResponse.json({ redirectUrl: `${origin}/auth/callback?token=${encodeURIComponent(token)}` });
}
