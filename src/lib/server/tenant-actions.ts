import type { AdminUser, TenantStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { audit, can, type Permission } from "./admin";
import { enqueueJob, kickProvisioning, retryFailedJobs } from "./provisioning";

export type TenantAction = "suspend" | "resume" | "extend" | "note" | "retry";

export const ACTION_PERM: Record<TenantAction, Permission> = {
  suspend: "tenant.suspend",
  resume: "tenant.resume",
  extend: "tenant.extend",
  note: "tenant.note",
  retry: "tenant.retry",
};

export class ActionError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * คำสั่ง admin กับร้าน: ต้องมีเหตุผลเสมอ และบันทึก AuditLog ใน transaction เดียวกับการเปลี่ยนข้อมูล
 * คำสั่งที่กระทบ POS (ระงับ/เปิด) สร้าง ProvisioningJob ใน transaction เดียวกัน แล้วปลุกตัวส่งงานหลัง commit
 */
export async function runTenantAction(
  admin: AdminUser,
  tenantId: string,
  input: { action: string; reason?: unknown; days?: unknown; note?: unknown }
) {
  const action = input.action as TenantAction;
  if (!(action in ACTION_PERM)) throw new ActionError("ไม่รู้จักคำสั่งนี้");
  if (!can(admin.role, ACTION_PERM[action])) throw new ActionError("สิทธิ์ของคุณทำรายการนี้ไม่ได้", 403);
  const reason = String(input.reason ?? "").trim().slice(0, 500);
  if (reason.length < 3) throw new ActionError("กรุณากรอกเหตุผล (อย่างน้อย 3 ตัวอักษร)");
  if (!/^[a-f0-9]{24}$/.test(tenantId)) throw new ActionError("ไม่พบร้าน", 404);

  const result = await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      include: { subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    if (!tenant) throw new ActionError("ไม่พบร้าน", 404);
    const sub = tenant.subscriptions[0];
    const log = (before: unknown, after: unknown) =>
      audit(tx, {
        adminId: admin.id,
        action: `tenant.${action}`,
        targetType: "tenant",
        targetId: tenant.id,
        reason,
        before,
        after,
      });
    const job = (a: "suspend" | "resume", payload: { slug: string; reason?: string }) =>
      enqueueJob(tx, tenant.id, a, payload);

    switch (action) {
      case "suspend": {
        const allowed: TenantStatus[] = ["ACTIVE", "PAST_DUE", "PROVISIONING"];
        if (!allowed.includes(tenant.status)) throw new ActionError(`ระงับไม่ได้ เพราะร้านสถานะ ${tenant.status}`);
        await tx.tenant.update({ where: { id: tenant.id }, data: { status: "SUSPENDED", suspendReason: "admin" } });
        await job("suspend", { slug: tenant.slug, reason });
        await log({ status: tenant.status }, { status: "SUSPENDED" });
        return { status: "SUSPENDED" };
      }
      case "resume": {
        if (tenant.status !== "SUSPENDED") throw new ActionError("เปิดได้เฉพาะร้านที่ถูกระงับ");
        const paidUp = sub?.currentPeriodEnd && sub.currentPeriodEnd.getTime() > Date.now();
        // ถูกระงับตอน POS ยังสร้างร้านไม่เสร็จ: กลับไปรอสร้าง (งาน create จะเปิดให้เอง)
        const createPending = !tenant.posTenantRef
          ? await tx.provisioningJob.count({ where: { tenantId: tenant.id, action: "create", status: { not: "done" } } })
          : 0;
        const next: TenantStatus = createPending ? "PROVISIONING" : paidUp ? "ACTIVE" : "PAST_DUE";
        await tx.tenant.update({ where: { id: tenant.id }, data: { status: next, suspendReason: null } });
        await job("resume", { slug: tenant.slug });
        await log({ status: tenant.status }, { status: next });
        return { status: next };
      }
      case "extend": {
        const days = Math.floor(Number(input.days));
        if (!Number.isFinite(days) || days < 1 || days > 90) throw new ActionError("จำนวนวัน 1-90");
        if (!sub?.currentPeriodEnd) throw new ActionError("ร้านนี้ยังไม่มีรอบที่จ่ายแล้ว ขยายวันไม่ได้");
        const base = Math.max(sub.currentPeriodEnd.getTime(), Date.now());
        const newEnd = new Date(base + days * DAY);
        await tx.subscription.update({
          where: { id: sub.id },
          data: { currentPeriodEnd: newEnd, ...(sub.status === "PAST_DUE" ? { status: "ACTIVE" } : {}) },
        });
        let status = tenant.status;
        if (tenant.status === "PAST_DUE") {
          status = "ACTIVE";
          await tx.tenant.update({ where: { id: tenant.id }, data: { status } });
          await job("resume", { slug: tenant.slug });
        }
        await log(
          { currentPeriodEnd: sub.currentPeriodEnd, status: tenant.status },
          { currentPeriodEnd: newEnd, status, days }
        );
        return { currentPeriodEnd: newEnd, status };
      }
      case "retry": {
        const r = await retryFailedJobs(tx, tenant.id);
        if (r.count === 0) throw new ActionError("ไม่มีงานส่งให้ POS ที่ล้มเหลวหรือรอส่ง");
        await log({ failedJobs: r.count }, { retried: r.count });
        return { retried: r.count };
      }
      case "note": {
        const note = String(input.note ?? "").trim().slice(0, 2000);
        await tx.tenant.update({ where: { id: tenant.id }, data: { notes: note || null } });
        await log({ notes: tenant.notes }, { notes: note || null });
        return { notes: note || null };
      }
    }
  });
  if (action === "suspend" || action === "resume" || action === "extend" || action === "retry") kickProvisioning();
  return result;
}
