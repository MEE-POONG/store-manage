import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { ActionError } from "@/lib/server/tenant-actions";

const fail = (e: unknown) => {
  if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
};
import { updatePlan } from "@/lib/server/plan-admin";

export async function PATCH(req: NextRequest, props: { params: Promise<{ code: string }> }) {
  const params = await props.params;
  const auth = await requireAdminApi(req, "plan.update");
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  try {
    const r = await updatePlan(auth.admin, params.code, body);
    return NextResponse.json({ ok: true, locked: r.locked, pushed: r.pushed });
  } catch (e) {
    return fail(e);
  }
}
