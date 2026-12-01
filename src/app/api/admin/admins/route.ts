import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { ActionError } from "@/lib/server/tenant-actions";

const fail = (e: unknown) => {
  if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
};
import { createAdmin } from "@/lib/server/admin-users";

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi(req, "admin.manage");
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  try {
    const r = await createAdmin(auth.admin, body);
    // รหัสชั่วคราวส่งกลับครั้งเดียว ห้าม cache
    return NextResponse.json({ ok: true, ...r }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return fail(e);
  }
}
