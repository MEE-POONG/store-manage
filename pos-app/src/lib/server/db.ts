import { PrismaClient, Prisma } from "@sabaipos/pos-db";

// PrismaClient ของฐานข้อมูล POS ตัวเดียวทั้งแอป (กันสร้างซ้ำตอน hot reload)
const g = globalThis as unknown as { posPrisma?: PrismaClient };

export const db = g.posPrisma ?? new PrismaClient({ log: ["warn"] });
if (process.env.NODE_ENV !== "production") g.posPrisma = db;

export { Prisma };

export const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const isWriteConflict = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034";

/** transaction ของ Mongo ชนกันได้ (write conflict) ให้ลองใหม่ */
export async function withRetry<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!isWriteConflict(e) || i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 40 * (i + 1) + Math.random() * 60));
    }
  }
}
