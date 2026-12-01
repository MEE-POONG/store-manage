import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { ActionError } from "@/lib/server/tenant-actions";

const fail = (e: unknown) => {
  if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
};
import { refundPayment } from "@/lib/server/refunds";

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireAdminApi(req, "payment.refund");
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  try {
    return NextResponse.json({ ok: true, result: await refundPayment(auth.admin, params.id, body) });
  } catch (e) {
    return fail(e);
  }
}
