import Link from "next/link";
import { prisma } from "@/lib/server/prisma";
import { requireAdminPage, ROLE_LABEL } from "@/lib/server/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "บันทึกการกระทำ | หลังบ้าน SabaiPOS" };

const fmt = (d: Date) => d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "medium" });
const json = (v: unknown) => (v == null ? "-" : JSON.stringify(v));

/** ดูอย่างเดียว ไม่มีปุ่มลบ (ทุก role) */
export default async function AdminAuditPage() {
  await requireAdminPage();
  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { admin: { select: { name: true, email: true, role: true } } },
  });
  const tenantIds = Array.from(new Set(logs.filter((l) => l.targetType === "tenant").map((l) => l.targetId)));
  const tenants = await prisma.tenant.findMany({ where: { id: { in: tenantIds } }, select: { id: true, slug: true } });
  const slugOf = (id: string) => tenants.find((t) => t.id === id)?.slug;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight">บันทึกการกระทำ</h1>
      <p className="text-sm text-slate-500">ใครทำอะไร กับร้านไหน เมื่อไหร่ พร้อมค่าก่อน/หลัง (200 รายการล่าสุด)</p>
      <div className="mt-4 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr><th className="p-3">เวลา</th><th className="p-3">ใคร</th><th className="p-3">การกระทำ</th><th className="p-3">เป้าหมาย</th><th className="p-3">เหตุผล</th><th className="p-3">ก่อน → หลัง</th></tr>
          </thead>
          <tbody>
            {logs.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-400">ยังไม่มี</td></tr>}
            {logs.map((l) => (
              <tr key={l.id} className="border-t border-slate-100 align-top">
                <td className="p-3 text-xs">{fmt(l.createdAt)}</td>
                <td className="p-3">{l.admin.name}<br /><span className="text-xs text-slate-400">{ROLE_LABEL[l.admin.role]}</span></td>
                <td className="p-3 font-mono text-xs">{l.action}</td>
                <td className="p-3">
                  {l.targetType === "tenant" ? (
                    <Link href={`/admin/tenants/${l.targetId}`} className="font-mono text-xs text-emerald-700 hover:underline">{slugOf(l.targetId) ?? l.targetId}</Link>
                  ) : (
                    <span className="font-mono text-xs">{l.targetType}:{l.targetId}</span>
                  )}
                </td>
                <td className="p-3">{l.reason}</td>
                <td className="max-w-[280px] break-all p-3 font-mono text-[11px] text-slate-500">{json(l.before)} → {json(l.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
