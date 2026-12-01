import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { verifyPassword } from "@/lib/server/password";
import { classifyHost } from "@/lib/saas/hosts";
import { createSessionResponse } from "@/lib/server/auth";

export async function POST(req: NextRequest) {
  const info = classifyHost(req.headers.get("host"));
  if (info.kind !== "shop") return NextResponse.json({ error: "ไม่ใช่หน้าร้าน" }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");

  const tenant = await prisma.tenant.findUnique({ where: { slug: info.slug }, include: { owner: true } });
  const ok =
    tenant &&
    (tenant.status === "ACTIVE" || tenant.status === "PAST_DUE" || tenant.status === "PROVISIONING") &&
    tenant.owner.email === email &&
    verifyPassword(password, tenant.owner.passwordHash);
  if (!ok) return NextResponse.json({ error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" }, { status: 401 });
  return createSessionResponse(null, tenant.owner.id);
}
