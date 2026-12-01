import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { handle } from "@/lib/server/http";
import { assertSameOrigin, currentSlug, findShopBySlug, allowedBranches } from "@/lib/server/shop";
import { accessOf, getEntitlement } from "@/lib/server/entitlement";
import { checkPin } from "@/lib/server/ops";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { COOKIE, cookieOptions, createSession } from "@/lib/server/session";
import { ApiError, invalid } from "@/lib/server/errors";

export const dynamic = "force-dynamic";

/** พนักงานเข้าสู่ระบบเครื่อง POS ด้วยรหัสพนักงาน + PIN (เจ้าของร้านเข้าผ่านเว็บเช่าแพลน หรือใช้ PIN ของตัวเองก็ได้) */
export async function POST(req: NextRequest) {
  let issued: { token: string; maxAgeSec: number } | null = null;
  const res = await handle(async () => {
    await assertSameOrigin();
    const shop = await findShopBySlug(await currentSlug());
    if (!shop) throw new ApiError(404, "ไม่พบร้าน", "not_found");
    const rl = rateLimit(`login:${shop.id}:${clientIp(req.headers)}`, 10, 15 * 60_000);
    if (!rl.ok) throw new ApiError(429, `ลองเข้าสู่ระบบหลายครั้งเกินไป ลองใหม่ใน ${Math.ceil(rl.retryAfterSec / 60)} นาที`, "rate_limited");

    const body = await req.json().catch(() => ({}));
    let code = String(body.code || "").trim().toUpperCase();
    if (/^\d{1,3}$/.test(code)) code = `EMP-${code.padStart(3, "0")}`;
    const pin = String(body.pin || "").trim();
    if (!code || !pin) throw invalid("กรุณาใส่รหัสพนักงานและ PIN");

    // ถามสิทธิ์ร้านทุกครั้งที่ login (ถ้าเว็บเช่าแพลนล่ม ใช้ค่าล่าสุดที่จำไว้)
    const { ent } = await getEntitlement(shop, true);
    const fresh = await db.shop.findUniqueOrThrow({ where: { id: shop.id } });
    if (!accessOf(fresh, ent).ok) throw new ApiError(403, "ร้านนี้ถูกระงับการใช้งาน", "suspended");

    const emp = await db.employee.findFirst({ where: { shopId: shop.id, code, deletedAt: null } });
    const fail = invalid("รหัสพนักงานหรือ PIN ไม่ถูกต้อง");
    if (!emp || !emp.pinHash) throw fail;
    if (!(await checkPin(shop.id, emp.id, pin))) throw fail;
    if (!emp.isActive) throw invalid("บัญชีนี้ถูกปิดการใช้งาน ติดต่อเจ้าของร้าน");
    const branches = await allowedBranches(shop.id, emp);
    if (!branches.length) throw invalid("บัญชีนี้ยังไม่ได้ผูกกับสาขาที่เปิดอยู่ ติดต่อเจ้าของร้าน");
    issued = await createSession({
      shopId: shop.id,
      employeeId: emp.id,
      branchId: branches[0].id,
      method: "pin",
      userAgent: req.headers.get("user-agent") || "",
    });
    return { ok: true };
  });
  const s = issued as { token: string; maxAgeSec: number } | null;
  if (s) res.cookies.set(COOKIE, s.token, cookieOptions(s.maxAgeSec));
  return res;
}
