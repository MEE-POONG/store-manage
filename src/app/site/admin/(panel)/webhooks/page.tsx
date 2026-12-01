import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/server/prisma";
import { can, requireAdminPage } from "@/lib/server/admin";
import { StatusBadge } from "@/components/admin/StatusBadge";
import ReplayButton from "@/components/admin/ReplayButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Webhook | หลังบ้าน SabaiPOS" };

const STATUSES = ["failed", "received", "processed", "ignored"] as const;
const fmt = (d: Date | null) => (d ? d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "medium" }) : "-");

export default async function AdminWebhooksPage(props: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const searchParams = await props.searchParams;
  const admin = await requireAdminPage();
  const canReplay = can(admin.role, "webhook.replay");
  const status = STATUSES.find((s) => s === searchParams.status);
  const page = Math.max(1, Math.floor(Number(searchParams.page) || 1));
  const where: Prisma.WebhookEventWhereInput = status ? { status } : {};
  const [events, total, failedCount] = await Promise.all([
    prisma.webhookEvent.findMany({ where, orderBy: { receivedAt: "desc" }, skip: (page - 1) * 50, take: 50 }),
    prisma.webhookEvent.count({ where }),
    prisma.webhookEvent.count({ where: { status: "failed", NOT: { providerEventId: { startsWith: "invalid:" } } } }),
  ]);
  const chargeIds = events
    .map((e) => (e.payload as { data?: { id?: string } } | null)?.data?.id)
    .filter((x): x is string => typeof x === "string");
  const payments = await prisma.payment.findMany({
    where: { providerChargeId: { in: chargeIds } },
    select: { providerChargeId: true, status: true, subscription: { select: { tenant: { select: { id: true, slug: true } } } } },
  });
  const payOf = (id?: string) => payments.find((p) => p.providerChargeId === id);
  const pages = Math.max(1, Math.ceil(total / 50));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight">Webhook</h1>
      <p className="text-sm text-slate-500">
        event จากผู้ให้บริการชำระเงิน · เล่นซ้ำได้เมื่อรอบแรกประมวลผลพัง (Omise: ดึงสถานะ charge จริงใหม่ทุกครั้ง)
      </p>
      {failedCount > 0 && (
        <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-700">มี {failedCount} event ประมวลผลไม่สำเร็จ <Link href="?status=failed" className="underline">ดูเฉพาะที่พัง</Link></p>
      )}
      <div className="mt-4 flex flex-wrap gap-2 text-sm font-bold">
        <Link href="?" className={`rounded-lg px-3 py-1.5 ${!status ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>ทั้งหมด</Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`?status=${s}`} className={`rounded-lg px-3 py-1.5 ${status === s ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>{s}</Link>
        ))}
      </div>
      <div className="mt-4 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr><th className="p-3">รับเมื่อ</th><th className="p-3">event</th><th className="p-3">charge / ร้าน</th><th className="p-3">สถานะ</th><th className="p-3">ครั้ง</th><th className="p-3"></th></tr>
          </thead>
          <tbody>
            {events.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-400">ไม่มี event</td></tr>}
            {events.map((e) => {
              const chargeId = (e.payload as { data?: { id?: string } } | null)?.data?.id;
              const pay = payOf(chargeId);
              const invalid = e.providerEventId.startsWith("invalid:");
              return (
                <tr key={e.id} className="border-t border-slate-100 align-top">
                  <td className="p-3 text-xs">{fmt(e.receivedAt)}<br /><span className="text-slate-400">ประมวลผล {fmt(e.processedAt)}</span></td>
                  <td className="p-3"><span className="font-mono text-xs">{e.type}</span><br /><span className="text-[11px] text-slate-400">{e.provider.toLowerCase()} · {invalid ? "(ลายเซ็น/รูปแบบผิด)" : e.providerEventId}</span></td>
                  <td className="p-3 text-xs">
                    <span className="font-mono">{chargeId ?? "-"}</span>
                    {pay && <><br /><Link href={`/admin/tenants/${pay.subscription.tenant.id}`} className="font-bold text-emerald-700 hover:underline">{pay.subscription.tenant.slug}</Link> · {pay.status.toLowerCase()}</>}
                  </td>
                  <td className="p-3"><StatusBadge status={e.status} />{e.error && <p className="mt-1 max-w-[16rem] break-words text-[11px] text-rose-600">{e.error}</p>}</td>
                  <td className="p-3 text-xs">{e.attempts}</td>
                  <td className="p-3">
                    <ReplayButton eventId={e.id} allowed={canReplay} disabledReason={invalid ? "event ลายเซ็นผิด เล่นซ้ำไม่ได้" : undefined} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 && <Link href={`?${status ? `status=${status}&` : ""}page=${page - 1}`} className="font-bold text-emerald-700">← ก่อนหน้า</Link>}
          <span className="text-slate-500">หน้า {page} / {pages}</span>
          {page < pages && <Link href={`?${status ? `status=${status}&` : ""}page=${page + 1}`} className="font-bold text-emerald-700">ถัดไป →</Link>}
        </div>
      )}
    </main>
  );
}
