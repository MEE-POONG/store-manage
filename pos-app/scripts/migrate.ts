/**
 * ตั้งค่า/อัปเดตฐานข้อมูลแอป POS (ใช้ทั้งเครื่องนักพัฒนาและ server จริง รันซ้ำได้ปลอดภัย)
 *   npm run pos:db:setup     = prisma db push (โครงสร้าง + index) แล้วรันไฟล์นี้
 *   npm run pos:db:migrate   = รันไฟล์นี้อย่างเดียว   (--status = ดูสถานะ)
 *
 * ทำ 2 อย่าง
 *  1. data migrations ใน pos-app/prisma/data-migrations (ไฟล์ NNNN_xxx.ts ที่ยังไม่เคยรัน เรียงตามชื่อ)
 *  2. ตั้ง TTL index ให้ข้อมูลชั่วคราว (session ที่หมดอายุ, jti ของ handoff) ลบเองอัตโนมัติ
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PrismaClient } from "@sabaipos/pos-db";

export interface DataMigration {
  description: string;
  up: (prisma: PrismaClient) => Promise<void>;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(here, "..", "prisma", "data-migrations");
const prisma = new PrismaClient();

/** แปลง index ธรรมดาบน expiresAt (สร้างโดย db push) เป็น TTL ทุกครั้งที่รัน (db push อาจสร้าง index ใหม่ทับ) */
async function ensureTtl(collection: string) {
  try {
    await prisma.$runCommandRaw({ collMod: collection, index: { keyPattern: { expiresAt: 1 }, expireAfterSeconds: 0 } });
    console.log(`  TTL index: ${collection}.expiresAt พร้อม`);
  } catch (e) {
    // MongoDB เก่ากว่า 5.1 แปลงไม่ได้: แอปลบข้อมูลหมดอายุเองอยู่แล้ว ไม่ถือว่าล้มเหลว
    console.warn(`  TTL index ${collection}: ข้าม (${e instanceof Error ? e.message.split("\n")[0] : e})`);
  }
}

async function main() {
  const statusOnly = process.argv.includes("--status");
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /^\d{4}_[\w-]+\.ts$/.test(f)).sort() : [];
  const applied = new Set((await prisma.dataMigration.findMany()).map((m) => m.id));
  const pending = files.filter((f) => !applied.has(f.replace(/\.ts$/, "")));
  console.log(`POS migrations: ทั้งหมด ${files.length}, รันแล้ว ${files.length - pending.length}, รอรัน ${pending.length}`);
  if (statusOnly) {
    for (const f of pending) console.log(`  รอรัน ${f}`);
    return;
  }
  for (const file of pending) {
    const id = file.replace(/\.ts$/, "");
    const mod = (await import(pathToFileURL(path.join(DIR, file)).href)) as { default: DataMigration };
    if (!mod.default || typeof mod.default.up !== "function") throw new Error(`${file}: ต้อง export default { description, up }`);
    console.log(`  รัน ${id}: ${mod.default.description}`);
    await mod.default.up(prisma);
    await prisma.dataMigration.create({ data: { id } });
  }
  await ensureTtl("PosSession");
  await ensureTtl("UsedHandoff");
  const shops = await prisma.shop.count();
  console.log(`ฐานข้อมูล POS พร้อม (ร้านทั้งหมด ${shops})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
