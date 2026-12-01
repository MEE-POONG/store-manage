import type { Prisma, ProvisioningJob } from "@prisma/client";
import { prisma } from "./prisma";
import { posClient, PosError, type PosCreateTenantInput, type PosPlan } from "./pos";

/**
 * Outbox ส่งคำสั่งให้แอป POS (ทีม POS) แบบ retry ได้
 *   1. เขียน ProvisioningJob ใน transaction เดียวกับการเปลี่ยนสถานะร้าน (enqueueJob)
 *   2. หลัง commit ปลุกตัวส่งงานใน process (kickProvisioning) และมี cron /api/cron/provisioning สำรอง
 *   3. ตัวส่งงานจองงานด้วย updateMany แบบมีเงื่อนไข (หลาย instance ก็ไม่ทำซ้ำ)
 *   4. ล้มเหลว: ลองใหม่ตาม BACKOFF_MIN สูงสุด MAX_ATTEMPTS ครั้ง แล้วเป็น failed ให้ admin กด retry
 * งานของร้านเดียวกันทำตามลำดับ: งานหลังรอจนงานก่อนหน้า done (เช่น suspend ต้องรอ create เสร็จ)
 */
export type JobAction = "create" | "update_plan" | "suspend" | "resume" | "cancel";

export const MAX_ATTEMPTS = 10;
const BACKOFF_MIN = [1, 5, 15, 60];
const STALE_RUNNING_MS = 5 * 60 * 1000; // running ค้างเกินนี้ถือว่า process ตาย เอากลับมาทำใหม่
const MIN = 60 * 1000;

export async function enqueueJob(
  tx: Prisma.TransactionClient,
  tenantId: string,
  action: JobAction,
  payload: Prisma.InputJsonValue = {}
) {
  return tx.provisioningJob.create({ data: { tenantId, action, payload } });
}

let running: Promise<unknown> | null = null;
let again = false;

/** ปลุกตัวส่งงานหลัง commit (ไม่รอผล) */
export function kickProvisioning() {
  if (process.env.PROVISIONING_AUTORUN === "0") return;
  setTimeout(() => {
    void runDueJobs().catch((e) => console.warn("[provisioning]", e instanceof Error ? e.message : e));
  }, 50);
}

export interface RunSummary {
  done: number;
  retried: number;
  failed: number;
  skipped: number;
}

/** ทำงานที่ถึงเวลาแล้ว (กันรันซ้อนใน process เดียวกัน) */
export async function runDueJobs(limit = 25): Promise<RunSummary> {
  if (running) {
    again = true;
    await running;
    return { done: 0, retried: 0, failed: 0, skipped: 0 };
  }
  const p = runOnce(limit);
  running = p;
  try {
    const r = await p;
    if (again) {
      again = false;
      const r2 = await runOnce(limit);
      return { done: r.done + r2.done, retried: r.retried + r2.retried, failed: r.failed + r2.failed, skipped: r.skipped + r2.skipped };
    }
    return r;
  } finally {
    running = null;
  }
}

