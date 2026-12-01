import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, deleteSession, OWNER_COOKIE } from "@/lib/server/session";

export async function POST(req: NextRequest) {
  await deleteSession(req.cookies.get(OWNER_COOKIE)?.value);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, OWNER_COOKIE);
  return res;
}
