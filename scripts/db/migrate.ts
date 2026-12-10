/**
 * ตัวรัน data migration (Prisma + Mongo ไม่มี prisma migrate)
 * - อ่านไฟล์ใน prisma/data-migrations ที่ชื่อขึ้นต้นด้วยตัวเลข เช่น 0001_xxx.ts เรียงตามชื่อ
 * - ข้ามไฟล์ที่เคยรันแล้ว (บันทึกใน collection saas_migrations)
 * - ไฟล์ที่รันแล้วห้ามแก้ ให้เขียนไฟล์ใหม่แทน
 * ใช้: npm run db:migrate   ดูสถานะอย่างเดียว: npm run db:migrate -- --status
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";

export interface DataMigration {
  description: string;
  up: (prisma: PrismaClient) => Promise<void>;
}

const DIR = path.join(process.cwd(), "prisma", "data-migrations");
const prisma = new PrismaClient();

async function main() {
  const statusOnly = process.argv.includes("--status");
  const files = fs.existsSync(DIR)
    ? fs.readdirSync(DIR).filter((f) => /^\d{4}_[\w-]+\.ts$/.test(f)).sort()
    : [];
  const applied = new Set((await prisma.dataMigration.findMany()).map((m) => m.id));

  const pending = files.filter((f) => !applied.has(f.replace(/\.ts$/, "")));
  console.log(`migrations: ทั้งหมด ${files.length}, รันแล้ว ${files.length - pending.length}, รอรัน ${pending.length}`);
  if (statusOnly) {
    for (const f of pending) console.log(`  รอรัน ${f}`);
    return;
  }

  for (const file of pending) {
    const id = file.replace(/\.ts$/, "");
    const mod = (await import(pathToFileURL(path.join(DIR, file)).href)) as { default: DataMigration };
    const m = mod.default;
    if (!m || typeof m.up !== "function") throw new Error(`${file}: ต้อง export default { description, up }`);
    console.log(`  รัน ${id}: ${m.description}`);
    await m.up(prisma);
    // บันทึกหลังรันสำเร็จเท่านั้น ถ้าล้มจะรันใหม่ได้ (จึงต้องเขียน up ให้รันซ้ำได้ปลอดภัย)
    await prisma.dataMigration.create({ data: { id } });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
