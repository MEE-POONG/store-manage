import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { ActionError } from "@/lib/server/tenant-actions";

const fail = (e: unknown) => {
  if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
};
import { updateAdmin } from "@/lib/server/admin-users";
import { ADMIN_COOKIE, clearSessionCookie } from "@/lib/server/session";

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireAdminApi(req, "admin.manage");
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  try {
    const r = await updateAdmin(auth.admin, params.id, body);
    const res = NextResponse.json({ ok: true, ...r }, { headers: { "cache-control": "no-store" } });
    if (r.loggedOut) clearSessionCookie(res, ADMIN_COOKIE);
    return res;
  } catch (e) {
    return fail(e);
  }
}