async function runOnce(limit: number): Promise<RunSummary> {
  const sum: RunSummary = { done: 0, retried: 0, failed: 0, skipped: 0 };
  const now = new Date();
  const due = await prisma.provisioningJob.findMany({
    where: {
      OR: [
        { status: "pending", nextRunAt: { lte: now } },
        { status: "running", updatedAt: { lt: new Date(now.getTime() - STALE_RUNNING_MS) } },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  const blocked = new Set<string>(); // ร้านที่งานก่อนหน้ายังไม่จบในรอบนี้
  for (const job of due) {
    if (blocked.has(job.tenantId)) {
      sum.skipped++;
      continue;
    }
    const earlier = await prisma.provisioningJob.count({
      where: { tenantId: job.tenantId, createdAt: { lt: job.createdAt }, status: { in: ["pending", "running", "failed"] } },
    });
    if (earlier > 0) {
      blocked.add(job.tenantId);
      sum.skipped++;
      continue;
    }
    const claimed = await prisma.provisioningJob.updateMany({
      where: { id: job.id, status: job.status, updatedAt: job.updatedAt },
      data: { status: "running", attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue; // instance อื่นจองไปแล้ว
    const attempts = job.attempts + 1;
    try {
      await execute(job);
      await prisma.provisioningJob.update({ where: { id: job.id }, data: { status: "done", lastError: null } });
      sum.done++;
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const retryable = !(e instanceof PosError) || e.retryable;
      const giveUp = !retryable || attempts >= MAX_ATTEMPTS;
      await prisma.provisioningJob.update({
        where: { id: job.id },
        data: giveUp
          ? { status: "failed", lastError: msg }
          : {
              status: "pending",
              lastError: msg,
              nextRunAt: new Date(Date.now() + BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * MIN),
            },
      });
      blocked.add(job.tenantId);
      if (giveUp) sum.failed++;
      else sum.retried++;
      console.warn(`[provisioning] ${job.action} ${job.tenantId} attempt ${attempts}: ${msg}`);
    }
  }
  return sum;
}

async function loadTenant(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { owner: true, subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!tenant) throw new PosError("ไม่พบร้านในฐานข้อมูลเรา", null, false);
  const sub = tenant.subscriptions[0] ?? null;
  const plan = sub ? await prisma.plan.findUnique({ where: { code: sub.planCode } }) : null;
  return { tenant, sub, plan };
}

export function toPosPlan(plan: { code: string; name: string; limits: { branches?: number | null; employees?: number | null; products?: number | null } } | null, fallbackCode = "unknown"): PosPlan {
  return {
    code: plan?.code ?? fallbackCode,
    name: plan?.name ?? fallbackCode,
    limits: {
      branches: plan?.limits.branches ?? null,
      employees: plan?.limits.employees ?? null,
      products: plan?.limits.products ?? null,
    },
  };
}

/** ข้อมูลใช้ตอนรันงาน (ไม่ใช่ตอน enqueue) เพื่อให้ POS ได้ค่าล่าสุดเสมอ */
async function execute(job: ProvisioningJob) {
  const client = posClient();
  const o = { requestId: job.id };
  const payload = (job.payload ?? {}) as { reason?: string };
  const { tenant, sub, plan } = await loadTenant(job.tenantId);
  const periodEnd = sub?.currentPeriodEnd?.toISOString() ?? null;
  const posPlan = toPosPlan(plan, sub?.planCode);

  switch (job.action as JobAction) {
    case "create": {
      const p = tenant.profile;
      const input: PosCreateTenantInput = {
        tenantId: tenant.id,
        slug: tenant.slug,
        name: tenant.name,
        status: "active",
        plan: posPlan,
        currentPeriodEnd: periodEnd,
        owner: { email: tenant.owner.email, name: tenant.owner.name, phone: tenant.owner.phone },
        store: {
          shopType: p.shopType,
          phone: p.phone,
          address: p.address,
          promptPayId: p.promptPayId ?? null,
          vatRegistered: p.vatRegistered,
          taxpayerName: p.taxpayerName ?? null,
          taxId: p.taxId ?? null,
          rdBranchCode: p.rdBranchCode ?? null,
          vatRate: p.vatRate,
          vatMode: p.vatMode,
          receiptFooter: p.receiptFooter ?? null,
        },
        firstBranch: { no: 1, code: "B01", name: p.firstBranchName || "สาขาหลัก" },
        seed: "empty",
      };
      const { posTenantRef } = await client.createTenant(input, o);
      const now = new Date();
      // เปิดร้านเฉพาะตอนยังรอสร้างอยู่ (ถ้า admin ระงับระหว่างนั้น ก็ยังระงับ)
      await prisma.tenant.updateMany({
        where: { id: tenant.id, status: "PROVISIONING" },
        data: { status: "ACTIVE" },
      });
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: { posTenantRef, provisionedAt: tenant.provisionedAt ?? now },
      });
      return;
    }
    case "update_plan":
      return client.updatePlan(tenant.id, { plan: posPlan, currentPeriodEnd: periodEnd }, o);
    case "suspend":
      return client.suspend(tenant.id, { reason: payload.reason || "suspended" }, o);
    case "resume":
      return client.resume(tenant.id, { currentPeriodEnd: periodEnd }, o);
    case "cancel":
      return client.cancel(tenant.id, { reason: payload.reason || "canceled" }, o);
    default:
      throw new PosError(`ไม่รู้จักงาน ${job.action}`, null, false);
  }
}

/** admin กด retry: งานที่ failed ของร้านนี้กลับไปรอทำทันที (นับครั้งใหม่) */
/**
 * ทีมงานกด "ส่งงานให้ POS ใหม่": งานที่ล้มเหลวกลับมารอส่ง (เริ่มนับครั้งใหม่)
 * และงานที่รอลองใหม่ตาม backoff ถูกเลื่อนมาส่งทันที (เดิมกดไม่ได้จนกว่างานจะ failed)
 */
export async function retryFailedJobs(tx: Prisma.TransactionClient, tenantId: string) {
  const now = new Date();
  const failed = await tx.provisioningJob.updateMany({
    where: { tenantId, status: "failed" },
    data: { status: "pending", attempts: 0, nextRunAt: now },
  });
  const waiting = await tx.provisioningJob.updateMany({
    where: { tenantId, status: "pending", nextRunAt: { gt: now } },
    data: { nextRunAt: now },
  });
  return { count: failed.count + waiting.count };
}
