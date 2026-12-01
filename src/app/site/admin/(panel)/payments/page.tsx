import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/server/prisma";
import { can, requireAdminPage } from "@/lib/server/admin";
import { formatBaht } from "@/lib/saas/plans";
import { StatusBadge } from "@/components/admin/StatusBadge";
import RefundButton from "@/components/admin/RefundButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "การชำระเงิน | หลังบ้าน SabaiPOS" };

const PAGE = 50;
const STATUSES = ["SUCCESSFUL", "PENDING", "FAILED", "EXPIRED", "REFUNDED"] as const;
const KINDS: Record<string, string> = { initial: "สมัครใหม่", renewal: "ต่ออายุ", renewal_auto: "ตัดบัตรอัตโนมัติ", upgrade: "อัปเกรด" };
const fmt = (d: Date) => d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });

export default async function AdminPaymentsPage(props: {
  searchParams: Promise<{ status?: string; kind?: string; q?: string; refunded?: string; page?: string }>;
}) {
  const searchParams = await props.searchParams;
  const admin = await requireAdminPage();
  const canRefund = can(admin.role, "payment.refund");
  const status = STATUSES.find((s) => s === searchParams.status);
  const kind = searchParams.kind && searchParams.kind in KINDS ? searchParams.kind : undefined;
  const q = (searchParams.q || "").trim().toLowerCase().slice(0, 60);
  const page = Math.max(1, Math.floor(Number(searchParams.page) || 1));

  const where: Prisma.PaymentWhereInput = {};
  if (status) where.status = status;
  if (kind) where.kind = kind;
  if (searchParams.refunded === "1") where.refundedAmount = { gt: 0 };
  if (q) {
    const tenants = await prisma.tenant.findMany({
      where: { OR: [{ slug: { contains: q } }, { name: { contains: q, mode: "insensitive" } }] },
      select: { id: true },
      take: 200,
    });
    const subs = await prisma.subscription.findMany({ where: { tenantId: { in: tenants.map((t) => t.id) } }, select: { id: true } });
    where.OR = [{ subscriptionId: { in: subs.map((s) => s.id) } }, { providerChargeId: q }];
  }

  const [rows, total, sums] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
      include: {
        subscription: { include: { tenant: { select: { id: true, slug: true, name: true } } } },
        invoices: { select: { id: true, number: true, kind: true }, orderBy: { issuedAt: "asc" } },
      },
    }),
    prisma.payment.count({ where }),
    prisma.payment.aggregate({ where: { ...where, status: { in: ["SUCCESSFUL", "REFUNDED"] } }, _sum: { amount: true, refundedAmount: true } }),
  ]);
  const gross = sums._sum.amount ?? 0;
  const refunded = sums._sum.refundedAmount ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => {
    const u = new URLSearchParams();
    if (status) u.set("status", status);
    if (kind) u.set("kind", kind);
    if (q) u.set("q", q);
    if (searchParams.refunded === "1") u.set("refunded", "1");
    u.set("page", String(p));
    return `?${u.toString()}`;
  };
  const sel = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight">การชำระเงิน</h1>
      <p className="text-sm text-slate-500">ค้นหา กรองสถานะ และคืนเงิน (คืนเงินออกใบลดหนี้อัตโนมัติ ทำได้เฉพาะ Super admin)</p>

      <form className="mt-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="slug / ชื่อร้าน / chrg_..." className={`${sel} w-56`} />
        <select name="status" defaultValue={status ?? ""} className={sel}>
          <option value="">ทุกสถานะ</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
        </select>
        <select name="kind" defaultValue={kind ?? ""} className={sel}>
          <option value="">ทุกประเภท</option>
          {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm font-bold text-slate-600">
          <input type="checkbox" name="refunded" value="1" defaultChecked={searchParams.refunded === "1"} /> มีการคืนเงิน
        </label>
        <button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white">ค้นหา</button>
      </form>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {[
          ["รายการที่ตรงเงื่อนไข", total.toLocaleString("th-TH")],
          ["รับชำระ (สำเร็จ)", formatBaht(gross / 100)],
          ["คืนเงินแล้ว", formatBaht(refunded / 100)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <p className="text-xs font-bold text-slate-500">{k}</p>
            <p className="mt-1 text-xl font-extrabold">{v}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr><th className="p-3">เวลา</th><th className="p-3">ร้าน</th><th className="p-3">ประเภท</th><th className="p-3">ยอด</th><th className="p-3">สถานะ</th><th className="p-3">เอกสาร</th><th className="p-3"></th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-400">ไม่พบรายการ</td></tr>}
            {rows.map((p) => {
              const t = p.subscription.tenant;
              return (
                <tr key={p.id} className="border-t border-slate-100 align-top">
                  <td className="p-3 text-xs">{fmt(p.createdAt)}<br /><span className="font-mono text-[11px] text-slate-400">{p.providerChargeId ?? "-"}</span></td>
                  <td className="p-3"><Link href={`/admin/tenants/${t.id}`} className="font-bold hover:text-emerald-700 hover:underline">{t.name}</Link><br /><span className="font-mono text-xs text-slate-400">{t.slug}</span></td>
                  <td className="p-3 text-xs">{KINDS[p.kind] ?? p.kind}<br /><span className="text-slate-400">{p.method === "CARD" ? "บัตร" : "พร้อมเพย์"} · {p.provider.toLowerCase()}</span></td>
                  <td className="p-3">
                    {formatBaht(p.amount / 100)}
                    {p.refundedAmount > 0 && <><br /><span className="text-xs font-bold text-rose-600">คืน {formatBaht(p.refundedAmount / 100)}</span></>}
                  </td>
                  <td className="p-3"><StatusBadge status={p.status} />{p.failureMessage && p.status !== "SUCCESSFUL" && <p className="mt-1 max-w-[12rem] text-[11px] text-slate-400">{p.failureMessage}</p>}</td>
                  <td className="p-3 text-xs">
                    {p.invoices.map((i) => (
                      <Link key={i.id} href={`/admin/invoices/${i.id}`} className={`block font-mono hover:underline ${i.kind === "credit_note" ? "text-rose-600" : "text-emerald-700"}`}>{i.number}</Link>
                    ))}
                  </td>
                  <td className="p-3">
                    {p.status === "SUCCESSFUL" && (
                      <RefundButton paymentId={p.id} remaining={p.amount - p.refundedAmount} tenantName={t.name} allowed={canRefund} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 && <Link href={qs(page - 1)} className="font-bold text-emerald-700">← ก่อนหน้า</Link>}
          <span className="text-slate-500">หน้า {page} / {pages}</span>
          {page < pages && <Link href={qs(page + 1)} className="font-bold text-emerald-700">ถัดไป →</Link>}
        </div>
      )}
    </main>
  );
}
