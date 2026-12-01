import { requireAdminPage, ROLE_LABEL } from "@/lib/server/admin";
import { has2fa, twoFactorRequired } from "@/lib/server/admin-2fa-policy";
import ChangePasswordForm from "@/components/admin/ChangePasswordForm";
import TwoFactorPanel from "@/components/admin/TwoFactorPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "บัญชีของฉัน | หลังบ้าน SabaiPOS" };

export default async function AdminMePage(props: { searchParams: Promise<{ setup2fa?: string }> }) {
  const { setup2fa } = await props.searchParams;
  const admin = await requireAdminPage({ allowWithout2fa: true });
  const enabled = has2fa(admin);
  const required = twoFactorRequired();
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight">บัญชีของฉัน</h1>
      <p className="text-sm text-slate-500">{admin.name} · {admin.email} · {ROLE_LABEL[admin.role]}</p>
      {required && !enabled && (
        <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-700 ring-1 ring-rose-200">
          {setup2fa ? "ก่อนใช้งานหลังบ้าน " : ""}ระบบบังคับให้เปิดยืนยันตัวตน 2 ชั้น (2FA) ด้านล่าง
        </p>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="mb-3 font-extrabold">ยืนยันตัวตน 2 ชั้น (2FA)</h2>
          <TwoFactorPanel enabled={enabled} required={required} recoveryLeft={admin.recoveryCodes?.length ?? 0} />
        </section>
        <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="mb-3 font-extrabold">เปลี่ยนรหัสผ่าน</h2>
          <ChangePasswordForm />
        </section>
      </div>
    </main>
  );
}
