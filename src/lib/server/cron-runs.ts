import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { staleFrom, type CronName } from "./cron-jobs";

export { CRON_JOBS, CRON_NAMES, type CronName } from "./cron-jobs";

/** รันงาน cron พร้อมบันทึกผลครั้งล่าสุด (ดูในหลังบ้าน > สถานะระบบ) */
export async function trackCron<T>(name: CronName, fn: () => Promise<T>): Promise<T> {
  const startedAt = new Date();
  await prisma.cronRun
    .upsert({ where: { id: name }, create: { id: name, lastStartedAt: startedAt }, update: { lastStartedAt: startedAt } })
    .catch(() => null);
  try {
    const result = await fn();
    await prisma.cronRun
      .update({
        where: { id: name },
        data: {
          lastFinishedAt: new Date(),
          lastOk: true,
          lastError: null,
          lastSummary: JSON.parse(JSON.stringify(result ?? null)) as Prisma.InputJsonValue,
          runCount: { increment: 1 },
        },
      })
      .catch(() => null);
    return result;
  } catch (e) {
    await prisma.cronRun
      .update({
        where: { id: name },
        data: { lastFinishedAt: new Date(), lastOk: false, lastError: (e instanceof Error ? e.message : String(e)).slice(0, 500), runCount: { increment: 1 } },
      })
      .catch(() => null);
    throw e;
  }
}

/** งานตั้งเวลาที่ไม่ได้รันตามกำหนด (ตัวตั้งเวลาหยุด/พัง) */
export async function staleCronJobs(now = Date.now()) {
  return staleFrom(await prisma.cronRun.findMany(), now);
}
