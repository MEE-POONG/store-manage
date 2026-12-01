import { ResetPasswordForm } from "@/components/saas/PasswordResetForms";

export const dynamic = "force-dynamic";
export const metadata = { title: "ตั้งรหัสผ่านใหม่ | SabaiPOS", referrer: "no-referrer" };

export default async function ResetPasswordPage(props: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await props.searchParams;
  return <ResetPasswordForm token={String(token || "").slice(0, 100)} />;
}
