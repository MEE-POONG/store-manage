import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { ACTION_PERM, ActionError, runTenantAction, type TenantAction } from "@/lib/server/tenant-actions";

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const body = await req.json().catch(() => ({}));
  const perm = ACTION_PERM[body.action as TenantAction];
  if (!perm) return NextResponse.json({ error: "ไม่รู้จักคำสั่งนี้" }, { status: 400 });
  const auth = await requireAdminApi(req, perm);
  if (auth.error) return auth.error;
  try {
    const result = await runTenantAction(auth.admin, params.id, body);
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
