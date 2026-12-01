import { NextResponse } from "next/server";
import { ApiError } from "./errors";

/** ห่อ handler ของ API: ApiError -> JSON { error, code } ตาม status, error อื่น -> 500 (ไม่เปิดเผยรายละเอียด) */
export async function handle(fn: () => Promise<unknown>) {
  try {
    const data = await fn();
    return NextResponse.json(data ?? { ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ApiError)
      return NextResponse.json({ error: e.message, code: e.code, ...(e.extra ?? {}) }, { status: e.status, headers: { "cache-control": "no-store" } });
    console.error("[pos-api]", e);
    return NextResponse.json({ error: "ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง" }, { status: 500 });
  }
}
