#!/usr/bin/env node
/**
 * ตัวตั้งเวลา (รันคู่กับเว็บตลอดเวลา เช่น ด้วย pm2 หรือ systemd) เรียก cron ของแอปตามรอบ:
 *   /api/cron/provisioning  ทุก 1 นาที   ส่งงานสร้าง/ระงับ/เปิดร้านให้ POS ที่ค้าง
 *   /api/cron/maintenance   ทุก 10 นาที  ส่งอีเมลที่ล้มเหลวซ้ำ ล้าง session/token หมดอายุ
 *   /api/cron/billing       ทุก 60 นาที  แจ้งต่ออายุ ตัดบัตร ตามหนี้ ระงับร้านค้างชำระ (ทำซ้ำได้ ไม่ตัดเงินซ้ำ)
 * ค่า env (อ่านจาก .env.local / .env ได้): APP_INTERNAL_URL (ค่าเริ่มต้น http://127.0.0.1:3000), CRON_SECRET
 * งานเดียวกันไม่รันซ้อนกัน; ถ้าแอปยังไม่พร้อมจะลองใหม่รอบถัดไป
 * ใช้: npm run scheduler   (หยุดด้วย Ctrl+C / SIGTERM)   รันครั้งเดียวแล้วจบ: npm run scheduler -- --once
 */
import { loadEnv } from "./lib-env.mjs";

loadEnv();
const BASE = (process.env.APP_INTERNAL_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const SECRET = process.env.CRON_SECRET || "";
const ONCE = process.argv.includes("--once");
const JOBS = [
  { name: "provisioning", everySec: Number(process.env.SCHED_PROVISIONING_SEC || 60), firstDelaySec: 5 },
  { name: "maintenance", everySec: Number(process.env.SCHED_MAINTENANCE_SEC || 600), firstDelaySec: 20 },
  { name: "billing", everySec: Number(process.env.SCHED_BILLING_SEC || 3600), firstDelaySec: 40 },
];

if (!SECRET && process.env.NODE_ENV === "production") {
  console.error("[scheduler] ต้องตั้ง CRON_SECRET (ค่าเดียวกับของเว็บ)");
  process.exit(1);
}

const ts = () => new Date().toISOString();
const running = new Set();
const timers = [];

async function run(job) {
  if (running.has(job.name)) {
    console.warn(`${ts()} [scheduler] ${job.name}: รอบก่อนยังไม่เสร็จ ข้าม`);
    return;
  }
  running.add(job.name);
  const started = Date.now();
  try {
    const res = await fetch(`${BASE}/api/cron/${job.name}`, {
      method: "POST",
      headers: SECRET ? { authorization: `Bearer ${SECRET}` } : {},
      signal: AbortSignal.timeout(Math.max(60_000, job.everySec * 1000 - 5_000)),
    });
    const text = await res.text();
    let body = text;
    try {
      body = JSON.stringify(JSON.parse(text));
    } catch {}
    const line = `${ts()} [scheduler] ${job.name}: HTTP ${res.status} ${Date.now() - started}ms ${body.slice(0, 300)}`;
    if (res.ok) console.log(line);
    else console.error(line);
    return res.ok;
  } catch (e) {
    console.error(`${ts()} [scheduler] ${job.name}: เรียกไม่สำเร็จ ${e instanceof Error ? e.message : e}`);
    return false;
  } finally {
    running.delete(job.name);
  }
}

if (ONCE) {
  let ok = true;
  for (const job of JOBS) ok = (await run(job)) && ok;
  process.exit(ok ? 0 : 1);
}

console.log(`${ts()} [scheduler] เริ่มทำงาน -> ${BASE} (${JOBS.map((j) => `${j.name} ทุก ${j.everySec}s`).join(", ")})`);
for (const job of JOBS) {
  timers.push(
    setTimeout(() => {
      run(job);
      timers.push(setInterval(() => run(job), job.everySec * 1000));
    }, job.firstDelaySec * 1000)
  );
}

const stop = (sig) => {
  console.log(`${ts()} [scheduler] ได้รับ ${sig} หยุดทำงาน`);
  timers.forEach((t) => clearTimeout(t));
  process.exit(0);
};
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
