/**
 * ตรวจความพร้อมก่อนขึ้นระบบจริง (รันบน server ที่จะขึ้นจริง ในโฟลเดอร์โปรเจกต์)
 *   npm run check:prod                 ตรวจค่าตั้ง + ฐานข้อมูล + build
 *   npm run check:prod -- --env-only   ตรวจเฉพาะค่าตั้ง (ยังไม่มีฐานข้อมูล)
 *   npm run check:prod -- --no-cron    ไม่ตรวจตัวตั้งเวลา (ตอนตรวจก่อนเปิด pm2 ครั้งแรก)
 * อ่านค่าจาก .env.local / .env เหมือนคำสั่ง db:* (ค่าใน environment จริงมาก่อน)
 * ไม่พิมพ์ค่าลับออกหน้าจอ  ออกด้วย exit code 1 ถ้ามีข้อที่ต้องแก้ (ใช้ใน script deploy ได้)
 * บนเครื่องพัฒนาจะมีข้อไม่ผ่านเยอะเป็นปกติ เพราะตรวจตามเกณฑ์ production
 */
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { dbChecks, envChecks, migrationIdsFrom, summarize, type Check } from "../../src/lib/server/readiness";

const ICON = { ok: "✓", warn: "!", error: "✗" } as const;
const ROOT = process.cwd();

function print(checks: Check[]) {
  let group = "";
  for (const c of checks) {
    if (c.group !== group) {
      group = c.group;
      console.log(`\n[${group}]`);
    }
    console.log(`  ${ICON[c.level]} ${c.label}${c.detail ? `: ${c.detail}` : ""}`);
  }
}

/** build ล่าสุดเก่ากว่าไฟล์ค่าตั้งไหม (ค่า NEXT_PUBLIC_* ฝังตอน build ต้อง build ใหม่) */
function buildChecks(): Check[] {
  const idFile = path.join(ROOT, ".next", "BUILD_ID");
  if (!fs.existsSync(idFile)) return [{ group: "build", label: "มี production build", level: "warn", detail: "ยังไม่ได้ npm run build" }];
  const built = fs.statSync(idFile).mtimeMs;
  const newer = [".env.local", ".env", ".env.production", ".env.production.local"].filter((f) => {
    const p = path.join(ROOT, f);
    return fs.existsSync(p) && fs.statSync(p).mtimeMs > built;
  });
  return [
    {
      group: "build",
      label: "build ใหม่กว่าไฟล์ค่าตั้ง",
      level: newer.length ? "warn" : "ok",
      detail: newer.length ? `${newer.join(", ")} ถูกแก้หลัง build (แก้ NEXT_PUBLIC_* ต้อง build ใหม่ ค่าอื่นแค่ restart)` : undefined,
    },
  ];
}

