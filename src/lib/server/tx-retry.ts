import { Prisma } from "@prisma/client";

/** MongoDB: transaction ชนกัน (write conflict) หรือติดล็อกชั่วคราว ลองใหม่ได้ */
export function isWriteConflict(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034";
}

/** ทำ transaction ซ้ำเมื่อชนกัน (Mongo write conflict) error อื่นโยนต่อทันที */
export async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!isWriteConflict(e) || i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 50 * (i + 1) + Math.random() * 50));
    }
  }
}
