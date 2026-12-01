import { redirect } from "next/navigation";
import { NextRequest, NextResponse } from "next/server";
import type { AdminRole, AdminUser, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getAdminSession } from "./session";
import { isSameOrigin } from "./auth";
import { needs2faSetup } from "./admin-2fa-policy";

/**
 * สิทธิ์ admin 3 ระดับ (ตามแผน):
 *   SUPER   ทำได้ทุกอย่าง รวมคืนเงิน แก้แพลน จัดการ admin
 *   SUPPORT ดูทุกอย่าง ระงับ/เปิดร้าน ขยายวัน retry provision เล่น webhook ซ้ำ เขียนโน้ต
 *   VIEWER  ดูอย่างเดียว
 */
export type Permission =
  | "view"
  | "tenant.suspend"
  | "tenant.resume"
  | "tenant.extend"
  | "tenant.note"
  | "tenant.retry"
  | "webhook.replay"
  | "payment.refund"
  | "plan.update"
  | "admin.manage"
  | "system.manage"
  | "demo.reset";

const SUPPORT_PERMS: Permission[] = ["view", "tenant.suspend", "tenant.resume", "tenant.extend", "tenant.note", "tenant.retry", "webhook.replay"];
const ROLE_PERMS: Record<AdminRole, Permission[] | "all"> = {
  SUPER: "all",
  SUPPORT: SUPPORT_PERMS,
  VIEWER: ["view"],
};

export function can(role: AdminRole, perm: Permission): boolean {
  const p = ROLE_PERMS[role];
  return p === "all" || p.includes(perm);
}

export const ROLE_LABEL: Record<AdminRole, string> = {
  SUPER: "Super admin",
  SUPPORT: "Support",
  VIEWER: "Viewer",
};

/**
 * ใช้ในหน้า server component: ไม่มี session ไป /admin/login
 * ระบบบังคับ 2FA แต่ยังไม่ได้ตั้ง: ส่งไปหน้า /admin/me ก่อน (ยกเว้นหน้าที่ส่ง allowWithout2fa)
 */
export async function requireAdminPage(opts: { allowWithout2fa?: boolean } = {}): Promise<AdminUser> {
  const admin = await getAdminSession();
  if (!admin) redirect("/admin/login");
  if (!opts.allowWithout2fa && needs2faSetup(admin)) redirect("/admin/me?setup2fa=1");
  return admin;
}

/** ใช้ใน API route: คืน admin หรือ response 401/403 */
export async function requireAdminApi(
  req: NextRequest,
  perm: Permission,
  opts: { allowWithout2fa?: boolean } = {}
): Promise<{ admin: AdminUser; error?: never } | { admin?: never; error: NextResponse }> {
  if (req.method !== "GET" && !isSameOrigin(req.headers)) {
    return { error: NextResponse.json({ error: "origin ไม่ถูกต้อง" }, { status: 403 }) };
  }
  const admin = await getAdminSession();
  if (!admin) return { error: NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 }) };
  if (!opts.allowWithout2fa && needs2faSetup(admin))
    return { error: NextResponse.json({ error: "ต้องเปิดยืนยันตัวตน 2 ชั้น (2FA) ที่หน้า บัญชีของฉัน ก่อน", code: "2fa_required" }, { status: 403 }) };
  if (!can(admin.role, perm)) {
    return { error: NextResponse.json({ error: "สิทธิ์ของคุณทำรายการนี้ไม่ได้" }, { status: 403 }) };
  }
  return { admin };
}

type Tx = Prisma.TransactionClient | typeof prisma;

/** บันทึกการกระทำของ admin (ลบไม่ได้จากหน้าเว็บ) */
export function audit(
  tx: Tx,
  entry: {
    adminId: string;
    action: string;
    targetType: string;
    targetId: string;
    reason: string;
    before?: unknown;
    after?: unknown;
  }
) {
  return tx.auditLog.create({
    data: {
      adminId: entry.adminId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      reason: entry.reason,
      before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
