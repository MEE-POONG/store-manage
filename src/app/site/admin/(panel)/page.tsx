import { headers } from "next/headers";
import Link from "next/link";
import { prisma } from "@/lib/server/prisma";
import { formatBaht } from "@/lib/saas/plans";
import { shopOrigin } from "@/lib/saas/hosts";
import ResetDemoButton from "@/components/saas/ResetDemoButton";
import { TenantStatusBadge } from "@/components/admin/StatusBadge";
import { can, requireAdminPage } from "@/lib/server/admin";
import { CRON_JOBS, staleCronJobs } from "@/lib/server/cron-runs";

export const dynamic = "force-dynamic";
export const metadata = { title: "หลังบ้าน | SabaiPOS" };

const DAY = 24 * 60 * 60 * 1000;
const TZ = "Asia/Bangkok";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD
const fmt = (d: Date) => d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
const baht = (satang: number) => formatBaht(Math.round(satang) / 100);
const STATUSES = ["ACTIVE", "PROVISIONING", "PAST_DUE", "SUSPENDED", "PENDING_PAYMENT", "CANCELED"] as const;

/** ต้นเดือนตามเวลาไทย */
function monthStartBangkok(now: Date) {
  const [y, m] = dayKey(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1) - 7 * 60 * 60 * 1000);
}

