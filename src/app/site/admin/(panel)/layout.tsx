import Link from "next/link";
import { can, requireAdminPage, ROLE_LABEL } from "@/lib/server/admin";
import PostButton from "@/components/saas/PostButton";

export const dynamic = "force-dynamic";

const NAV = [
  { href: "/admin", label: "ภาพรวม" },
  { href: "/admin/tenants", label: "ร้านค้า" },
  { href: "/admin/payments", label: "การชำระเงิน" },
  { href: "/admin/webhooks", label: "Webhook" },
  { href: "/admin/plans", label: "แพ็กเกจ" },
  { href: "/admin/admins", label: "ทีมงาน", perm: "admin.manage" as const },
  { href: "/admin/audit", label: "บันทึกการกระทำ" },
  { href: "/admin/system", label: "สถานะระบบ", perm: "system.manage" as const },
];

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdminPage({ allowWithout2fa: true });
  return (
    <div className="bg-slate-50/50 print:bg-white">
      <div className="border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <nav className="flex flex-wrap gap-1 text-sm font-bold">
            {NAV.filter((n) => !n.perm || can(admin.role, n.perm)).map((n) => (
              <Link key={n.href} href={n.href} className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-slate-500">
              <Link href="/admin/me" className="hover:underline">{admin.name}</Link> · <b className="text-slate-700">{ROLE_LABEL[admin.role]}</b>
            </span>
            <PostButton
              endpoint="/api/admin/logout"
              redirectTo="/admin/login"
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              ออกจากระบบ
            </PostButton>
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}
