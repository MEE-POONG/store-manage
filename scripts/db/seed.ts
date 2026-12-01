/**
 * Seed ข้อมูลตั้งต้น (รันซ้ำได้ ไม่สร้างซ้ำ)
 * - แพลน: upsert จาก src/lib/saas/plans.ts (ราคาแปลงเป็นสตางค์)
 * - Super admin คนแรก: สร้างเมื่อยังไม่มี admin เลย จาก ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD
 *   ถ้าไม่ได้ตั้งรหัสผ่าน จะสุ่มให้และพิมพ์ออกหน้าจอครั้งเดียว
 */
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PLANS } from "../../src/lib/saas/plans";
import { hashPassword } from "../../src/lib/server/password";

const prisma = new PrismaClient();

async function seedPlans() {
  for (let i = 0; i < PLANS.length; i++) {
    const p = PLANS[i];
    const data = {
      name: p.name,
      tagline: p.tagline,
      monthlyPrice: p.monthlyPrice * 100,
      yearlyPrice: p.yearlyPrice * 100,
      limits: p.quota,
      features: p.features,
      highlight: Boolean(p.highlight),
      sortOrder: i,
    };
    // ถ้ามีแพลนนี้แล้ว ไม่ทับราคา/ข้อมูลที่ admin อาจแก้ไว้
    const existing = await prisma.plan.findUnique({ where: { code: p.id } });
    if (existing) {
      console.log(`  plan ${p.id}: มีอยู่แล้ว ข้าม`);
      continue;
    }
    await prisma.plan.create({ data: { code: p.id, ...data } });
    console.log(`  plan ${p.id}: สร้างแล้ว`);
  }
}

async function seedSuperAdmin() {
  const count = await prisma.adminUser.count();
  if (count > 0) {
    console.log(`  admin: มีอยู่แล้ว ${count} คน ข้าม`);
    return;
  }
  const email = (process.env.ADMIN_BOOTSTRAP_EMAIL || "admin@example.com").trim().toLowerCase();
  let password = process.env.ADMIN_BOOTSTRAP_PASSWORD || "";
  const generated = !password;
  if (generated) password = crypto.randomBytes(12).toString("base64url");
  await prisma.adminUser.create({
    data: { email, name: "Super admin", passwordHash: hashPassword(password), role: "SUPER" },
  });
  console.log(`  admin: สร้าง Super admin ${email}`);
  if (generated) {
    console.log(`  รหัสผ่านที่สุ่มให้ (แสดงครั้งเดียว จดไว้แล้วเปลี่ยนภายหลัง): ${password}`);
  }
}

async function main() {
  console.log("seed:");
  await seedPlans();
  await seedSuperAdmin();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