export default async function AdminPage() {
  const admin = await requireAdminPage();
  const showReset = can(admin.role, "demo.reset") && (process.env.PAYMENT_PROVIDER || "mock") === "mock";
  const now = new Date();
  const [sy, sm, sd] = dayKey(new Date(now.getTime() - 13 * DAY)).split("-").map(Number);
  const since = new Date(Date.UTC(sy, sm - 1, sd) - 7 * 60 * 60 * 1000); // เที่ยงคืนเวลาไทยของ 13 วันก่อน
  const monthStart = monthStartBangkok(now);

  const [statusCounts, subs, plans, recentTenants, newTenants, monthPay, failedJobs, failedHooks, stuckPayments] = await Promise.all([
    prisma.tenant.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.subscription.findMany({
      where: { status: { in: ["ACTIVE", "PAST_DUE"] } },
      select: { planCode: true, billingCycle: true, price: true, status: true, cancelAtPeriodEnd: true },
    }),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.tenant.findMany({
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { owner: { select: { name: true, email: true } }, subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } },
    }),
    prisma.tenant.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true, status: true } }),
    prisma.payment.findMany({
      where: { status: { in: ["SUCCESSFUL", "REFUNDED"] }, paidAt: { gte: monthStart } },
      select: { amount: true, refundedAmount: true },
    }),
    prisma.provisioningJob.count({ where: { status: "failed" } }),
    prisma.webhookEvent.count({ where: { status: "failed", NOT: { providerEventId: { startsWith: "invalid:" } } } }),
    prisma.payment.count({ where: { status: "PENDING", createdAt: { lt: new Date(now.getTime() - DAY) } } }),
  ]);
  // ตัวตั้งเวลาหยุด = ไม่ต่ออายุ/ไม่ส่งงานให้ POS (เตือนเฉพาะ production เพราะเครื่องพัฒนามักไม่ได้เปิดตัวตั้งเวลา)
  const stale = process.env.NODE_ENV === "production" ? await staleCronJobs() : [];
  const countOf = (st: string) => statusCounts.find((c) => c.status === st)?._count._all ?? 0;
  const host = (await headers()).get("host");

  // MRR: ราคาที่ล็อกไว้ของแต่ละร้าน (รายปีหาร 12) ถ้าไม่มีใช้ราคาแพลนปัจจุบัน
  const monthly = (s: (typeof subs)[number]) => {
    const p = plans.find((x) => x.code === s.planCode);
    const price = s.price ?? (p ? (s.billingCycle === "YEARLY" ? p.yearlyPrice : p.monthlyPrice) : 0);
    return s.billingCycle === "YEARLY" ? price / 12 : price;
  };
  const active = subs.filter((s) => s.status === "ACTIVE");
  const mrr = active.reduce((a, s) => a + monthly(s), 0);
  const atRisk = subs.filter((s) => s.status === "PAST_DUE").reduce((a, s) => a + monthly(s), 0);
  const churning = active.filter((s) => s.cancelAtPeriodEnd).reduce((a, s) => a + monthly(s), 0);
  const codes = Array.from(new Set([...plans.map((p) => p.code), ...active.map((s) => s.planCode)]));
  const byPlan = codes
    .map((code) => {
      const mine = active.filter((s) => s.planCode === code);
      return {
        code,
        name: plans.find((p) => p.code === code)?.name ?? code,
        shops: mine.length,
        yearly: mine.filter((s) => s.billingCycle === "YEARLY").length,
        mrr: mine.reduce((a, s) => a + monthly(s), 0),
      };
    })
    .filter((r) => r.shops > 0 || plans.some((p) => p.code === r.code && p.isActive));
  const maxPlanMrr = Math.max(1, ...byPlan.map((r) => r.mrr));

  const monthGross = monthPay.reduce((a, p) => a + p.amount, 0);
  const monthRefund = monthPay.reduce((a, p) => a + (p.refundedAmount ?? 0), 0);

  const days = Array.from({ length: 14 }, (_, i) => dayKey(new Date(now.getTime() - (13 - i) * DAY)));
  const daily = days.map((d) => {
    const list = newTenants.filter((t) => dayKey(t.createdAt) === d);
    return { d, total: list.length, paid: list.filter((t) => t.status !== "PENDING_PAYMENT").length };
  });
  const maxDaily = Math.max(1, ...daily.map((x) => x.total));
  const signups14 = daily.reduce((a, x) => a + x.total, 0);
  const paid14 = daily.reduce((a, x) => a + x.paid, 0);

  const alerts = [
    failedJobs && { text: `งานส่งให้ POS ล้มเหลว ${failedJobs} งาน`, href: "/admin/tenants?status=PROVISIONING" },
    failedHooks && { text: `Webhook ประมวลผลไม่สำเร็จ ${failedHooks} รายการ`, href: "/admin/webhooks?status=failed" },
    stuckPayments && { text: `รายการชำระเงินค้าง pending เกิน 1 วัน ${stuckPayments} รายการ`, href: "/admin/payments?status=PENDING" },
    stale.length > 0 && {
      text: `งานตั้งเวลาไม่ได้รันตามรอบ: ${stale.map((n) => CRON_JOBS[n].label).join(", ")}${can(admin.role, "system.manage") ? "" : " (แจ้ง Super admin)"}`,
      href: can(admin.role, "system.manage") ? "/admin/system" : undefined,
    },
  ].filter(Boolean) as { text: string; href?: string }[];

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-emerald-600">สำหรับทีมงาน</p>
          <h1 className="text-3xl font-extrabold tracking-tight">ภาพรวม</h1>
        </div>
        {showReset && <ResetDemoButton />}
      </div>

      {alerts.length > 0 && (
        <div className="mt-6 space-y-2">
          {alerts.map((a) =>
            a.href ? (
              <Link key={a.text} href={a.href} className="block rounded-xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">
                ⚠ {a.text} →
              </Link>
            ) : (
              <p key={a.text} className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700 ring-1 ring-rose-200">⚠ {a.text}</p>
            )
          )}
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["รายได้ประจำ/เดือน (MRR)", baht(mrr), `${active.length} ร้านที่จ่ายแล้ว`],
          ["รับชำระเดือนนี้ (สุทธิ)", baht(monthGross - monthRefund), monthRefund ? `คืนเงิน ${baht(monthRefund)}` : "ยังไม่มีการคืนเงิน"],
          ["MRR เสี่ยงหลุด", baht(atRisk + churning), `ค้างชำระ ${baht(atRisk)} · แจ้งยกเลิก ${baht(churning)}`],
          ["สมัคร 14 วันล่าสุด", `${signups14} ร้าน`, `จ่ายแล้ว ${paid14} (${signups14 ? Math.round((paid14 / signups14) * 100) : 0}%)`],
        ].map(([k, v, sub]) => (
          <div key={k} className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
            <p className="text-xs font-bold text-slate-500">{k}</p>
            <p className="mt-1 text-2xl font-extrabold">{v}</p>
            <p className="mt-1 text-xs text-slate-500">{sub}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/tenants?status=${s}`} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-slate-200 hover:bg-slate-50">
            <TenantStatusBadge status={s} /> <b>{countOf(s)}</b>
          </Link>
        ))}
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="text-lg font-extrabold">MRR แยกตามแพ็กเกจ</h2>
          <div className="mt-3 space-y-3 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
            {byPlan.length === 0 && <p className="text-sm text-slate-400">ยังไม่มีร้านที่จ่ายแล้ว</p>}
            {byPlan.map((r) => (
              <div key={r.code}>
                <div className="flex justify-between text-sm">
                  <span><b>{r.name}</b> <span className="text-xs text-slate-500">{r.shops} ร้าน{r.yearly ? ` (รายปี ${r.yearly})` : ""}</span></span>
                  <span className="font-bold">{baht(r.mrr)}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100">
                  <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${(r.mrr / maxPlanMrr) * 100}%` }} />
                </div>
              </div>
            ))}
            <p className="pt-1 text-[11px] text-slate-400">คิดจากราคาที่ล็อกไว้ของแต่ละร้าน รายปีหาร 12 · ไม่รวมร้านค้างชำระ</p>
          </div>
        </section>
        <section>
          <h2 className="text-lg font-extrabold">ร้านสมัครใหม่รายวัน (14 วัน)</h2>
          <div className="mt-3 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
            <div className="flex h-36 items-end gap-1" role="img" aria-label="กราฟจำนวนร้านสมัครใหม่รายวัน">
              {daily.map((x) => (
                <div key={x.d} className="flex flex-1 flex-col items-center justify-end" title={`${x.d}: สมัคร ${x.total} จ่ายแล้ว ${x.paid}`}>
                  {x.total > 0 && <span className="text-[10px] font-bold text-slate-500">{x.total}</span>}
                  <div className="flex w-full flex-col justify-end rounded-t bg-slate-200" style={{ height: `${(x.total / maxDaily) * 100}%`, minHeight: x.total ? 4 : 0 }}>
                    <div className="rounded-t bg-emerald-500" style={{ height: x.total ? `${(x.paid / x.total) * 100}%` : 0 }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-1 text-[10px] text-slate-400">
              {daily.map((x, i) => <span key={x.d} className="flex-1 text-center">{i % 2 === 1 ? Number(x.d.slice(8)) : ""}</span>)}
            </div>
            <p className="mt-2 flex gap-4 text-[11px] text-slate-500">
              <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-500" />จ่ายแล้ว</span>
              <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-slate-200" />ยังไม่จ่าย</span>
            </p>
          </div>
        </section>
      </div>

      <section className="mt-10">
        <div className="flex items-end justify-between"><h2 className="text-lg font-extrabold">ร้านล่าสุด</h2><Link href="/admin/tenants" className="text-sm font-bold text-emerald-700 hover:underline">ดูทั้งหมด / ค้นหา</Link></div>
        <div className="mt-3 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr><th className="p-3">ร้าน</th><th className="p-3">ที่อยู่</th><th className="p-3">แพ็กเกจ</th><th className="p-3">เจ้าของ</th><th className="p-3">สถานะ</th><th className="p-3">หมดรอบ</th></tr>
            </thead>
            <tbody>
              {recentTenants.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-400">ยังไม่มีร้าน ลองสมัครจากหน้าแรก</td></tr>}
              {recentTenants.map((t) => {
                const sub = t.subscriptions[0];
                return (
                  <tr key={t.id} className="border-t border-slate-100">
                    <td className="p-3 font-bold"><Link href={`/admin/tenants/${t.id}`} className="hover:text-emerald-700 hover:underline">{t.name}</Link></td>
                    <td className="p-3"><a className="font-mono text-emerald-700 hover:underline" href={shopOrigin(t.slug, host)} target="_blank">{t.slug}</a></td>
                    <td className="p-3">{plans.find((p) => p.code === sub?.planCode)?.name ?? sub?.planCode ?? "-"} · {sub?.billingCycle === "YEARLY" ? "ปี" : "เดือน"}</td>
                    <td className="p-3">{t.owner?.name}<br /><span className="text-xs text-slate-400">{t.owner?.email}</span></td>
                    <td className="p-3"><TenantStatusBadge status={t.status} /></td>
                    <td className="p-3 text-xs">{sub?.currentPeriodEnd ? fmt(sub.currentPeriodEnd) : "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
