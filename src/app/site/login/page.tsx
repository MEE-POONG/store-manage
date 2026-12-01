import Link from "next/link";
import { redirect } from "next/navigation";
import { getOwnerSession } from "@/lib/server/session";
import EmailLoginForm from "@/components/saas/EmailLoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "เข้าสู่ระบบ | SabaiPOS" };

export default async function OwnerLoginPage() {
  if (await getOwnerSession()) redirect("/account");
  return (
    <EmailLoginForm
      title="เข้าสู่ระบบเจ้าของร้าน"
      subtitle="ดูร้านทั้งหมดของคุณ แพ็กเกจ และบิล"
      endpoint="/api/auth/login"
      redirectTo="/account"
      footer={
        <>
          <Link href="/forgot-password" className="font-bold text-slate-600 hover:underline">
            ลืมรหัสผ่าน?
          </Link>
          <span className="mx-2 text-slate-300">·</span>
          ยังไม่มีร้าน?{" "}
          <Link href="/signup" className="font-bold text-emerald-700 hover:underline">
            เปิดร้านใหม่
          </Link>
        </>
      }
    />
  );
}
