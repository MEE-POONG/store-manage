#!/usr/bin/env node
/**
 * สำรองฐานข้อมูล MongoDB เป็นไฟล์เดียว (mongodump --archive --gzip) และทดสอบกู้คืน
 *   npm run db:backup                       สำรอง -> BACKUP_DIR/<db>-YYYYMMDD-HHMMSS.archive.gz แล้วลบไฟล์เก่าเกิน BACKUP_KEEP
 *   npm run pos:db:backup                   สำรองฐานข้อมูลแอป POS (POS_DATABASE_URL ใน pos-app/.env.local) ใช้ --verify ได้เหมือนกัน
 *   npm run db:backup -- --verify [ไฟล์]     กู้ไฟล์ล่าสุด (หรือที่ระบุ) ลง Mongo ชั่วคราวใน container ใหม่ นับข้อมูลเทียบกับระบบ แล้วลบทิ้ง
 *                                            ไม่แตะฐานข้อมูลจริง (ต้องมี Docker)
 * env (อ่านจาก .env.local / .env ได้):
 *   DATABASE_URL หรือ BACKUP_MONGO_URI (ถ้าต้องใช้ผู้ใช้อื่นสำรอง)
 *   BACKUP_DIR=./backups  BACKUP_KEEP=14
 *   BACKUP_DOCKER_CONTAINER=<ชื่อ container ของ mongo> ใช้ mongodump ใน container (ไม่ต้องติดตั้ง MongoDB Database Tools บนเครื่อง)
 *   BACKUP_VERIFY_IMAGE=mongo:7 (image ที่ใช้ทดสอบกู้คืน ควรตรงกับรุ่นของ server)
 * ความปลอดภัย: ไม่พิมพ์รหัสผ่าน และส่ง uri ให้ mongodump ผ่านไฟล์ config ชั่วคราว (สิทธิ์ 600) ไม่ใส่ใน command line
 * ไฟล์สำรองมีข้อมูลลูกค้าทั้งหมด: เก็บในที่ปลอดภัย และคัดลอกไปเก็บนอกเครื่องด้วย (ดู docs/deploy.md)
 * กู้คืนทับข้อมูลจริงทำด้วยมือเท่านั้น ดู docs/deploy.md หัวข้อ "กู้คืนข้อมูล"
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { loadEnv } from "./lib-env.mjs";

// --pos = สำรองฐานข้อมูลของแอป POS (POS_DATABASE_URL จาก pos-app/.env.local) แทนฐานข้อมูลเว็บเช่าแพลน
const POS = process.argv.includes("--pos");
if (POS) loadEnv(path.resolve("pos-app"));
loadEnv();
const SRC = POS
  ? process.env.BACKUP_POS_MONGO_URI || process.env.POS_DATABASE_URL || ""
  : process.env.BACKUP_MONGO_URI || process.env.DATABASE_URL || "";
const DIR = path.resolve(process.env.BACKUP_DIR || "backups");
const KEEP = Math.max(1, Math.floor(Number(process.env.BACKUP_KEEP || 14)) || 14);
const CONTAINER = process.env.BACKUP_DOCKER_CONTAINER || "";
const VERIFY_IMAGE = process.env.BACKUP_VERIFY_IMAGE || "mongo:7";

const redact = (s) => String(s).replace(/(mongodb(?:\+srv)?:\/\/)[^@/\s]+@/g, "$1***@");
const log = (msg) => console.log(`[backup] ${redact(msg)}`);
const fail = (msg) => {
  console.error(`[backup] ${redact(msg)}`);
  process.exit(1);
};

/** แยก mongodb uri เอง (new URL ใช้กับหลาย host ไม่ได้) */
function parseUri(uri) {
  const m = uri.match(/^(mongodb(?:\+srv)?:\/\/)(?:([^@/]*)@)?([^/?]+)(?:\/([^?]*))?(?:\?(.*))?$/);
  if (!m) fail("DATABASE_URL ต้องขึ้นต้นด้วย mongodb:// หรือ mongodb+srv://");
  return { scheme: m[1], auth: m[2] || "", hosts: m[3], db: decodeURIComponent(m[4] || ""), params: new URLSearchParams(m[5] || "") };
}

