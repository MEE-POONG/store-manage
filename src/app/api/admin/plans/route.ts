import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { ActionError } from "@/lib/server/tenant-actions";

const fail = (e: unknown) => {
  if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
};
import { createPlan } from "@/lib/server/plan-admin";

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi(req, "plan.update");
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  try {
    const plan = await createPlan(auth.admin, body);
    return NextResponse.json({ ok: true, code: plan.code });
  } catch (e) {
    return fail(e);
  }
}
