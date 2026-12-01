/**
 * รายการงานตั้งเวลา (ค่าคงที่ล้วน ไม่ต่อ DB) ใช้ร่วมกันทั้งแอป สคริปต์ check:prod และ tools/scheduler.mjs (ตั้งรอบเองผ่าน SCHED_*)
 * staleMin = ถ้าไม่ได้รันสำเร็จนานเกินนี้ถือว่าตัวตั้งเวลามีปัญหา
 */
export const CRON_JOBS = {
  provisioning: { label: "ส่งงานให้ POS", everyMin: 1, staleMin: 10 },
  maintenance: { label: "ส่งอีเมลซ้ำ + ล้างข้อมูลหมดอายุ", everyMin: 10, staleMin: 40 },
  billing: { label: "ต่ออายุ / ตามหนี้", everyMin: 60, staleMin: 180 },
} as const;
export type CronName = keyof typeof CRON_JOBS;
export const CRON_NAMES = Object.keys(CRON_JOBS) as CronName[];

/** งานที่ไม่ได้รันสำเร็จตามกำหนด จากแถว CronRun */
export function staleFrom(runs: { id: string; lastOk: boolean | null; lastFinishedAt: Date | null }[], now = Date.now()): CronName[] {
  return CRON_NAMES.filter((n) => {
    const r = runs.find((x) => x.id === n);
    const last = r?.lastFinishedAt?.getTime() ?? 0;
    return !r?.lastOk || now - last > CRON_JOBS[n].staleMin * 60 * 1000;
  });
}
