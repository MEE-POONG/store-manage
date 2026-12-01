import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, clearSessionCookie, deleteSession } from "@/lib/server/session";

export async function POST(req: NextRequest) {
  await deleteSession(req.cookies.get(ADMIN_COOKIE)?.value);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, ADMIN_COOKIE);
  return res;
}
