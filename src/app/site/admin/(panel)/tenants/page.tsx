import Link from "next/link";
import { requireAdminPage } from "@/lib/server/admin";
import { searchTenants, TENANT_STATUSES } from "@/lib/server/admin-tenants";
import { getPlan } from "@/lib/saas/plans";
import { publicPlans } from "@/lib/server/public-plans";
import { prisma } from "@/lib/server/prisma";
import { TenantStatusBadge } from "@/components/admin/StatusBadge";

export const dynamic = "force-dynamic";
export const metadata = { title: "ร้านค้า | หลังบ้าน SabaiPOS" };

const fmt = (d: Date | null | undefined) => (d ? d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short" }) : "-");

export default async function AdminTenantsPage(props: {
  searchParams: Promise<{ q?: string; status?: string; plan?: string }>;
}) {
  const searchParams = await props.searchParams;
  await requireAdminPage();
  const [tenants, allPlans] = await Promise.all([
    searchTenants(searchParams),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" }, select: { code: true, name: true } }).catch(() => []),
  ]);
  const planList = allPlans.length ? allPlans.map((p) => ({ id: p.code, name: p.name })) : await publicPlans();
  const planName = (code?: string) => allPlans.find((p) => p.code === code)?.name ?? getPlan(code)?.name;
  const inputCls = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500";

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight">ร้านค้า</h1>
      <form className="mt-4 flex flex-wrap gap-2" method="get">
        <input name="q" defaultValue={searchParams.q} placeholder="ค้นหา slug / ชื่อร้าน / อีเมล / เบอร์" className={`${inputCls} min-w-[260px] flex-1`} />
        <select name="status" defaultValue={searchParams.status || ""} className={inputCls}>
          <option value="">ทุกสถานะ</option>
          {TENANT_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select name="plan" defaultValue={searchParams.plan || ""} className={inputCls}>
          <option value="">ทุกแพ็กเกจ</option>
          {planList.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800">ค้นหา</button>
      </form>

      <p className="mt-4 text-xs text-slate-500">พบ {tenants.length} ร้าน{tenants.length >= 100 ? " (แสดง 100 รายการแรก)" : ""}</p>
      <div className="mt-2 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="p-3">ร้าน</th>
              <th className="p-3">เจ้าของ</th>
              <th className="p-3">แพ็กเกจ</th>
              <th className="p-3">สถานะ</th>
              <th className="p-3">หมดรอบ</th>
              <th className="p-3">สมัคร</th>
            </tr>
          </thead>
          <tbody>
            {tenants.length === 0 && (
              <tr><td colSpan={6} className="p-6 text-center text-slate-400">ไม่พบร้าน</td></tr>
            )}
            {tenants.map((t) => {
              const sub = t.subscriptions[0];
              return (
                <tr key={t.id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="p-3">
                    <Link href={`/admin/tenants/${t.id}`} className="font-bold hover:text-emerald-700 hover:underline">{t.name}</Link>
                    <br /><span className="font-mono text-xs text-slate-500">{t.slug}</span>
                  </td>
                  <td className="p-3">{t.owner.name}<br /><span className="text-xs text-slate-400">{t.owner.email} · {t.owner.phone}</span></td>
                  <td className="p-3">{planName(sub?.planCode) ?? sub?.planCode ?? "-"} · {sub?.billingCycle === "YEARLY" ? "ปี" : "เดือน"}</td>
                  <td className="p-3"><TenantStatusBadge status={t.status} /></td>
                  <td className="p-3 text-xs">{fmt(sub?.currentPeriodEnd)}</td>
                  <td className="p-3 text-xs">{fmt(t.createdAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
