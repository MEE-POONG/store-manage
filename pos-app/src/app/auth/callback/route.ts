import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { slugFromHost } from "@/lib/server/host";
import { consumeHandoff } from "@/lib/server/handoff";
import { accessOf, getEntitlement } from "@/lib/server/entitlement";
import { COOKIE, cookieOptions, createSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/**
 * เจ้าของร้านมาจากเว็บเช่าแพลน: /auth/callback?token=<JWT>
 * ตรวจ token ตามสัญญา (ลายเซ็น aud exp slug jti) แล้วสร้าง session ของ POS เอง
 * และ redirect ไป / (ไม่ส่ง token ต่อใน URL)
 */
export async function GET(req: NextRequest) {
  const host = req.headers.get("host") || "";
  const proto = req.headers.get("x-forwarded-proto") === "https" || process.env.NODE_ENV === "production" ? "https" : "http";
  const go = (p: string) => NextResponse.redirect(new URL(p, `${proto}://${host}`), 303);

  const slug = slugFromHost(host);
  const shop = slug ? await db.shop.findUnique({ where: { slug } }) : null;
  if (!shop) return go("/");

  const claims = await consumeHandoff(req.nextUrl.searchParams.get("token") || "", shop.slug);
  if (typeof claims === "string" || claims.tenantId !== shop.tenantId) {
    console.warn(`[handoff] ${shop.slug}: ${typeof claims === "string" ? claims : "tenant mismatch"}`);
    return go("/login?error=handoff");
  }
  const { ent } = await getEntitlement(shop, true);
  const fresh = await db.shop.findUniqueOrThrow({ where: { id: shop.id } });
  if (!accessOf(fresh, ent).ok) return go("/");

  // บัญชีเจ้าของร้าน (คนแรกที่สร้างตอนเปิดร้าน)
  const owner =
    (await db.employee.findFirst({ where: { shopId: shop.id, externalRef: claims.sub, deletedAt: null } })) ??
    (await db.employee.findFirst({ where: { shopId: shop.id, isAccountOwner: true, deletedAt: null } }));
  if (!owner) return go("/login?error=owner");
  await db.employee.update({
    where: { id: owner.id },
    data: { externalRef: claims.sub, email: String(claims.email || owner.email || "").toLowerCase(), isActive: true, role: "OWNER" },
  });
  const branch = await db.branch.findFirst({ where: { shopId: shop.id, isActive: true }, orderBy: { no: "asc" } });
  if (!branch) return go("/login?error=branch");
  const s = await createSession({
    shopId: shop.id,
    employeeId: owner.id,
    branchId: branch.id,
    method: "handoff",
    userAgent: req.headers.get("user-agent") || "",
  });
  const res = go("/");
  res.cookies.set(COOKIE, s.token, cookieOptions(s.maxAgeSec));
  return res;
}
