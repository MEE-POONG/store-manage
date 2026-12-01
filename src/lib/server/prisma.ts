import { PrismaClient } from "@prisma/client";

// ใช้ PrismaClient ตัวเดียวทั้งแอป (กันสร้างซ้ำตอน hot reload ใน dev)
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    // ไม่ log error ของ query เอง: โค้ดจับ P2002 (ชน unique) โดยตั้งใจหลายจุด เช่น กัน webhook/โทเคนซ้ำ
    // error อื่น ๆ ถูก throw ต่อและไปโผล่ใน log ของ Next อยู่แล้ว
    log: ["warn"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