/** อ่านไฟล์ env แบบง่าย (ไม่ export เข้า process.env) */
function readEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split("\n").map((l) => l.replace(/\r$/, ""))) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/** แอป POS (pos-app/) บนเครื่องเดียวกัน: ค่าตั้ง ความลับตรงกับเว็บเช่าแพลน build และสถานะ */
async function posChecks(envOnly: boolean): Promise<Check[]> {
  const g = "แอป POS";
  const file = path.join(ROOT, "pos-app", ".env.local");
  if (!fs.existsSync(file))
    return [{ group: g, label: "pos-app/.env.local", level: "warn", detail: "ไม่พบ (ถ้าแอป POS อยู่อีกเครื่อง ให้รัน check บนเครื่องนั้น)" }];
  const e = { ...readEnvFile(path.join(ROOT, "pos-app", ".env")), ...readEnvFile(file) };
  const c: Check[] = [];
  const db = e.POS_DATABASE_URL || "";
  c.push({
    group: g,
    label: "POS_DATABASE_URL (มีรหัสผ่าน, replica set, คนละฐานข้อมูลกับเว็บเช่าแพลน)",
    level: db && /@/.test(db) && (/replicaSet=|mongodb\+srv/.test(db)) && db !== process.env.DATABASE_URL ? "ok" : "error",
  });
  c.push({ group: g, label: "POS_ROOT_DOMAIN เป็นโดเมนจริง", level: e.POS_ROOT_DOMAIN && e.POS_ROOT_DOMAIN !== "localhost" ? "ok" : "error" });
  c.push({ group: g, label: "PLAN_RENTAL_PUBLIC_URL เป็น https", level: /^https:\/\//.test(e.PLAN_RENTAL_PUBLIC_URL || "") ? "ok" : "error" });
  for (const k of ["POS_API_SECRET", "POS_SIGNING_SECRET"]) {
    const v = e[k] || "";
    const same = v && v === (process.env[k] || "");
    c.push({ group: g, label: `${k} ตรงกับเว็บเช่าแพลน`, level: v.length >= 32 && same ? "ok" : "error", detail: v.length < 32 ? "สั้นกว่า 32 ตัว" : same ? undefined : "ไม่ตรงกัน" });
  }
  const tpl = process.env.POS_APP_URL_TEMPLATE || "";
  c.push({
    group: g,
    label: "POS_APP_URL_TEMPLATE ใช้โดเมนเดียวกับ POS_ROOT_DOMAIN",
    level: tpl === `https://{slug}.${e.POS_ROOT_DOMAIN}` ? "ok" : "warn",
    detail: tpl ? undefined : "ยังไม่ตั้ง",
  });
  if (envOnly) return c;
  c.push({ group: g, label: "มี production build ของแอป POS", level: fs.existsSync(path.join(ROOT, "pos-app", ".next", "BUILD_ID")) ? "ok" : "warn", detail: "npm run pos:build" });
  try {
    const r = await fetch(`${(process.env.POS_API_URL || "http://127.0.0.1:3001").replace(/\/$/, "")}/api/health`, { signal: AbortSignal.timeout(5000) });
    const j = (await r.json().catch(() => ({}))) as { db?: string };
    c.push({ group: g, label: "แอป POS ทำงาน + ต่อฐานข้อมูลได้", level: r.ok && j.db === "ok" ? "ok" : "error", detail: r.ok ? undefined : `HTTP ${r.status}` });
  } catch (err) {
    c.push({ group: g, label: "แอป POS ทำงาน + ต่อฐานข้อมูลได้", level: "warn", detail: `เรียก POS_API_URL ไม่ได้ (${err instanceof Error ? err.message : err}) ยังไม่ได้เปิด pm2?` });
  }
  return c;
}

async function main() {
  const envOnly = process.argv.includes("--env-only");
  const checks: Check[] = [...envChecks()];
  if (!envOnly) {
    checks.push(...buildChecks());
    const dir = path.join(ROOT, "prisma", "data-migrations");
    const ids = fs.existsSync(dir) ? migrationIdsFrom(fs.readdirSync(dir)) : [];
    const prisma = new PrismaClient();
    try {
      checks.push(...(await dbChecks(prisma, ids, { cron: !process.argv.includes("--no-cron") })));
    } catch (e) {
      checks.push({ group: "ข้อมูลในระบบ", label: "ตรวจฐานข้อมูล", level: "error", detail: e instanceof Error ? e.message.split("\n")[0].slice(0, 200) : String(e) });
    } finally {
      await prisma.$disconnect().catch(() => null);
    }
  }
  checks.push(...(await posChecks(envOnly)));
  print(checks);
  const { errors, warnings } = summarize(checks);
  console.log(`\nสรุป: ต้องแก้ ${errors} ข้อ, ควรตรวจ ${warnings} ข้อ, ผ่าน ${checks.length - errors - warnings} ข้อ`);
  if (errors) console.log("ยังไม่พร้อมขึ้นระบบจริง (ดู docs/deploy.md และ docs/go-live-checklist.md)");
  else if (warnings) console.log("พร้อมขึ้นได้ แต่ควรดูข้อที่มีเครื่องหมาย ! ก่อน");
  else console.log("พร้อมขึ้นระบบจริง");
  process.exitCode = errors ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
