import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/server/admin";
import { searchTenants } from "@/lib/server/admin-tenants";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAdminApi(req, "view");
  if (auth.error) return auth.error;
  const sp = req.nextUrl.searchParams;
  const tenants = await searchTenants({
    q: sp.get("q") || undefined,
    status: sp.get("status") || undefined,
    plan: sp.get("plan") || undefined,
  });
  return NextResponse.json({
    tenants: tenants.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      status: t.status,
      createdAt: t.createdAt,
      owner: { name: t.owner.name, email: t.owner.email, phone: t.owner.phone },
      subscription: t.subscriptions[0]
        ? {
            planCode: t.subscriptions[0].planCode,
            billingCycle: t.subscriptions[0].billingCycle,
            status: t.subscriptions[0].status,
            currentPeriodEnd: t.subscriptions[0].currentPeriodEnd,
          }
        : null,
    })),
  });
}
