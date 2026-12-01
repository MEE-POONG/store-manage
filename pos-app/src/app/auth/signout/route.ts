import { NextRequest, NextResponse } from "next/server";
import { COOKIE, destroySession } from "@/lib/server/session";

export const dynamic = "force-dynamic";

const REASONS = new Set(["branch", "handoff", "owner"]);

/**
 * ออกจากระบบเครื่องนี้แล้วไปหน้า login พร้อมเหตุผล (ใช้ตอน session ใช้ต่อไม่ได้ เช่น สาขาที่ผูกไว้ถูกปิดหมด)
 * เป็น GET เพื่อให้ redirect จากหน้าร้านมาได้ตรง ๆ: ผลแค่ลบ session ของเครื่องตัวเอง
 */
export async function GET(req: NextRequest) {
  await destroySession();
  const reason = req.nextUrl.searchParams.get("reason") || "";
  const host = req.headers.get("host") || "";
  const proto = req.headers.get("x-forwarded-proto") === "https" || process.env.NODE_ENV === "production" ? "https" : "http";
  const res = NextResponse.redirect(new URL(REASONS.has(reason) ? `/login?error=${reason}` : "/login", `${proto}://${host}`), 303);
  res.cookies.set(COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
