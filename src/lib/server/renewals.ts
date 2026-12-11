import { Prisma, type BillingCycle, type PayMethod, type Plan, type Subscription } from "@prisma/client";
import { prisma } from "./prisma";
import { addPeriod } from "./billing";
import { runCharge, refreshPending, ChargeError, type ChargeView } from "./charge";
import { activeProvider, reusableCustomer } from "./providers";
import { enqueueJob, kickProvisioning } from "./provisioning";
import { graceDays } from "./payments";
import { appUrl, mailFmt, sendMail } from "./mail";

/**
 * ต่ออายุรายรอบ + ตามหนี้ (dunning) ตามเอกสารแผน
 *
 *  เหตุการณ์                  บัตร (บันทึกไว้)                  พร้อมเพย์ / ไม่มีบัตร
 *  ก่อนหมด 7 วัน              อีเมลแจ้งจะตัดเงิน                 อีเมลบิล + ลิงก์หน้าจ่าย
 *  ก่อนหมด 3 วัน              อีเมลเตือนใกล้ครบรอบอีกครั้ง        อีเมลเตือนพร้อมลิงก์หน้าจ่าย
 *  ถึงวันหมด                  ตัดบัตรอัตโนมัติ                    ค้างชำระ (PAST_DUE) + อีเมล
 *  ตัดไม่ผ่าน                 PAST_DUE, ลองใหม่วันที่ 1, 3, 5      เตือนทุก 2 วัน
 *  ค้างเกิน BILLING_GRACE_DAYS ระงับร้าน (SUSPENDED, billing) + ส่งงาน suspend ให้ POS
 *  จ่ายหลังระงับ              เปิดร้าน + resume, นับรอบใหม่จากวันจ่าย (ทำใน settlePayment)
 *
 * idempotencyKey ของการตัดอัตโนมัติ = subId:periodStart:autoN ทำให้ cron รันซ้ำก็ไม่ตัดซ้ำ
 * ร้านที่ทีมงานระงับ (suspendReason=admin) ไม่ถูกตัดเงิน/เตือนอัตโนมัติ
 */
const DAY = 24 * 60 * 60 * 1000;
export const NOTICE_DAYS = 7;
export const REMINDER_DAYS = 3; // เตือนอีกครั้งเมื่อเหลือไม่เกิน 3 วัน
const RETRY_OFFSETS_DAYS = [0, 1, 3, 5]; // ครั้งที่ 1 วันหมดอายุ แล้วลองใหม่วันที่ 1, 3, 5
const REMIND_EVERY_DAYS = 2;
const MIN_CHARGE = 2000; // Omise ตัดขั้นต่ำ 20 บาท

const cycleTh = (c: BillingCycle) => (c === "YEARLY" ? "รายปี" : "รายเดือน");
export const planPrice = (p: Pick<Plan, "monthlyPrice" | "yearlyPrice">, c: BillingCycle) => (c === "YEARLY" ? p.yearlyPrice : p.monthlyPrice);

/** แพลน/รอบ/ราคาของรอบถัดไป (รวมการเปลี่ยนที่นัดไว้) */
export async function nextTerm(sub: Subscription) {
  const planCode = sub.nextPlanCode ?? sub.planCode;
  const cycle = sub.nextBillingCycle ?? sub.billingCycle;
  const plan = await prisma.plan.findUnique({ where: { code: planCode } });
  const same = planCode === sub.planCode && cycle === sub.billingCycle;
  const amount = same && sub.price ? sub.price : plan ? planPrice(plan, cycle) : sub.price ?? 0;
  return { planCode, cycle, amount, planName: plan?.name ?? planCode };
}

async function createRenewalPayment(sub: Subscription, kind: "renewal" | "renewal_auto", method: PayMethod, key: string) {
  const term = await nextTerm(sub);
  const start = sub.currentPeriodEnd ?? new Date();
  return prisma.payment.create({
    data: {
      subscriptionId: sub.id,
      provider: activeProvider().name,
      providerChargeId: `pending:${crypto.randomUUID()}`,
      method,
      kind,
      planCode: term.planCode,
      billingCycle: term.cycle,
      amount: term.amount,
      periodStart: start,
      periodEnd: addPeriod(start, term.cycle),
      idempotencyKey: key,
    },
  });
}

