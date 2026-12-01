import { prisma } from "@/lib/server/prisma";
import { can, requireAdminPage } from "@/lib/server/admin";
import { formatBaht } from "@/lib/saas/plans";
import PlanEditor, { EMPTY_PLAN, type PlanForm } from "@/components/admin/PlanEditor";

export const dynamic = "force-dynamic";
export const metadata = { title: "แพ็กเกจ | หลังบ้าน SabaiPOS" };

const lim = (n: number | null | undefined) => (n == null ? "ไม่จำกัด" : n.toLocaleString("th-TH"));

export default async function AdminPlansPage() {
  const admin = await requireAdminPage();
  const canEdit = can(admin.role, "plan.update");
  const [plans, subs] = await Promise.all([
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.subscription.findMany({
      where: { status: { in: ["ACTIVE", "PAST_DUE"] } },
      select: { planCode: true, billingCycle: true, price: true },
    }),
  ]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">แพ็กเกจและราคา</h1>
          <p className="text-sm text-slate-500">แก้ราคาแล้วมีผลกับหน้าเว็บและร้านที่สมัครใหม่ทันที ร้านเดิมจ่ายราคาที่ล็อกไว้ตอนสมัคร</p>
        </div>
        {canEdit && <PlanEditor initial={EMPTY_PLAN} isNew />}
      </div>
      {!canEdit && <p className="mt-3 text-xs text-slate-500">ดูได้อย่างเดียว (แก้ได้เฉพาะ Super admin)</p>}

      <div className="mt-6 space-y-4">
        {plans.map((p) => {
          const mine = subs.filter((s) => s.planCode === p.code);
          const oldPrice = mine.filter((s) => s.price != null && s.price !== (s.billingCycle === "YEARLY" ? p.yearlyPrice : p.monthlyPrice)).length;
          const form: PlanForm = {
            code: p.code,
            name: p.name,
            tagline: p.tagline,
            monthlyPrice: String(p.monthlyPrice / 100),
            yearlyPrice: String(p.yearlyPrice / 100),
            branches: p.limits.branches == null ? "" : String(p.limits.branches),
            employees: p.limits.employees == null ? "" : String(p.limits.employees),
            products: p.limits.products == null ? "" : String(p.limits.products),
            features: p.features.join("\n"),
            highlight: p.highlight,
            isActive: p.isActive,
            sortOrder: String(p.sortOrder),
          };
          return (
            <section key={p.id} className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-lg font-extrabold">
                    {p.name} <span className="font-mono text-xs text-slate-400">{p.code}</span>
                    {p.highlight && <span className="ml-2 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">แนะนำ</span>}
                    {!p.isActive && <span className="ml-2 rounded-md bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-600">ปิดขาย</span>}
                  </p>
                  <p className="text-sm text-slate-500">{p.tagline}</p>
                  <p className="mt-2 text-sm">
                    <b>{formatBaht(p.monthlyPrice / 100)}</b>/เดือน · <b>{formatBaht(p.yearlyPrice / 100)}</b>/ปี
                  </p>
                  <p className="text-xs text-slate-500">
                    สาขา {lim(p.limits.branches)} · พนักงาน {lim(p.limits.employees)} · สินค้า {lim(p.limits.products)}
                  </p>
                </div>
                <div className="text-right text-sm">
                  <p><b>{mine.length}</b> ร้านใช้งานอยู่</p>
                  {oldPrice > 0 && <p className="text-xs text-amber-700">{oldPrice} ร้านจ่ายราคาเดิม</p>}
                </div>
              </div>
              {canEdit && <PlanEditor initial={form} subscribers={mine.length} />}
            </section>
          );
        })}
      </div>
    </main>
  );
}
