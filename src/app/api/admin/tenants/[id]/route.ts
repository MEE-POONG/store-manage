import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { getTenantDetail } from "@/lib/server/admin-tenants";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireAdminApi(req, "view");
  if (auth.error) return auth.error;
  const d = await getTenantDetail(params.id);
  if (!d) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { passwordHash: _omit, ...owner } = d.tenant.owner;
  return NextResponse.json({ ...d, tenant: { ...d.tenant, owner } });
}
