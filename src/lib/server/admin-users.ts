import crypto from "node:crypto";
import type { AdminRole, AdminUser } from "@prisma/client";
import { prisma } from "./prisma";
import { audit, can } from "./admin";
import { hashPassword, verifyPassword } from "./password";
import { ActionError } from "./tenant-actions";
import { CLEAR_2FA } from "./admin-2fa";

const ROLES: AdminRole[] = ["SUPER", "SUPPORT", "VIEWER"];
const tempPassword = () => crypto.randomBytes(12).toString("base64url");

function reasonOf(v: unknown) {
  const r = String(v ?? "").trim().slice(0, 500);
  if (r.length < 3) throw new ActionError("กรุณากรอกเหตุผล (อย่างน้อย 3 ตัวอักษร)");
  return r;
}

function requireManage(admin: AdminUser) {
  if (!can(admin.role, "admin.manage")) throw new ActionError("สิทธิ์ของคุณทำรายการนี้ไม่ได้", 403);
}

const pub = (a: AdminUser) => ({ id: a.id, email: a.email, name: a.name, role: a.role, isActive: a.isActive, twoFactor: Boolean(a.totpEnabledAt) });

/** สร้าง admin ใหม่ คืนรหัสผ่านชั่วคราว (แสดงครั้งเดียว ไม่เก็บ plain text) */
export async function createAdmin(admin: AdminUser, input: { email?: unknown; name?: unknown; role?: unknown; reason?: unknown }) {
  requireManage(admin);
  const email = String(input.email ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ActionError("อีเมลไม่ถูกต้อง");
  const role = String(input.role ?? "").toUpperCase() as AdminRole;
  if (!ROLES.includes(role)) throw new ActionError("เลือกสิทธิ์ให้ถูกต้อง");
  const name = String(input.name ?? "").trim().slice(0, 80) || email.split("@")[0];
  const reason = reasonOf(input.reason);
  const password = tempPassword();
  const created = await prisma.$transaction(async (tx) => {
    if (await tx.adminUser.findUnique({ where: { email } })) throw new ActionError("มี admin อีเมลนี้แล้ว", 409);
    const a = await tx.adminUser.create({ data: { email, name, role, passwordHash: hashPassword(password) } });
    await audit(tx, { adminId: admin.id, action: "admin.create", targetType: "admin", targetId: a.id, reason, after: pub(a) });
    return a;
  });
  return { admin: pub(created), tempPassword: password };
}

export type AdminUserAction = "role" | "deactivate" | "activate" | "reset_password" | "reset_2fa";

/**
 * แก้ admin คนอื่น: เปลี่ยนสิทธิ์ ปิด/เปิด รีเซ็ตรหัสผ่าน
 * กัน: ปิด/ลดสิทธิ์ตัวเอง และทำให้ไม่เหลือ SUPER ที่เปิดใช้งานอยู่
 * ปิดใช้งาน/รีเซ็ต/เปลี่ยนสิทธิ์ = ตัด session เดิมของคนนั้นทั้งหมด (ต้อง login ใหม่)
 */
export async function updateAdmin(
  admin: AdminUser,
  targetId: string,
  input: { action?: unknown; role?: unknown; reason?: unknown }
) {
  requireManage(admin);
  if (!/^[a-f0-9]{24}$/.test(targetId)) throw new ActionError("ไม่พบ admin", 404);
  const action = String(input.action ?? "") as AdminUserAction;
  if (!["role", "deactivate", "activate", "reset_password", "reset_2fa"].includes(action)) throw new ActionError("ไม่รู้จักคำสั่งนี้");
  const reason = reasonOf(input.reason);
  const self = targetId === admin.id;
  if (self && action !== "reset_password") throw new ActionError("แก้สิทธิ์ ปิดบัญชี หรือรีเซ็ต 2FA ของตัวเองไม่ได้ ให้ Super admin คนอื่นทำ");

  let password: string | null = null;
  const result = await prisma
    .$transaction(async (tx) => {
    const t = await tx.adminUser.findUnique({ where: { id: targetId } });
    if (!t) throw new ActionError("ไม่พบ admin", 404);
    const data: { role?: AdminRole; isActive?: boolean; passwordHash?: string } & Partial<typeof CLEAR_2FA> = {};
    if (action === "role") {
      const role = String(input.role ?? "").toUpperCase() as AdminRole;
      if (!ROLES.includes(role)) throw new ActionError("เลือกสิทธิ์ให้ถูกต้อง");
      if (role === t.role) throw new ActionError("สิทธิ์เดิมอยู่แล้ว");
      data.role = role;
    } else if (action === "deactivate") {
      if (!t.isActive) throw new ActionError("ปิดใช้งานอยู่แล้ว");
      data.isActive = false;
    } else if (action === "activate") {
      if (t.isActive) throw new ActionError("เปิดใช้งานอยู่แล้ว");
      data.isActive = true;
    } else if (action === "reset_2fa") {
      if (!t.totpEnabledAt && !t.totpPendingSecret) throw new ActionError("คนนี้ยังไม่ได้เปิด 2FA");
      Object.assign(data, CLEAR_2FA);
    } else {
      password = tempPassword();
      data.passwordHash = hashPassword(password);
    }
    const losesSuper = t.role === "SUPER" && t.isActive && ((data.role && data.role !== "SUPER") || data.isActive === false);
    if (losesSuper) {
      // เขียนเอกสารกลางก่อนนับ: สอง transaction ที่ลด SUPER พร้อมกันจะชนกัน (write conflict) ทำให้ผ่านได้ทีละคน
      await tx.counter.upsert({ where: { id: "admin-super-guard" }, create: { id: "admin-super-guard", value: 1 }, update: { value: { increment: 1 } } });
      const supers = await tx.adminUser.count({ where: { role: "SUPER", isActive: true } });
      if (supers <= 1) throw new ActionError("ต้องเหลือ Super admin ที่ใช้งานได้อย่างน้อย 1 คน");
    }
    const after = await tx.adminUser.update({ where: { id: t.id }, data });
    // ตัด session เดิม (รีเซ็ตรหัสตัวเอง: ตัดทุก session ยกเว้นไม่มีทางรู้ token ปัจจุบันที่นี่ จึงตัดหมด ต้อง login ใหม่)
    if (action !== "activate") await tx.session.deleteMany({ where: { adminId: t.id } });
    await audit(tx, {
      adminId: admin.id,
      action: `admin.${action}`,
      targetType: "admin",
      targetId: t.id,
      reason,
      before: pub(t),
      after: { ...pub(after), ...(action === "reset_password" ? { passwordReset: true } : {}) },
    });
    return pub(after);
  })
    .catch((e: unknown) => {
      if (e instanceof ActionError) throw e;
      const code = (e as { code?: string })?.code;
      // P2034 = write conflict / deadlock: มีคนแก้ admin พร้อมกัน
      if (code === "P2034" || /write ?conflict/i.test(String((e as Error)?.message)))
        throw new ActionError("มีการแก้ไขทีมงานพร้อมกัน กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง", 409);
      throw e;
    });
  return { admin: result, tempPassword: password, loggedOut: self && action === "reset_password" };
}

/** admin ทุกคนเปลี่ยนรหัสผ่านตัวเองได้ (ต้องใส่รหัสเดิม) */
export async function changeOwnPassword(admin: AdminUser, input: { current?: unknown; next?: unknown }) {
  const current = String(input.current ?? "");
  const next = String(input.next ?? "");
  if (!verifyPassword(current, admin.passwordHash)) throw new ActionError("รหัสผ่านเดิมไม่ถูกต้อง");
  if (next.length < 10 || next.length > 200) throw new ActionError("รหัสผ่านใหม่ต้องยาว 10 ตัวอักษรขึ้นไป");
  if (next === current) throw new ActionError("รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม");
  await prisma.$transaction(async (tx) => {
    await tx.adminUser.update({ where: { id: admin.id }, data: { passwordHash: hashPassword(next) } });
    await tx.session.deleteMany({ where: { adminId: admin.id } });
    await audit(tx, { adminId: admin.id, action: "admin.change_own_password", targetType: "admin", targetId: admin.id, reason: "เปลี่ยนรหัสผ่านตัวเอง" });
  });
}
