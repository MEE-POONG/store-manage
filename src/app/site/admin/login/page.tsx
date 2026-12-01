import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/server/session";
import EmailLoginForm from "@/components/saas/EmailLoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "เข้าสู่ระบบหลังบ้าน | SabaiPOS" };

export default async function AdminLoginPage() {
  if (await getAdminSession()) redirect("/admin");
  return (
    <EmailLoginForm
      title="หลังบ้านสำหรับทีมงาน"
      subtitle="เข้าสู่ระบบด้วยบัญชี admin"
      endpoint="/api/admin/login"
      redirectTo="/admin"
    />
  );
}
