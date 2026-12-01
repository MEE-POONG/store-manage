import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { can, requireAdminPage, ROLE_LABEL } from "@/lib/server/admin";
import { getTenantDetail } from "@/lib/server/admin-tenants";
import { formatBaht, getPlan } from "@/lib/saas/plans";
import RefundButton from "@/components/admin/RefundButton";
import { shopOrigin } from "@/lib/saas/hosts";
import { baht } from "@/lib/server/billing";
import { StatusBadge, TenantStatusBadge } from "@/components/admin/StatusBadge";
import TenantActions from "@/components/admin/TenantActions";
import { posClient, type PosUsage } from "@/lib/server/pos";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null | undefined) =>
  d ? d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }) : "-";

const KIND_LABEL: Record<string, string> = {
  initial: "สมัคร",
  renewal: "ต่ออายุ (จ่ายเอง)",
  renewal_auto: "ต่ออายุ (ตัดบัตรอัตโนมัติ)",
  upgrade: "ส่วนต่างอัปเกรด",
};

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-t border-slate-100 py-2 text-sm first:border-0">
      <span className="text-slate-500">{k}</span>
      <span className="text-right font-semibold">{v || "-"}</span>
    </div>
  );
}

export default async function AdminTenantDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = await requireAdminPage();
  const d = await getTenantDetail(params.id);
  if (!d) notFound();
  const { tenant: t, jobs, logs, emails } = d;
  const host = (await headers()).get("host");
  // การใช้งานจริงจากฝั่ง POS (ถามสด ถ้า POS ไม่ตอบก็แสดงข้อความแทน)
  let usage: PosUsage | null = null;
  let usageError: string | null = null;
  if (t.posTenantRef) {
    try {
      usage = await posClient().getUsage(t.id);
    } catch (e) {
      usageError = e instanceof Error ? e.message : String(e);
    }
  }
  const failedJobs = jobs.filter((j) => j.status === "failed").length;
  // งานที่ล้มเหลว + งานที่รอลองใหม่ (backoff) กด "ส่งงานให้ POS ใหม่" ให้ส่งทันทีได้ทั้งคู่
  const retryableJobs = jobs.filter((j) => j.status === "failed" || j.status === "pending").length;
  const sub = t.subscriptions[0];
  const plan = getPlan(sub?.planCode);
  const pr = t.profile;
  const a = t.profile.address;
  const payments = t.subscriptions.flatMap((s) => s.payments);
  const card = "rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200";

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Link href="/admin/tenants" className="text-sm font-bold text-slate-500 hover:text-slate-800">← ร้านค้าทั้งหมด</Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">{t.name}</h1>
        <TenantStatusBadge status={t.status} />
        <a href={shopOrigin(t.slug, host)} target="_blank" className="font-mono text-sm text-emerald-700 hover:underline">{t.slug}</a>
      </div>

      <section className={`${card} mt-6`}>
        <h2 className="font-extrabold">คำสั่ง</h2>
        <p className="mb-3 text-xs text-slate-500">คุณเข้าสู่ระบบเป็น {ROLE_LABEL[admin.role]}</p>
        <TenantActions
          tenantId={t.id}
          status={t.status}
          hasPeriod={Boolean(sub?.currentPeriodEnd)}
          notes={t.notes ?? ""}
          retryableJobs={retryableJobs}
          allowed={{
            suspend: can(admin.role, "tenant.suspend"),
            resume: can(admin.role, "tenant.resume"),
            extend: can(admin.role, "tenant.extend"),
            note: can(admin.role, "tenant.note"),
            retry: can(admin.role, "tenant.retry"),
          }}
        />
        {t.notes && (
          <p className="mt-4 whitespace-pre-wrap rounded-xl bg-amber-50 p-3 text-sm text-amber-900">📝 {t.notes}</p>
        )}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="mb-2 font-extrabold">แพ็กเกจ</h2>
          <Row k="แพ็กเกจ" v={`${plan?.name ?? sub?.planCode ?? "-"} · ${sub?.billingCycle === "YEARLY" ? "รายปี" : "รายเดือน"}`} />
          <Row k="สถานะ subscription" v={sub ? <StatusBadge status={sub.status} /> : "-"} />
          <Row k="รอบปัจจุบัน" v={sub?.currentPeriodStart ? `${fmt(sub.currentPeriodStart)} – ${fmt(sub.currentPeriodEnd)}` : "-"} />
          <Row k="ช่องทางจ่าย" v={sub?.paymentMethod === "PROMPTPAY" ? "พร้อมเพย์ (จ่ายเอง)" : t.owner.providerCustomerId ? "บัตร (ตัดอัตโนมัติ)" : "บัตร (ยังไม่มีบัตรที่บันทึก)"} />
          <Row k="ราคาต่อรอบ (ล็อกไว้)" v={sub?.price != null ? formatBaht(baht(sub.price)) : "-"} />
          {sub?.nextPlanCode || sub?.nextBillingCycle ? (
            <Row k="รอบถัดไป" v={`${sub.nextPlanCode ?? sub.planCode} · ${(sub.nextBillingCycle ?? sub.billingCycle) === "YEARLY" ? "รายปี" : "รายเดือน"}`} />
          ) : null}
          {sub?.cancelAtPeriodEnd && <Row k="ยกเลิก" v={<span className="text-rose-600">ยกเลิกเมื่อสิ้นรอบ</span>} />}
          {sub && sub.failedAttempts > 0 && <Row k="ตัดบัตรไม่ผ่าน" v={`${sub.failedAttempts} ครั้ง`} />}
          {t.suspendReason && <Row k="เหตุที่ระงับ" v={t.suspendReason === "billing" ? "ค้างชำระเกินกำหนด (จ่ายแล้วเปิดเอง)" : "ทีมงานระงับ"} />}
          <Row k="สิทธิ์สาขา / พนักงาน / สินค้า" v={plan ? `${plan.quota.branches ?? "∞"} / ${plan.quota.employees ?? "∞"} / ${plan.quota.products ?? "∞"}` : "-"} />
          <Row k="เปิดใช้เมื่อ" v={fmt(t.provisionedAt)} />
          <Row k="สมัครเมื่อ" v={fmt(t.createdAt)} />
        </section>

        <section className={card}>
          <h2 className="mb-2 font-extrabold">เจ้าของ</h2>
          <Row k="ชื่อ" v={t.owner.name} />
          <Row k="อีเมล" v={t.owner.email} />
          <Row k="เบอร์" v={t.owner.phone} />
          <h2 className="mb-2 mt-6 font-extrabold">ข้อมูลร้าน</h2>
          <Row k="ประเภท" v={pr.shopType} />
          <Row k="เบอร์ร้าน" v={pr.phone} />
          <Row k="ที่อยู่" v={`${a.line1} ${a.subdistrict} ${a.district} ${a.province} ${a.postcode}`} />
          <Row k="สาขาแรก" v={pr.firstBranchName} />
          <Row k="พร้อมเพย์" v={pr.promptPayId} />
          <Row k="VAT" v={pr.vatRegistered ? `จด VAT ${pr.vatRate}% (${pr.vatMode === "included" ? "รวมในราคา" : "แยก"})` : "ไม่ได้จด"} />
          <Row k="ใบกำกับภาษีค่าเช่า" v={pr.wantsTaxInvoice ? "ต้องการ" : "ไม่ต้องการ"} />
          <Row k="ผู้เสียภาษี" v={pr.taxpayerName ? `${pr.taxpayerName} · ${pr.taxId ?? ""} · สาขา ${pr.rdBranchCode ?? ""}` : null} />
        </section>
      </div>

      <section className={`${card} mt-6`}>
        <h2 className="mb-3 font-extrabold">การชำระเงิน</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr><th className="py-2">เวลา</th><th>ประเภท</th><th>ยอด</th><th>ช่องทาง</th><th>สถานะ</th><th>charge</th><th>เอกสาร</th><th>หมายเหตุ</th><th></th></tr>
            </thead>
            <tbody>
              {payments.length === 0 && <tr><td colSpan={9} className="py-4 text-center text-slate-400">ยังไม่มี</td></tr>}
              {payments.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-2 text-xs">{fmt(p.createdAt)}</td>
                  <td className="text-xs">{KIND_LABEL[p.kind] ?? p.kind}</td>
                  <td>
                    {formatBaht(baht(p.amount))}
                    {p.refundedAmount > 0 && <span className="block text-xs font-bold text-rose-600">คืน {formatBaht(baht(p.refundedAmount))}</span>}
                  </td>
                  <td>{p.method === "CARD" ? "บัตร" : "พร้อมเพย์"}</td>
                  <td><StatusBadge status={p.status} /></td>
                  <td className="font-mono text-xs">{p.providerChargeId?.startsWith("pending:") ? "-" : p.providerChargeId ?? "-"}</td>
                  <td className="text-xs">
                    {p.invoices.map((i) => (
                      <Link key={i.id} href={`/admin/invoices/${i.id}`} className={`block font-mono hover:underline ${i.kind === "credit_note" ? "text-rose-600" : "text-emerald-700"}`}>{i.number}</Link>
                    ))}
                  </td>
                  <td className="text-xs text-slate-500">{p.status === "SUCCESSFUL" ? "" : p.failureMessage ?? ""}</td>
                  <td>
                    {p.status === "SUCCESSFUL" && (
                      <RefundButton paymentId={p.id} remaining={p.amount - p.refundedAmount} tenantName={t.name} allowed={can(admin.role, "payment.refund")} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="mb-1 font-extrabold">งานส่งให้ POS</h2>
          <p className="mb-3 text-xs text-slate-500">
            ref ฝั่ง POS: <span className="font-mono">{t.posTenantRef ?? "ยังไม่ได้สร้าง"}</span>
            {failedJobs > 0 && <> · <b className="text-rose-600">มีงานล้มเหลว {failedJobs} งาน กด “ส่งงานให้ POS ใหม่” ด้านบน</b></>}
          </p>
          {jobs.length === 0 && <p className="text-sm text-slate-400">ยังไม่มี</p>}
          <ul className="space-y-2 text-sm">
            {jobs.map((j) => (
              <li key={j.id} className="border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                <div className="flex justify-between gap-3">
                  <span><b>{j.action}</b> · {fmt(j.createdAt)} · ลอง {j.attempts} ครั้ง</span>
                  <StatusBadge status={j.status} />
                </div>
                {j.status === "pending" && j.attempts > 0 && (
                  <p className="text-xs text-slate-500">ลองใหม่ {fmt(j.nextRunAt)}</p>
                )}
                {j.lastError && j.status !== "done" && <p className="break-all text-xs text-rose-600">{j.lastError}</p>}
              </li>
            ))}
          </ul>
        </section>
        <section className={card}>
          <h2 className="mb-2 font-extrabold">การใช้งานในแอป POS</h2>
          {!t.posTenantRef && <p className="text-sm text-slate-400">ร้านยังไม่ถูกสร้างฝั่ง POS</p>}
          {usageError && <p className="break-all text-sm text-rose-600">ดึงข้อมูลจาก POS ไม่ได้: {usageError}</p>}
          {usage && (
            <>
              <Row k="สาขาที่ใช้งาน" v={`${usage.activeBranches} / ${plan?.limits.branches ?? "ไม่จำกัด"}`} />
              <Row k="พนักงาน" v={`${usage.employees} / ${plan?.limits.employees ?? "ไม่จำกัด"}`} />
              <Row k="สินค้า" v={`${usage.products} / ${plan?.limits.products ?? "ไม่จำกัด"}`} />
            </>
          )}
        </section>
        <section className={card}>
          <h2 className="mb-1 font-extrabold">อีเมลถึงเจ้าของร้าน</h2>
          <p className="mb-3 text-xs text-slate-500">MAIL_DRIVER=log: ยังไม่ส่งจริง เก็บไว้ตรงนี้</p>
          {emails.length === 0 && <p className="text-sm text-slate-400">ยังไม่มี</p>}
          <ul className="space-y-2 text-sm">
            {emails.map((m) => (
              <li key={m.id} className="border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                <details>
                  <summary className="cursor-pointer"><b>{m.subject}</b> <span className="text-xs text-slate-500">· {m.kind} · {fmt(m.createdAt)}</span></summary>
                  <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{m.body}</p>
                </details>
              </li>
            ))}
          </ul>
        </section>
        <section className={card}>
          <h2 className="mb-3 font-extrabold">บันทึกการกระทำของทีมงาน</h2>
          {logs.length === 0 && <p className="text-sm text-slate-400">ยังไม่มี</p>}
          <ul className="space-y-3 text-sm">
            {logs.map((l) => (
              <li key={l.id} className="border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                <p><b>{l.action}</b> โดย {l.admin.name} ({ROLE_LABEL[l.admin.role]}) · <span className="text-xs text-slate-500">{fmt(l.createdAt)}</span></p>
                <p className="text-slate-600">เหตุผล: {l.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