/**
 * uri สำหรับ mongodump/mongorestore: ไม่ใส่ชื่อฐานข้อมูลใน path (ระบุด้วย --db/--nsInclude แทน)
 * ถ้าเดิมไม่มี authSource ผู้ใช้ถูกสร้างในฐานข้อมูลตาม path จึงต้องใส่ authSource ให้เท่าเดิม
 * ใน container: ต่อ mongod ตัวเองที่ 127.0.0.1:27017 ตรง ๆ
 */
function toolUri(info, inContainer) {
  const params = new URLSearchParams(info.params);
  if (info.auth && !params.has("authSource") && info.db && info.scheme === "mongodb://") params.set("authSource", info.db);
  let hosts = info.hosts;
  if (inContainer) {
    if (info.scheme !== "mongodb://") fail("BACKUP_DOCKER_CONTAINER ใช้กับ mongodb+srv (Atlas) ไม่ได้ ให้ติดตั้ง MongoDB Database Tools แทน");
    hosts = "127.0.0.1:27017";
    params.delete("replicaSet");
    params.set("directConnection", "true");
  }
  const q = params.toString();
  return `${info.scheme}${info.auth ? `${info.auth}@` : ""}${hosts}/${q ? `?${q}` : ""}`;
}

/** รันคำสั่ง: stdin จากไฟล์/ข้อความ, stdout ไปไฟล์หรือเก็บเป็นข้อความ, stderr พิมพ์ (ซ่อนรหัสผ่าน) */
function run(cmd, args, { input, inputFile, outputFile, capture = false, quiet = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: [input != null || inputFile ? "pipe" : "ignore", outputFile || capture ? "pipe" : "ignore", "pipe"] });
    let out = "";
    let err = "";
    let writer;
    let writerDone = Promise.resolve();
    if (outputFile) {
      writer = fs.createWriteStream(outputFile, { mode: 0o600 });
      writerDone = new Promise((res, rej) => {
        writer.on("finish", res);
        writer.on("error", rej);
      });
      child.stdout.pipe(writer);
    } else if (capture) child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => {
      err += d;
      if (!quiet) for (const line of String(d).split(/\r?\n/)) if (line.trim()) console.log(`  ${redact(line.trim())}`);
    });
    child.on("error", (e) => reject(new Error(`เรียก ${cmd} ไม่ได้ (${e.code === "ENOENT" ? "ไม่ได้ติดตั้งหรือไม่อยู่ใน PATH" : e.message})`)));
    child.on("close", async (code) => {
      try {
        await writerDone;
      } catch (e) {
        return reject(e);
      }
      if (code === 0) resolve(out);
      else reject(new Error(`${cmd} ${args[0] ?? ""} จบด้วยรหัส ${code}${quiet && err ? `: ${redact(err.trim()).slice(-500)}` : ""}`));
    });
    // โปรแกรมปลายทางจบก่อนอ่าน stdin หมด (เช่น error) ต้องไม่ทำให้สคริปต์ล้ม รอผลจาก exit code แทน
    child.stdin?.on("error", () => {});
    if (inputFile) fs.createReadStream(inputFile).on("error", reject).pipe(child.stdin);
    else if (input != null) child.stdin.end(input);
  });
}

/** สร้างไฟล์ config ชั่วคราวที่มี uri (ในเครื่องหรือใน container) คืน path + ฟังก์ชันลบ */
async function withConfig(uri, fn) {
  const name = `mongo-tool-${crypto.randomBytes(8).toString("hex")}.yaml`;
  const content = `uri: ${JSON.stringify(uri)}\n`;
  if (CONTAINER) {
    const p = `/tmp/${name}`;
    await run("docker", ["exec", "-i", CONTAINER, "sh", "-c", `umask 077 && cat > ${p}`], { input: content, quiet: true });
    try {
      return await fn(p);
    } finally {
      await run("docker", ["exec", CONTAINER, "rm", "-f", p], { quiet: true }).catch(() => null);
    }
  }
  const p = path.join(os.tmpdir(), name);
  fs.writeFileSync(p, content, { mode: 0o600 });
  try {
    return await fn(p);
  } finally {
    fs.rmSync(p, { force: true });
  }
}

