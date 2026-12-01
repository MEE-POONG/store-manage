import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { prisma } from "./prisma";

/**
 * Session เก็บ token สุ่มใน cookie และเก็บ sha256 ของ token ใน DB
 * cookie ผูก host ของเว็บเช่าแพลนเท่านั้น (ไม่ตั้ง Domain จึงไม่แชร์ไปโดเมนร้าน/แอป POS):
 *   sp_owner    เจ้าของร้านบนเว็บเช่าแพลน (/account)
 *   sp_admin    ทีมงานบนหลังบ้าน (/admin)
 */
export const OWNER_COOKIE = "sp_owner";
export const ADMIN_COOKIE = "sp_admin";
export const SESSION_DAYS = 7;
export const ADMIN_SESSION_HOURS = 12;

export const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export async function createSession(data: { ownerId?: string; adminId?: string }, ttlMs?: number) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (ttlMs ?? SESSION_DAYS * 24 * 60 * 60 * 1000));
  await prisma.session.create({ data: { tokenHash: hashToken(token), expiresAt, ...data } });
  return { token, expiresAt };
}

export async function deleteSession(token: string | undefined) {
  if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export function setSessionCookie(
  res: NextResponse,
  name: string,
  token: string,
  expires: Date,
  sameSite: "lax" | "strict" = "lax"
) {
  res.cookies.set(name, token, {
    httpOnly: true,
    sameSite,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

export function clearSessionCookie(res: NextResponse, name: string) {
  res.cookies.set(name, "", { httpOnly: true, path: "/", maxAge: 0 });
}

async function sessionFromCookie(name: string) {
  const token = (await cookies()).get(name)?.value;
  if (!token) return null;
  const s = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { owner: true, admin: true },
  });
  if (!s || s.expiresAt.getTime() < Date.now()) return null;
  return s;
}

/** เจ้าของที่ login บนเว็บเช่าแพลน */
export async function getOwnerSession() {
  const s = await sessionFromCookie(OWNER_COOKIE);
  return s?.owner ?? null;
}

/** admin ที่ login และยังเปิดใช้งานอยู่ */
export async function getAdminSession() {
  const s = await sessionFromCookie(ADMIN_COOKIE);
  if (!s?.admin || !s.admin.isActive) return null;
  return s.admin;
}
