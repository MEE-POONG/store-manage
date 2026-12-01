import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { getOwnerSession } from "@/lib/server/session";
import { loadOwnedSub } from "@/lib/server/renewals";
import { baht, fromDbCycle } from "@/lib/server/billing";
import { hasSavedCard, payConfig } from "@/lib/server/pay-config";
import PlanManager from "@/components/saas/PlanManager";

export const dynamic = "force-dynamic";
export const metadata = { title: "จัดการแพ็กเกจ | SabaiPOS" };

export default async function PlanPage(props: { params: Promise<{ tenantId: string }> }) {
  const params = await props.params;
  const owner = await getOwnerSession();
  if (!owner) redirect("/login");
  const ctx = await loadOwnedSub(owner.id, params.tenantId);
  if (!ctx) notFound();
  const { tenant, sub } = ctx;
  const plans = await prisma.plan.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  const cur = plans.find((p) => p.code === sub.planCode);
  const curPrice = sub.price ?? (cur ? (sub.billingCycle === "YEARLY" ? cur.yearlyPrice : cur.monthlyPrice) : 0);
  const usable = sub.status === "ACTIVE" || sub.status === "PAST_DUE";

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <Link href="/account" className="text-sm font-bold text-slate-500 hover:text-slate-800">← ร้านของฉัน</Link>
      <h1 className="mt-2 text-2xl font-extrabold tracking-tight">จัดการแพ็กเกจ · {tenant.name}</h1>
      {!usable ? (
        <p className="mt-6 rounded-2xl bg-slate-50 p-6 text-slate-600">ร้านนี้ยังจัดการแพ็กเกจไม่ได้ (สถานะ {sub.status})</p>
      ) : (
        <div className="mt-6">
          <PlanManager
            tenantId={tenant.id}
            config={payConfig()}
            plans={plans.map((p) => ({
              code: p.code,
              name: p.name,
              monthly: baht(p.monthlyPrice),
              yearly: baht(p.yearlyPrice),
              branches: p.limits.branches ?? null,
              features: p.features,
            }))}
            current={{
              planCode: sub.planCode,
              cycle: fromDbCycle(sub.billingCycle),
              price: baht(curPrice),
              nextPlanCode: sub.nextPlanCode,
              nextCycle: sub.nextBillingCycle ? fromDbCycle(sub.nextBillingCycle) : null,
              cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
              periodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
              method: sub.paymentMethod === "PROMPTPAY" ? "promptpay" : "card",
              hasSavedCard: hasSavedCard(tenant.owner.providerCustomerId),
              canUpgrade: sub.status === "ACTIVE" && tenant.status === "ACTIVE",
            }}
          />
        </div>
      )}
    </main>
  );
}
