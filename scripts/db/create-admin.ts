/**
 * เพิ่ม admin จาก command line (ก่อนมีหน้าจัดการ admin ในเฟส 6)
 *   npm run admin:create -- <email> <SUPER|SUPPORT|VIEWER> [ชื่อ]
 * รหัสผ่าน: ใช้ ADMIN_NEW_PASSWORD ถ้าตั้งไว้ ไม่งั้นสุ่มและพิมพ์ออกหน้าจอครั้งเดียว
 * ถ้าอีเมลนี้มีอยู่แล้ว จะไม่แก้ไขอะไร
 */
import crypto from "node:crypto";
import { PrismaClient, type AdminRole } from "@prisma/client";
import { hashPassword } from "../../src/lib/server/password";

const prisma = new PrismaClient();
const ROLES: AdminRole[] = ["SUPER", "SUPPORT", "VIEWER"];

async function main() {
  const [emailArg, roleArg, ...nameParts] = process.argv.slice(2);
  const email = String(emailArg || "").trim().toLowerCase();
  const role = String(roleArg || "").toUpperCase() as AdminRole;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !ROLES.includes(role)) {
    console.error("ใช้: npm run admin:create -- <email> <SUPER|SUPPORT|VIEWER> [ชื่อ]");
    process.exit(1);
  }
  if (await prisma.adminUser.findUnique({ where: { email } })) {
    console.log(`มี admin ${email} อยู่แล้ว ไม่ได้แก้ไข`);
    return;
  }
  let password = process.env.ADMIN_NEW_PASSWORD || "";
  const generated = !password;
  if (generated) password = crypto.randomBytes(12).toString("base64url");
  if (password.length < 8) throw new Error("รหัสผ่านต้องยาวอย่างน้อย 8 ตัว");
  await prisma.adminUser.create({
    data: { email, role, name: nameParts.join(" ") || email.split("@")[0], passwordHash: hashPassword(password) },
  });
  console.log(`สร้าง admin ${email} (${role}) แล้ว`);
  if (generated) console.log(`รหัสผ่าน (แสดงครั้งเดียว): ${password}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
