import type { BillingCycle as DbCycle } from "@prisma/client";
import type { BillingCycle } from "@/lib/saas/plans";

export const toDbCycle = (c: BillingCycle): DbCycle => (c === "yearly" ? "YEARLY" : "MONTHLY");
export const fromDbCycle = (c: DbCycle): BillingCycle => (c === "YEARLY" ? "yearly" : "monthly");

/** วันสิ้นรอบ: +1 เดือน หรือ +1 ปี (วันที่ 31 ที่เดือนถัดไปไม่มี จะเป็นวันสุดท้ายของเดือน) */
export function addPeriod(start: Date, cycle: DbCycle): Date {
  const d = new Date(start);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  if (cycle === "YEARLY") d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** บาท -> สตางค์ */
export const satang = (baht: number) => Math.round(baht * 100);
/** สตางค์ -> บาท */
export const baht = (satang: number) => satang / 100;
