import { NextRequest, NextResponse } from "next/server";
import { classifyHost } from "@/lib/saas/hosts";

/**
 * แยกเว็บตาม hostname:
 *   store-management.localhost:3000/*  ->  /site/*  (เว็บเช่าแพ็กเกจ = แอปนี้)
 *   <slug>.localhost:3000/*            ->  redirect ไปแอป POS ของร้าน ตาม POS_APP_URL_TEMPLATE
 *                                          (แอป POS เป็นของทีม POS แยกจากแอปนี้; บนเครื่องใช้ tools/mock-pos :3001)
 * หมายเหตุ: middleware อ่าน POS_APP_URL_TEMPLATE ตอน build (next build) ถ้าเปลี่ยนค่าต้อง build ใหม่
 */
export function middleware(req: NextRequest) {
  // ใช้ req.url (ไม่ใช่ req.nextUrl) เป็นฐานของ URL ที่ rewrite/redirect: origin ต้องตรงกับที่ Next ใช้ภายใน
  // ไม่งั้น Next ถือว่าเป็น rewrite ไปเว็บอื่น (ดู skipMiddlewareUrlNormalize ใน next.config.mjs)
  const url = new URL(req.url);
  const host = req.headers.get("host");
  const info = classifyHost(host);
  const path = url.pathname === "/" ? "" : url.pathname;

  // กันไม่ให้เข้าถึง path ภายในตรง ๆ
  if (url.pathname.startsWith("/site") || url.pathname.startsWith("/shop")) {
    return new NextResponse("Not found", { status: 404 });
  }

  if (info.kind === "shop") {
    const tpl = process.env.POS_APP_URL_TEMPLATE;
    if (!tpl) return new NextResponse("POS app not configured (POS_APP_URL_TEMPLATE)", { status: 404 });
    let target: URL;
    try {
      target = new URL(tpl.replace("{slug}", info.slug).replace(/\/$/, "") + url.pathname + url.search);
    } catch {
      return new NextResponse("POS_APP_URL_TEMPLATE ไม่ถูกต้อง", { status: 500 });
    }
    // กันวนลูปถ้าตั้ง template ชี้กลับมาที่ host เดียวกับแอปนี้
    if (target.host === (host || "").toLowerCase()) return new NextResponse("POS app URL points to this app", { status: 508 });
    return NextResponse.redirect(target, 307);
  }
  // ด่านแรก: ไม่มี cookie ก็ไม่ต้องเรนเดอร์หน้า (ตรวจ session จริงใน server อีกชั้น)
  const p = url.pathname;
  if ((p === "/admin" || p.startsWith("/admin/")) && p !== "/admin/login" && !req.cookies.get("sp_admin")) {
    return NextResponse.redirect(new URL("/admin/login", req.url));
  }
  if ((p === "/account" || p.startsWith("/account/")) && !req.cookies.get("sp_owner")) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  url.pathname = `/site${path}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // ไม่ยุ่งกับ API, ไฟล์ของ Next และไฟล์ static
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\..*).*)"],
};