const tool = (bin, args) => (CONTAINER ? ["docker", ["exec", "-i", CONTAINER, bin, ...args]] : [bin, args]);

function stamp(d = new Date()) {
  // เวลาไทย YYYYMMDD-HHMMSS
  const t = new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString();
  return `${t.slice(0, 10).replace(/-/g, "")}-${t.slice(11, 19).replace(/:/g, "")}`;
}

const sizeText = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const backupsOf = (db) =>
  fs.existsSync(DIR)
    ? fs
        .readdirSync(DIR)
        .filter((f) => f.startsWith(`${db}-`) && /-\d{8}-\d{6}\.archive\.gz$/.test(f))
        .sort()
        .reverse()
    : [];

async function backup(info) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const file = path.join(DIR, `${info.db}-${stamp()}.archive.gz`);
  const part = `${file}.part`;
  log(`เริ่มสำรอง ${info.db}${CONTAINER ? ` ผ่าน container ${CONTAINER}` : ""}`);
  try {
    await withConfig(toolUri(info, Boolean(CONTAINER)), (cfg) => {
      const [cmd, args] = tool("mongodump", [`--config=${cfg}`, `--db=${info.db}`, "--archive", "--gzip"]);
      return run(cmd, args, { outputFile: part });
    });
  } catch (e) {
    fs.rmSync(part, { force: true });
    fail(`สำรองไม่สำเร็จ: ${e.message}`);
  }
  const size = fs.statSync(part).size;
  if (size === 0) {
    fs.rmSync(part, { force: true });
    fail("ไฟล์สำรองว่างเปล่า");
  }
  fs.renameSync(part, file);
  const old = backupsOf(info.db).slice(KEEP);
  for (const f of old) fs.rmSync(path.join(DIR, f), { force: true });
  log(`สำรองแล้ว: ${path.relative(process.cwd(), file) || file} (${sizeText(size)})${old.length ? ` ลบไฟล์เก่า ${old.length} ไฟล์` : ""} เก็บไว้ล่าสุด ${KEEP} ไฟล์`);
}

/** นับเอกสารแต่ละ collection ในระบบตอนนี้ (ผ่าน Prisma ด้วย DATABASE_URL ของแอป) */
async function liveCounts() {
  try {
    const { default: pkg } = await import("@prisma/client");
    // Prisma ใช้แค่ส่งคำสั่งดิบ: ชี้ไปฐานข้อมูลที่กำลังสำรอง (เว็บเช่าแพลน หรือ POS เมื่อใช้ --pos)
    const prisma = new pkg.PrismaClient({ datasources: { db: { url: SRC } } });
    try {
      const res = await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true });
      const names = (res.cursor?.firstBatch ?? []).map((c) => c.name).filter((n) => !n.startsWith("system."));
      const out = {};
      for (const n of names) out[n] = Number((await prisma.$runCommandRaw({ count: n })).n ?? 0);
      return out;
    } finally {
      await prisma.$disconnect();
    }
  } catch (e) {
    log(`นับข้อมูลในระบบไม่ได้ (ข้ามการเทียบ): ${String(e.message || e).split("\n")[0]}`);
    return null;
  }
}

