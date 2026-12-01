import { notFound } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { can, requireAdminPage } from "@/lib/server/admin";
import AdminUsersManager, { type AdminRow } from "@/components/admin/AdminUsersManager";

export const dynamic = "force-dynamic";
export const metadata = { title: "ทีมงาน | หลังบ้าน SabaiPOS" };

/** เฉพาะ Super admin */
export default async function AdminAdminsPage() {
  const admin = await requireAdminPage();
  if (!can(admin.role, "admin.manage")) notFound();
  const admins = await prisma.adminUser.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "asc" }] });
  const lastSessions = await prisma.session.findMany({
    where: { adminId: { in: admins.map((a) => a.id) } },
    orderBy: { createdAt: "desc" },
    select: { adminId: true, createdAt: true },
    take: 500,
  });
  const rows: AdminRow[] = admins.map((a) => ({
    id: a.id,
    email: a.email,
    name: a.name,
    role: a.role,
    isActive: a.isActive,
    twoFactor: Boolean(a.totpEnabledAt && a.totpSecret),
    createdAt: a.createdAt.toISOString(),
    lastLoginAt: lastSessions.find((s) => s.adminId === a.id)?.createdAt.toISOString() ?? null,
  }));
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight">ทีมงานหลังบ้าน</h1>
      <p className="text-sm text-slate-500">
        Super admin ทำได้ทุกอย่าง · Support ดู/ระงับ/เปิดร้าน ขยายวัน เล่น webhook ซ้ำ · Viewer ดูอย่างเดียว ·
        ต้องเหลือ Super admin อย่างน้อย 1 คนเสมอ
      </p>
      <AdminUsersManager rows={rows} meId={admin.id} />
    </main>
  );
}
