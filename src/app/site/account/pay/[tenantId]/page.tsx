import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getOwnerSession } from "@/lib/server/session";
import { loadOwnedSub, quote } from "@/lib/server/renewals";
import { baht } from "@/lib/server/billing";
import { hasSavedCard, payConfig } from "@/lib/server/pay-config";
import { formatBaht } from "@/lib/saas/plans";
import PayClient from "@/components/saas/PayClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "ชำระบิล | SabaiPOS" };

const fmtDate = (d: Date | null | undefined) => (d ? d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium" }) : "-");

export default async function PayPage(props: {
  params: Promise<{ tenantId: string }>;
  searchParams: Promise<{ upgrade?: string; return?: string }>;
}) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
  const owner = await getOwnerSession();
  if (!owner) redirect("/login");
  const ctx = await loadOwnedSub(owner.id, params.tenantId);
  if (!ctx) notFound();
  const purpose = searchParams.upgrade ? { kind: "upgrade" as const, planCode: searchParams.upgrade } : { kind: "renewal" as const };
  const q = await quote(ctx, purpose);
  const { tenant, sub } = ctx;
  const returned = searchParams.return === "1";

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <Link href="/account" className="text-sm font-bold text-slate-500 hover:text-slate-800">← ร้านของฉัน</Link>
      <h1 className="mt-2 text-2xl font-extrabold tracking-tight">
        {purpose.kind === "upgrade" ? "อัปเกรดแพ็กเกจ" : "ชำระค่าบริการ"} · {tenant.name}
      </h1>
      {"error" in q && !returned ? (
        <p className="mt-6 rounded-2xl bg-slate-50 p-6 text-slate-600">{q.error}</p>
      ) : (
        <>
          {!("error" in q) && (
            <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-sm">
              <p className="flex justify-between"><span>แพ็กเกจ</span><b>{q.planName} · {q.cycle === "YEARLY" ? "รายปี" : "รายเดือน"}</b></p>
              {q.kind === "upgrade" ? (
                <p className="mt-1 text-slate-500">ส่วนต่างตามวันที่เหลือถึง {fmtDate(sub.currentPeriodEnd)} · รอบถัดไป {formatBaht(baht(q.fullPrice))}</p>
              ) : (
                <p className="mt-1 text-slate-500">
                  {sub.status === "PAST_DUE" ? `ครบกำหนดเมื่อ ${fmtDate(sub.currentPeriodEnd)}` : `ต่ออายุรอบถัดจาก ${fmtDate(sub.currentPeriodEnd)}`}
                </p>
              )}
              <p className="mt-2 flex justify-between text-lg"><span>ยอดชำระ</span><b>{formatBaht(baht(q.amount))}</b></p>
            </div>
          )}
          <div className="mt-6">
            <PayClient
              tenantId={tenant.id}
              purpose={purpose.kind}
              planCode={purpose.kind === "upgrade" ? purpose.planCode : undefined}
              amount={"error" in q ? 0 : baht(q.amount)}
              config={payConfig()}
              hasSavedCard={hasSavedCard(ctx.tenant.owner.providerCustomerId)}
              returned={returned}
            />
          </div>
        </>
      )}
    </main>
  );
}