async function verify(info, given) {
  const file = given ? path.resolve(given) : backupsOf(info.db)[0] && path.join(DIR, backupsOf(info.db)[0]);
  if (!file || !fs.existsSync(file)) fail(given ? `ไม่พบไฟล์ ${given}` : `ยังไม่มีไฟล์สำรองใน ${DIR}`);
  await run("docker", ["version", "--format", "{{.Server.Version}}"], { capture: true, quiet: true }).catch((e) => fail(`ต้องมี Docker เพื่อทดสอบกู้คืน: ${e.message}`));
  const name = `plan-rental-restore-test-${crypto.randomBytes(4).toString("hex")}`;
  log(`ทดสอบกู้คืน ${path.basename(file)} ลง container ชั่วคราว ${name} (${VERIFY_IMAGE}) ไม่แตะฐานข้อมูลจริง`);
  // ไม่เปิดพอร์ตออกนอก container เข้าถึงได้ผ่าน docker exec เท่านั้น
  await run("docker", ["run", "-d", "--rm", "--name", name, VERIFY_IMAGE, "--bind_ip", "127.0.0.1"], { capture: true, quiet: true }).catch((e) =>
    fail(`เปิด Mongo ชั่วคราวไม่ได้: ${e.message}`)
  );
  let error = null;
  try {
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      ready = await run("docker", ["exec", name, "mongosh", "--quiet", "--eval", "db.runCommand({ ping: 1 }).ok"], { capture: true, quiet: true })
        .then((o) => o.trim() === "1")
        .catch(() => false);
      if (!ready) await new Promise((r) => setTimeout(r, 1000));
    }
    if (!ready) throw new Error("Mongo ชั่วคราวไม่พร้อมภายใน 60 วินาที");
    await run("docker", ["exec", "-i", name, "mongorestore", "--archive", "--gzip", `--nsInclude=${info.db}.*`], { inputFile: file });
    const js = `const d = db.getSiblingDB(${JSON.stringify(info.db)}); const o = {}; for (const c of d.getCollectionNames().sort()) o[c] = d.getCollection(c).countDocuments({}); print(JSON.stringify(o))`;
    const restored = JSON.parse((await run("docker", ["exec", name, "mongosh", "--quiet", "--eval", js], { capture: true, quiet: true })).trim().split("\n").pop());
    const live = await liveCounts();
    const names = Array.from(new Set([...Object.keys(restored), ...Object.keys(live ?? {})])).sort();
    console.log(`\n  ${"collection".padEnd(26)}${"ในไฟล์สำรอง".padStart(12)}${live ? "ในระบบตอนนี้".padStart(14) : ""}`);
    for (const n of names) console.log(`  ${n.padEnd(26)}${String(restored[n] ?? "-").padStart(12)}${live ? String(live[n] ?? "-").padStart(14) : ""}`);
    const total = Object.values(restored).reduce((a, b) => a + b, 0);
    if (!Object.keys(restored).length) throw new Error("กู้คืนแล้วไม่พบ collection ใดเลย");
    const missing = live ? Object.keys(live).filter((n) => live[n] > 0 && !(n in restored)) : [];
    console.log("");
    if (missing.length) log(`คำเตือน: ในระบบมี collection ที่ไม่อยู่ในไฟล์สำรอง: ${missing.join(", ")} (ไฟล์อาจเก่ากว่าการเพิ่ม collection)`);
    log(`ทดสอบกู้คืนผ่าน: ${Object.keys(restored).length} collection, ${total} เอกสาร (ตัวเลขต่างจากระบบได้ถ้ามีข้อมูลใหม่หลังสำรอง)`);
  } catch (e) {
    error = e;
  } finally {
    // ลบ container ชั่วคราวทุกครั้ง (fail() ปิดโปรแกรมทันที จึงเรียกหลังลบเสร็จ)
    await run("docker", ["rm", "-f", name], { quiet: true, capture: true }).catch(() => null);
  }
  if (error) fail(`ทดสอบกู้คืนไม่ผ่าน: ${error.message}`);
}

if (!SRC) fail("ยังไม่ได้ตั้ง DATABASE_URL");
const info = parseUri(SRC);
if (!info.db) fail("DATABASE_URL ต้องมีชื่อฐานข้อมูล เช่น mongodb://.../plan_rental?...");
const vi = process.argv.indexOf("--verify");
if (vi >= 0) await verify(info, process.argv[vi + 1] && !process.argv[vi + 1].startsWith("--") ? process.argv[vi + 1] : undefined);
else await backup(info);