// ---------------------------------------------------------------- cron

export interface BillingSummary {
  notices: number;
  charged: number;
  failed: number;
  pastDue: number;
  reminders: number;
  suspended: number;
  canceled: number;
  pending: number;
  errors: string[];
}

export async function runBilling(now = new Date()): Promise<BillingSummary> {
  const sum: BillingSummary = { notices: 0, charged: 0, failed: 0, pastDue: 0, reminders: 0, suspended: 0, canceled: 0, pending: 0, errors: [] };
  const subs = await prisma.subscription.findMany({
    where: {
      status: { in: ["ACTIVE", "PAST_DUE"] },
      // not: null กันแถวที่ยังไม่มีรอบบิล (บน MongoDB เงื่อนไข lte ของ Prisma นับ null ด้วย)
      currentPeriodEnd: { not: null, lte: new Date(now.getTime() + NOTICE_DAYS * DAY) },
    },
    include: { tenant: { include: { owner: true } } },
    orderBy: { currentPeriodEnd: "asc" },
    take: 500,
  });
  for (const sub of subs) {
    try {
      await billOne(sub, now, sum);
    } catch (e) {
      sum.errors.push(`${sub.id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
      console.error("[billing]", sub.id, e);
    }
  }
  kickProvisioning();
  return sum;
}

type SubWithTenant = Prisma.SubscriptionGetPayload<{ include: { tenant: { include: { owner: true } } } }>;

async function billOne(sub: SubWithTenant, now: Date, sum: BillingSummary) {
  const t = sub.tenant;
  const owner = t.owner;
  const end = sub.currentPeriodEnd!;
  if (t.status === "CANCELED" || t.status === "PENDING_PAYMENT" || t.status === "PROVISIONING") return;
  if (t.status === "SUSPENDED" && t.suspendReason !== "billing") return; // ทีมงานระงับ: ไม่ยุ่ง
  const term = await nextTerm(sub);
  const payUrl = appUrl(`/account/pay/${t.id}`);
  const autoCard = sub.paymentMethod === "CARD" && Boolean(reusableCustomer(activeProvider(), owner.providerCustomerId));

  // 1) ยังไม่ถึงวันหมด: แจ้งล่วงหน้า 7 วัน แล้วเตือนอีกครั้งเมื่อเหลือไม่เกิน 3 วัน (อย่างละครั้งต่อรอบ)
  if (end.getTime() > now.getTime()) {
    const noticed = sub.noticeForPeriodEnd?.getTime() === end.getTime();
    const reminded = sub.reminderForPeriodEnd?.getTime() === end.getTime();
    const nearEnd = end.getTime() - now.getTime() <= REMINDER_DAYS * DAY;
    if (noticed && (reminded || !nearEnd)) return;
    const daysLeft = Math.max(1, Math.ceil((end.getTime() - now.getTime()) / DAY));
    if (noticed) {
      await sendMail({
        to: owner.email, kind: "renewal_reminder", tenantId: t.id,
        subject: sub.cancelAtPeriodEnd
          ? `ร้าน ${t.name} จะหยุดใช้งานในอีก ${daysLeft} วัน`
          : `แพ็กเกจร้าน ${t.name} จะครบรอบในอีก ${daysLeft} วัน (${mailFmt.date(end)})`,
        body: sub.cancelAtPeriodEnd
          ? `คุณตั้งยกเลิกแพ็กเกจไว้ ร้านจะใช้งานได้ถึง ${mailFmt.date(end)}\nเปลี่ยนใจได้ที่ ${appUrl("/account")}`
          : autoCard
            ? `ระบบจะตัดบัตรที่บันทึกไว้ ${mailFmt.baht(term.amount)} สำหรับแพ็กเกจ ${term.planName} (${cycleTh(term.cycle)}) วันที่ ${mailFmt.date(end)}\nจัดการแพ็กเกจ/บัตรได้ที่ ${appUrl("/account")}`
            : `ยอดชำระ ${mailFmt.baht(term.amount)} แพ็กเกจ ${term.planName} (${cycleTh(term.cycle)}) ยังไม่ได้ชำระ\nจ่ายด้วยพร้อมเพย์หรือบัตรได้ที่ ${payUrl}\nกรุณาชำระภายใน ${mailFmt.date(end)}`,
      });
      await prisma.subscription.update({ where: { id: sub.id }, data: { reminderForPeriodEnd: end } });
      sum.notices++;
      return;
    }
    if (sub.cancelAtPeriodEnd) {
      await sendMail({
        to: owner.email, kind: "renewal_notice", tenantId: t.id,
        subject: `ร้าน ${t.name} จะหยุดใช้งานวันที่ ${mailFmt.date(end)}`,
        body: `คุณตั้งยกเลิกแพ็กเกจไว้ ร้านจะใช้งานได้ถึง ${mailFmt.date(end)}\nเปลี่ยนใจได้ที่ ${appUrl("/account")}`,
      });
    } else if (autoCard) {
      await sendMail({
        to: owner.email, kind: "renewal_notice", tenantId: t.id,
        subject: `แจ้งต่ออายุร้าน ${t.name} วันที่ ${mailFmt.date(end)}`,
        body: `ระบบจะตัดบัตรที่บันทึกไว้ ${mailFmt.baht(term.amount)} สำหรับแพ็กเกจ ${term.planName} (${cycleTh(term.cycle)}) วันที่ ${mailFmt.date(end)}\nจัดการแพ็กเกจ/บัตรได้ที่ ${appUrl("/account")}`,
      });
    } else {
      await sendMail({
        to: owner.email, kind: "renewal_bill", tenantId: t.id,
        subject: `บิลต่ออายุร้าน ${t.name} ครบกำหนด ${mailFmt.date(end)}`,
        body: `ยอดชำระ ${mailFmt.baht(term.amount)} แพ็กเกจ ${term.planName} (${cycleTh(term.cycle)})\nจ่ายด้วยพร้อมเพย์หรือบัตรได้ที่ ${payUrl}\nกรุณาชำระภายใน ${mailFmt.date(end)}`,
      });
    }
    // แจ้งครั้งแรกตอนเหลือไม่เกิน 3 วันอยู่แล้ว (เช่นเพิ่งสมัครรอบสั้น) ไม่ต้องเตือนซ้ำ
    await prisma.subscription.update({ where: { id: sub.id }, data: { noticeForPeriodEnd: end, ...(nearEnd ? { reminderForPeriodEnd: end } : {}) } });
    sum.notices++;
    return;
  }

  // 2) ถึงวันหมดแล้ว + ตั้งยกเลิกไว้: ปิดร้าน
  if (sub.cancelAtPeriodEnd) {
    await prisma.$transaction(async (tx) => {
      await tx.subscription.update({ where: { id: sub.id }, data: { status: "CANCELED", canceledAt: now } });
      await tx.tenant.update({ where: { id: t.id }, data: { status: "CANCELED" } });
      await enqueueJob(tx, t.id, "cancel", { reason: "cancel_at_period_end" });
    });
    await sendMail({
      to: owner.email, kind: "canceled", tenantId: t.id,
      subject: `ร้าน ${t.name} สิ้นสุดการใช้งานแล้ว`,
      body: `แพ็กเกจของร้าน ${t.name} สิ้นสุดเมื่อ ${mailFmt.date(end)} ตามที่คุณยกเลิกไว้ ขอบคุณที่ใช้บริการ`,
    });
    sum.canceled++;
    return;
  }

  // มีรายการรอผลอยู่ (เช่น QR ที่สร้างไว้ หรือบัตรรอ 3-D Secure): ถามผลก่อน
  const pending = await prisma.payment.findFirst({
    where: { subscriptionId: sub.id, status: "PENDING", kind: { in: ["renewal", "renewal_auto"] } },
    orderBy: { createdAt: "desc" },
  });
  if (pending) {
    await refreshPending(pending.id, true);
    const again = await prisma.payment.findUnique({ where: { id: pending.id } });
    if (again?.status === "SUCCESSFUL") return;
    if (again?.status === "PENDING" && pending.kind === "renewal_auto") {
      sum.pending++;
      return;
    }
  }

  const lateDays = (now.getTime() - end.getTime()) / DAY;

  // 3) ค้างเกินช่วงผ่อนผัน: ระงับร้าน
  if (lateDays > graceDays()) {
    if (t.status === "SUSPENDED") return;
    await prisma.$transaction(async (tx) => {
      await tx.tenant.update({ where: { id: t.id }, data: { status: "SUSPENDED", suspendReason: "billing" } });
      await tx.subscription.update({ where: { id: sub.id }, data: { status: "PAST_DUE" } });
      await enqueueJob(tx, t.id, "suspend", { slug: t.slug, reason: "billing_past_due" });
    });
    await sendMail({
      to: owner.email, kind: "suspended", tenantId: t.id,
      subject: `ร้าน ${t.name} ถูกระงับชั่วคราวเพราะค้างชำระ`,
      body: `ร้านค้างชำระ ${mailFmt.baht(term.amount)} เกิน ${graceDays()} วัน ระบบจึงระงับการใช้งานชั่วคราว ข้อมูลร้านยังอยู่ครบ\nชำระแล้วร้านจะเปิดใช้ได้ทันที: ${payUrl}`,
    });
    sum.suspended++;
    return;
  }

  // 4) ตัดบัตรอัตโนมัติ (ครั้งที่ failedAttempts+1) เมื่อถึงวันตามรอบ
  const attempt = sub.failedAttempts;
  if (autoCard && attempt < RETRY_OFFSETS_DAYS.length && lateDays >= RETRY_OFFSETS_DAYS[attempt]) {
    // เลขครั้งนับจากรายการตัดอัตโนมัติของรอบนี้ที่มีอยู่จริง (ไม่ใช้ failedAttempts เพราะถูกรีเซ็ตตอนเปลี่ยนบัตร)
    const keyPrefix = `${sub.id}:${end.toISOString()}:auto`;
    const tries = await prisma.payment.count({ where: { subscriptionId: sub.id, idempotencyKey: { startsWith: keyPrefix } } });
    let payment;
    try {
      payment = await createRenewalPayment(sub, "renewal_auto", "CARD", `${keyPrefix}${tries + 1}`);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return; // cron อีกตัวกำลังตัดครั้งนี้อยู่
      throw e;
    }
    try {
      const v = await runCharge(payment.id, {
        useSavedCard: true,
        offSession: true,
        returnUri: appUrl("/account"),
        description: `SabaiPOS renewal ${term.planCode} ${term.cycle.toLowerCase()} - ${t.slug}`,
      });
      if (v.status === "successful" || v.status === "completed") sum.charged++;
      else if (v.status === "pending") sum.pending++;
      else sum.failed++;
    } catch (e) {
      // สร้าง charge ไม่ได้ (เช่น บัตรถูกลบ): นับเป็นไม่ผ่าน
      await prisma.subscription.update({ where: { id: sub.id }, data: { status: "PAST_DUE", failedAttempts: { increment: 1 } } });
      if (t.status === "ACTIVE") await prisma.tenant.update({ where: { id: t.id }, data: { status: "PAST_DUE" } });
      sum.failed++;
      sum.errors.push(`${sub.id}: ${e instanceof Error ? e.message : e}`.slice(0, 300));
    }
    return;
  }

  // 5) พร้อมเพย์ / ไม่มีบัตร / ลองครบแล้ว: ค้างชำระ + เตือนทุก 2 วัน
  if (sub.status === "ACTIVE" || t.status === "ACTIVE") {
    await prisma.$transaction(async (tx) => {
      await tx.subscription.update({ where: { id: sub.id }, data: { status: "PAST_DUE", lastNoticeAt: now } });
      if (t.status === "ACTIVE") await tx.tenant.update({ where: { id: t.id }, data: { status: "PAST_DUE" } });
    });
    await sendMail({
      to: owner.email, kind: "past_due", tenantId: t.id,
      subject: `ร้าน ${t.name} ครบกำหนดชำระแล้ว`,
      body: `ยอดค้างชำระ ${mailFmt.baht(term.amount)} (ครบกำหนด ${mailFmt.date(end)})\nจ่ายได้ที่ ${payUrl}\nถ้าไม่ชำระภายใน ${mailFmt.date(new Date(end.getTime() + graceDays() * DAY))} ร้านจะถูกระงับชั่วคราว`,
    });
    sum.pastDue++;
    return;
  }
  if (!sub.lastNoticeAt || now.getTime() - sub.lastNoticeAt.getTime() >= REMIND_EVERY_DAYS * DAY - 60 * 60 * 1000) {
    await prisma.subscription.update({ where: { id: sub.id }, data: { lastNoticeAt: now } });
    await sendMail({
      to: owner.email, kind: "past_due", tenantId: t.id,
      subject: `เตือน: ร้าน ${t.name} ยังค้างชำระ`,
      body: `ยอดค้างชำระ ${mailFmt.baht(term.amount)}\nจ่ายได้ที่ ${payUrl}\nร้านจะถูกระงับวันที่ ${mailFmt.date(new Date(end.getTime() + graceDays() * DAY))} ถ้ายังไม่ชำระ`,
    });
    sum.reminders++;
  }
}

// ---------------------------------------------------------------- เจ้าของร้าน

export async function loadOwnedSub(ownerId: string, tenantId: string) {
  if (!/^[a-f0-9]{24}$/.test(tenantId)) return null;
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { owner: true, subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!tenant || tenant.ownerId !== ownerId || !tenant.subscriptions[0]) return null;
  return { tenant, sub: tenant.subscriptions[0] };
}

/**
 * ส่วนต่างอัปเกรดตาม "จำนวนวัน" ที่เหลือของรอบ (สตางค์)
 * นับเป็นวันเต็ม (เศษวันปัดขึ้น) ยอดจึงคงที่ทั้งวัน: ยอดที่หน้าเว็บแสดงกับยอดที่ตัดตอนกดจ่ายตรงกัน
 * (เดิมคิดเป็นมิลลิวินาที ยอดขยับระหว่างเปิดหน้ากับกดจ่าย เช่น แสดง 990.22 แต่ตัด 990.20)
 */
export function prorate(sub: Subscription, curPrice: number, newFullPrice: number, now = new Date()) {
  if (!sub.currentPeriodStart || !sub.currentPeriodEnd) return newFullPrice - curPrice;
  const totalDays = Math.max(1, Math.round((sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime()) / DAY));
  const leftDays = Math.min(totalDays, Math.max(0, Math.ceil((sub.currentPeriodEnd.getTime() - now.getTime()) / DAY)));
  return Math.max(0, Math.round(((newFullPrice - curPrice) * leftDays) / totalDays));
}

export type PayPurpose = { kind: "renewal" } | { kind: "upgrade"; planCode: string };

/** สิ่งที่หน้า "จ่ายบิล" จะเก็บเงิน (null = ไม่มีอะไรต้องจ่าย) */
export async function quote(ctx: NonNullable<Awaited<ReturnType<typeof loadOwnedSub>>>, purpose: PayPurpose) {
  const { sub, tenant } = ctx;
  if (purpose.kind === "upgrade") {
    if (sub.status !== "ACTIVE" || tenant.status !== "ACTIVE") return { error: "ร้านต้องอยู่ในสถานะใช้งานปกติก่อน (ชำระบิลค้างก่อน)" } as const;
    const plan = await prisma.plan.findUnique({ where: { code: purpose.planCode } });
    if (!plan || !plan.isActive) return { error: "ไม่พบแพ็กเกจ" } as const;
    const full = planPrice(plan, sub.billingCycle);
    const curPlan = await prisma.plan.findUnique({ where: { code: sub.planCode } });
    const cur = sub.price ?? (curPlan ? planPrice(curPlan, sub.billingCycle) : 0);
    if (plan.code === sub.planCode || full <= cur) return { error: "แพ็กเกจนี้ไม่ใช่การอัปเกรด เลือกเปลี่ยนในรอบถัดไปแทน" } as const;
    return { kind: "upgrade" as const, amount: prorate(sub, cur, full), planCode: plan.code, planName: plan.name, cycle: sub.billingCycle, fullPrice: full };
  }
  const due =
    sub.status === "PAST_DUE" ||
    (tenant.status === "SUSPENDED" && tenant.suspendReason === "billing") ||
    (sub.status === "ACTIVE" && sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() - Date.now() < NOTICE_DAYS * DAY);
  if (!due || sub.status === "CANCELED" || sub.status === "INCOMPLETE") return { error: "ยังไม่มีบิลที่ต้องชำระ" } as const;
  const term = await nextTerm(sub);
  return { kind: "renewal" as const, amount: term.amount, planCode: term.planCode, planName: term.planName, cycle: term.cycle, fullPrice: term.amount };
}

/** เจ้าของกดจ่าย (ต่ออายุล่วงหน้า / บิลค้าง / ส่วนต่างอัปเกรด) */
export async function ownerPay(
  ctx: NonNullable<Awaited<ReturnType<typeof loadOwnedSub>>>,
  purpose: PayPurpose,
  opts: {
    method: "card" | "promptpay";
    cardToken?: string;
    useSavedCard?: boolean;
    mockOutcome?: "success" | "fail";
    returnUri: string;
    /** ยอด (สตางค์) ที่หน้าเว็บแสดงให้ผู้ใช้เห็น */
    expectedAmount?: number;
  }
): Promise<ChargeView & { paymentId?: string; applied?: boolean }> {
  const q = await quote(ctx, purpose);
  if ("error" in q) throw new ChargeError(q.error!, 409);
  // ยอดที่ผู้ใช้เห็นบนหน้าต้องเป็นยอดที่ตัดจริง: ถ้าเปลี่ยนไป (ข้ามวัน/ราคาแพ็กเกจเปลี่ยน) ให้โหลดหน้าใหม่ก่อน
  if (opts.expectedAmount != null && opts.expectedAmount !== q.amount)
    throw new ChargeError(`ยอดชำระเปลี่ยนเป็น ${mailFmt.baht(q.amount)} กรุณาโหลดหน้าใหม่แล้วตรวจยอดก่อนจ่าย`, 409);
  const { sub, tenant } = ctx;
  const method: PayMethod = opts.method === "promptpay" ? "PROMPTPAY" : "CARD";

  // ส่วนต่างน้อยกว่าขั้นต่ำที่ตัดได้: อัปเกรดให้เลยไม่เก็บเงิน
  if (q.kind === "upgrade" && q.amount < MIN_CHARGE) {
    await prisma.$transaction(async (tx) => {
      await tx.subscription.update({ where: { id: sub.id }, data: { planCode: q.planCode, price: q.fullPrice, nextPlanCode: null, nextBillingCycle: null } });
      await enqueueJob(tx, tenant.id, "update_plan");
    });
    kickProvisioning();
    await sendMail({
      to: ctx.tenant.owner.email, kind: "plan_changed", tenantId: tenant.id,
      subject: `อัปเกรดร้าน ${tenant.name} เป็น ${q.planName} แล้ว`,
      body: `ส่วนต่างต่ำกว่า ${mailFmt.baht(MIN_CHARGE)} จึงไม่เก็บเพิ่ม รอบถัดไปคิด ${mailFmt.baht(q.fullPrice)}`,
    });
    return { chargeId: null, status: "successful", method: opts.method, applied: true };
  }

  // QR พร้อมเพย์ที่ยังไม่หมดอายุสำหรับเรื่องเดียวกัน: ใช้อันเดิม
  const kind = q.kind === "upgrade" ? "upgrade" : "renewal";
  const open = await prisma.payment.findFirst({
    where: { subscriptionId: sub.id, status: "PENDING", kind: { in: [kind, ...(kind === "renewal" ? ["renewal_auto"] : [])] } },
    orderBy: { createdAt: "desc" },
  });
  if (open) {
    await refreshPending(open.id, true);
    const again = await prisma.payment.findUniqueOrThrow({ where: { id: open.id } });
    if (again.status === "SUCCESSFUL") return { chargeId: again.providerChargeId, status: "successful", method: opts.method, paymentId: again.id };
    if (again.status === "PENDING" && again.method === "PROMPTPAY" && method === "PROMPTPAY" && again.planCode === q.planCode && again.expiresAt && again.expiresAt.getTime() > Date.now())
      return { chargeId: again.providerChargeId, status: "pending", method: "promptpay", qrImageUrl: again.qrImageUrl, expiresAt: again.expiresAt.toISOString(), paymentId: again.id };
  }

  const n = await prisma.payment.count({ where: { subscriptionId: sub.id, kind } });
  const now = new Date();
  const payment =
    kind === "renewal"
      ? await createRenewalPayment(sub, "renewal", method, `${sub.id}:${(sub.currentPeriodEnd ?? now).toISOString()}:pay${n + 1}`)
      : await prisma.payment.create({
          data: {
            subscriptionId: sub.id,
            provider: activeProvider().name,
            providerChargeId: `pending:${crypto.randomUUID()}`,
            method,
            kind: "upgrade",
            planCode: q.planCode,
            billingCycle: q.cycle,
            amount: q.amount,
            periodStart: now,
            periodEnd: sub.currentPeriodEnd ?? addPeriod(now, q.cycle),
            idempotencyKey: `${sub.id}:upgrade:${n + 1}`,
          },
        });
  const v = await runCharge(payment.id, {
    cardToken: opts.cardToken,
    useSavedCard: opts.useSavedCard,
    mockOutcome: opts.mockOutcome,
    returnUri: opts.returnUri,
    description: `SabaiPOS ${kind} ${q.planCode} - ${tenant.slug}`,
  });
  if (method === "CARD" && !opts.useSavedCard && sub.paymentMethod !== "CARD")
    await prisma.subscription.update({ where: { id: sub.id }, data: { paymentMethod: "CARD" } });
  return { ...v, paymentId: payment.id };
}

export class PlanChangeError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/**
 * เปลี่ยนแพลน/รอบบิลที่มีผลรอบถัดไป (ดาวน์เกรด หรือเปลี่ยนรายเดือน<->รายปี)
 * ดาวน์เกรด: ห้ามถ้าสาขาที่เปิดอยู่ใน POS เกินลิมิตของแพลนใหม่
 */
export async function scheduleChange(
  ctx: NonNullable<Awaited<ReturnType<typeof loadOwnedSub>>>,
  planCode: string,
  cycle: BillingCycle,
  getActiveBranches: () => Promise<number | null>
) {
  const { sub, tenant } = ctx;
  if (sub.status === "CANCELED" || sub.status === "INCOMPLETE") throw new PlanChangeError("แพ็กเกจนี้เปลี่ยนไม่ได้");
  const plan = await prisma.plan.findUnique({ where: { code: planCode } });
  if (!plan || !plan.isActive) throw new PlanChangeError("ไม่พบแพ็กเกจ");
  if (planCode === sub.planCode && cycle === sub.billingCycle) {
    await prisma.subscription.update({ where: { id: sub.id }, data: { nextPlanCode: null, nextBillingCycle: null } });
    return { scheduled: false };
  }
  const limit = plan.limits.branches ?? null;
  if (limit != null && tenant.posTenantRef) {
    const active = await getActiveBranches();
    if (active == null) throw new PlanChangeError("ตรวจจำนวนสาขาจากระบบ POS ไม่ได้ตอนนี้ ลองใหม่อีกครั้ง", 503);
    if (active > limit)
      throw new PlanChangeError(`ร้านเปิดอยู่ ${active} สาขา แต่แพ็กเกจ ${plan.name} ใช้ได้ ${limit} สาขา ปิดสาขาที่เกินในแอป POS ก่อน`, 409);
  }
  await prisma.subscription.update({
    where: { id: sub.id },
    data: { nextPlanCode: planCode === sub.planCode ? null : planCode, nextBillingCycle: cycle === sub.billingCycle ? null : cycle, noticeForPeriodEnd: null, reminderForPeriodEnd: null },
  });
  await sendMail({
    to: tenant.owner.email, kind: "plan_changed", tenantId: tenant.id,
    subject: `ตั้งเปลี่ยนแพ็กเกจร้าน ${tenant.name} แล้ว`,
    body: `ตั้งแต่รอบถัดไป${sub.currentPeriodEnd ? ` (${mailFmt.date(sub.currentPeriodEnd)})` : ""} ร้านจะใช้แพ็กเกจ ${plan.name} (${cycleTh(cycle)}) ราคา ${mailFmt.baht(planPrice(plan, cycle))}`,
  });
  return { scheduled: true };
}
