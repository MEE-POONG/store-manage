import { NextRequest, NextResponse } from "next/server";

/**
 * แอป POS ฟังสองแบบ:
 *   <slug>.<POS_ROOT_DOMAIN>  = หน้าร้าน (UI + /api/pos/* + /auth/callback)
 *   host อื่น (127.0.0.1 / ชื่อภายใน) = API ภายในของเว็บเช่าแพลน (/internal/v1/*) + /api/health + /api/tls-ask
 * กันไม่ให้เรียก API ภายในผ่านโดเมนหน้าร้าน (เซ็น HMAC อยู่แล้ว แต่ไม่ควรเปิดสาธารณะ)
 * หมายเหตุ: middleware อ่าน POS_ROOT_DOMAIN ตอน build ถ้าเปลี่ยนต้อง build ใหม่
 */
const ROOT = (process.env.POS_ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost").toLowerCase();

function isShopHost(host: string | null) {
  const h = String(host || "").split(":")[0].toLowerCase();
  return h.endsWith(`.${ROOT}`) && !h.slice(0, -(ROOT.length + 1)).includes(".");
}

export function middleware(req: NextRequest) {
  const p = req.nextUrl.pathname;
  const shop = isShopHost(req.headers.get("host"));
  if (shop && p.startsWith("/internal")) return new NextResponse("Not found", { status: 404 });
  if (!shop && !p.startsWith("/internal") && p !== "/api/health" && p !== "/api/tls-ask")
    return new NextResponse(`SabaiPOS: เปิดร้านที่ <ชื่อร้าน>.${ROOT}`, { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
