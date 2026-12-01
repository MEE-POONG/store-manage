import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import type { Employee, PosSession, Shop } from "@sabaipos/pos-db";
import { db } from "./db";
import { isProd } from "./env";

/**
 * session ของเครื่อง POS: cookie "pos_sid" ผูก host ของร้าน (ไม่ตั้ง Domain จึงไม่ข้ามไปร้านอื่น)
 * ฐานข้อมูลเก็บแค่ sha256 ของ token และผูก shopId ไว้ ใช้ cookie ของร้านอื่นไม่ได้
 */
export const COOKIE = "pos_sid";
const TTL_MS = 12 * 60 * 60 * 1000;

const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export function cookieOptions(maxAgeSec: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: isProd(), path: "/", maxAge: maxAgeSec };
}

export async function createSession(input: {
  shopId: string;
  employeeId: string;
  branchId: string;
  method: "handoff" | "pin";
  userAgent?: string;
}): Promise<{ token: string; maxAgeSec: number }> {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.posSession.create({
    data: {
      tokenHash: hashToken(token),
      shopId: input.shopId,
      loginEmployeeId: input.employeeId,
      employeeId: input.employeeId,
      branchId: input.branchId,
      method: input.method,
      userAgent: (input.userAgent || "").slice(0, 200),
      expiresAt: new Date(Date.now() + TTL_MS),
    },
  });
  // เก็บกวาด session หมดอายุ
  void db.posSession.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
  return { token, maxAgeSec: TTL_MS / 1000 };
}

export interface SessionCtx {
  session: PosSession;
  employee: Employee;
}

/** session ของร้านนี้จาก cookie (ไม่ผ่าน = null) */
export async function readSession(shop: Shop): Promise<SessionCtx | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token || token.length < 20) return null;
  const session = await db.posSession.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!session || session.shopId !== shop.id || session.expiresAt < new Date()) return null;
  const employee = await db.employee.findFirst({
    where: { id: session.employeeId, shopId: shop.id, isActive: true, deletedAt: null },
  });
  if (!employee) {
    // ผู้ใช้ปัจจุบันถูกปิด: ถอยกลับไปผู้ที่ล็อกอินเครื่อง ถ้ายังใช้งานได้
    const login = await db.employee.findFirst({
      where: { id: session.loginEmployeeId, shopId: shop.id, isActive: true, deletedAt: null },
    });
    if (!login) return null;
    const s = await db.posSession.update({ where: { id: session.id }, data: { employeeId: login.id } });
    return { session: s, employee: login };
  }
  if (Date.now() - session.lastSeenAt.getTime() > 60_000)
    void db.posSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return { session, employee };
}

export async function destroySession() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (token) await db.posSession.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export async function userAgent() {
  return (await headers()).get("user-agent") || "";
}
