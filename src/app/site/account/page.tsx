import Link from "next/link";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { prisma } from "@/lib/server/prisma";
import { getOwnerSession } from "@/lib/server/session";
import { formatBaht, getPlan } from "@/lib/saas/plans";
import { shopOrigin } from "@/lib/saas/hosts";
import { baht } from "@/lib/server/billing";
import EnterShopButton from "@/components/saas/EnterShopButton";
import PostButton from "@/components/saas/PostButton";
import { TenantStatusBadge } from "@/components/admin/StatusBadge";

export const dynamic = "force-dynamic";
export const metadata = { title: "บัญชีของฉัน | SabaiPOS" };

const fmtDate = (d: Date | null | undefined) =>
  d ? d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium" }) : "-";

const DAY = 24 * 60 * 60 * 1000;
type T = { status: string; suspendReason: string | null };
type S = { status: string; currentPeriodEnd: Date | null; cancelAtPeriodEnd: boolean; nextPlanCode: string | null; nextBillingCycle: string | null; paymentMethod: string };

/** มีบิลให้จ่ายตอนนี้ไหม (ค้าง / ถูกระงับเพราะค้าง / ใกล้หมดและไม่ได้ตัดบัตรอัตโนมัติ) */
function isDue(t: T, s: S) {
  if (s.status === "PAST_DUE" || (t.status === "SUSPENDED" && t.suspendReason === "billing")) return true;
  const soon = s.currentPeriodEnd && s.currentPeriodEnd.getTime() - Date.now() < 7 * DAY;
  return Boolean(soon && !s.cancelAtPeriodEnd && s.paymentMethod === "PROMPTPAY");
}

function billingNote(t: T, s: S) {
  if (s.status === "PAST_DUE") return "ค้างชำระ กรุณาชำระก่อนร้านถูกระงับ";
  if (s.cancelAtPeriodEnd) return `ตั้งยกเลิกไว้ ร้านจะหยุดใช้งาน ${fmtDate(s.currentPeriodEnd)}`;
  if (s.nextPlanCode || s.nextBillingCycle) return `ตั้งเปลี่ยนแพ็กเกจไว้ มีผลรอบถัดไป (${fmtDate(s.currentPeriodEnd)})`;
  return null;
}

/** หน้าบัญชีเจ้าของ: เข้าร้าน / จ่ายต่อ / จ่ายบิล / จัดการแพ็กเกจ / ใบเสร็จ */
export default async function AccountPage() {
  const owner = await getOwnerSession();
  if (!owner) redirect("/login");
  const host = (await headers()).get("host");
  const tenants = await prisma.tenant.findMany({
    where: { ownerId: owner.id },
    orderBy: { createdAt: "asc" },
    include: {
      subscriptions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          payments: {
            where: { status: { in: ["SUCCESSFUL", "REFUNDED"] } },
            orderBy: { paidAt: "desc" },
            take: 5,
            include: { invoices: { where: { status: "issued" }, select: { id: true, number: true, kind: true }, orderBy: { issuedAt: "asc" } } },
          },
        },
      },
    },
  });

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-emerald-600">บัญชีของฉัน</p>
          <h1 className="text-3xl font-extrabold tracking-tight">สวัสดี {owner.name}</h1>
          <p className="text-sm text-slate-500">{owner.email}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/signup" className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">
            เปิดร้านเพิ่ม
          </Link>
          <PostButton
            endpoint="/api/auth/logout"
            redirectTo="/login"
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
          >
            ออกจากระบบ
          </PostButton>
        </div>
      </div>

      <div className="mt-8 space-y-4">
        {tenants.length === 0 && (
          <p className="rounded-2xl bg-slate-50 p-6 text-center text-slate-500">ยังไม่มีร้าน</p>
        )}
        {tenants.map((t) => {
          const sub = t.subscriptions[0];
          const plan = getPlan(sub?.planCode);
          const canEnter = t.status === "ACTIVE" || t.status === "PAST_DUE";
          return (
            <section key={t.id} className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-extrabold">{t.name}</h2>
                    <TenantStatusBadge status={t.status} />
                  </div>
                  <p className="font-mono text-sm text-emerald-700">{shopOrigin(t.slug, host).replace(/^https?:\/\//, "")}</p>
                  <p className="mt-2 text-sm text-slate-600">
                    แพ็กเกจ {plan?.name ?? sub?.planCode ?? "-"} · {sub?.billingCycle === "YEARLY" ? "รายปี" : "รายเดือน"}
                    {sub?.currentPeriodEnd && <> · ใช้ได้ถึง {fmtDate(sub.currentPeriodEnd)}</>}
                  </p>
                  {sub && billingNote(t, sub) && <p className="mt-1 text-sm font-semibold text-amber-700">{billingNote(t, sub)}</p>}
                  {sub && (sub.status === "ACTIVE" || sub.status === "PAST_DUE") && (
                    <div className="mt-3 flex flex-wrap gap-2 text-sm">
                      {isDue(t, sub) && (
                        <Link href={`/account/pay/${t.id}`} className="rounded-xl bg-amber-500 px-3 py-1.5 font-bold text-white hover:bg-amber-600">
                          {sub.status === "PAST_DUE" ? "ชำระบิลค้าง" : "ต่ออายุล่วงหน้า"}
                        </Link>
                      )}
                      <Link href={`/account/plan/${t.id}`} className="rounded-xl border border-slate-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50">
                        จัดการแพ็กเกจ
                      </Link>
                    </div>
                  )}
                </div>
                {t.status === "PENDING_PAYMENT" ? (
                  <EnterShopButton tenantId={t.id} label="ชำระเงินต่อ" />
                ) : canEnter ? (
                  <EnterShopButton tenantId={t.id} label="เข้าร้าน" />
                ) : t.status === "PROVISIONING" ? (
                  <p className="max-w-[220px] text-right text-xs text-amber-700">
                    ชำระเงินแล้ว กำลังเตรียมร้าน รีเฟรชหน้านี้อีกครั้งในอีกสักครู่
                  </p>
                ) : t.status === "SUSPENDED" && t.suspendReason === "billing" ? (
                  <Link href={`/account/pay/${t.id}`} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700">
                    ร้านถูกระงับเพราะค้างชำระ · จ่ายเพื่อเปิดร้าน
                  </Link>
                ) : t.status === "CANCELED" ? (
                  <p className="max-w-[220px] text-right text-xs text-slate-500">ร้านนี้สิ้นสุดการใช้งานแล้ว</p>
                ) : (
                  <p className="max-w-[220px] text-right text-xs text-slate-500">
                    ร้านนี้ถูกระงับการใช้งาน กรุณาติดต่อทีมงาน
                  </p>
                )}
              </div>
              {sub && sub.payments.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="text-xs font-bold text-slate-500">การชำระล่าสุด</p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {sub.payments.map((p) => (
                      <li key={p.id} className="flex justify-between">
                        <span>{fmtDate(p.paidAt)} · {p.method === "CARD" ? "บัตร" : "พร้อมเพย์"}</span>
                        <span className="flex gap-3">
                          {p.invoices.map((i) => (
                            <Link key={i.id} href={`/account/invoices/${i.id}`} className={`font-mono text-xs hover:underline ${i.kind === "credit_note" ? "text-rose-600" : "text-emerald-700"}`}>
                              {i.number}
                            </Link>
                          ))}
                          <span className="font-semibold">
                            {formatBaht(baht(p.amount))}
                            {p.refundedAmount > 0 && <span className="ml-1 text-xs text-rose-600">(คืน {formatBaht(baht(p.refundedAmount))})</span>}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}
