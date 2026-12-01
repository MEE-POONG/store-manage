import { NextRequest, NextResponse } from "next/server";
import { verifySignature } from "@/lib/server/signature";
import { createTenant, tenantAction, tenantUsage, type Res } from "@/lib/server/provisioning";
import { slugFromHost } from "@/lib/server/host";

export const dynamic = "force-dynamic";

/**
 * Provisioning API ที่เว็บเช่าแพลนเรียก (สัญญา v1)
 *   POST  /internal/v1/tenants
 *   PATCH /internal/v1/tenants/{tenantId}/plan
 *   POST  /internal/v1/tenants/{tenantId}/suspend|resume|cancel
 *   GET   /internal/v1/tenants/{tenantId}/usage
 * ทุกคำขอต้องเซ็น HMAC (X-Pos-Timestamp / X-Pos-Signature) และไม่เปิดผ่านโดเมนหน้าร้าน
 */
async function route(req: NextRequest, method: string) {
  if (slugFromHost(req.headers.get("host"))) return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = method === "GET" ? "" : await req.text();
  if (body.length > 100_000) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const path = req.nextUrl.pathname + req.nextUrl.search;
  const bad = verifySignature(req.headers, method, path, body);
  if (bad) return NextResponse.json({ error: bad }, { status: 401 });
  let input: Record<string, unknown> = {};
  if (body) {
    try {
      input = JSON.parse(body);
    } catch {
      return NextResponse.json({ error: "invalid json" }, { status: 400 });
    }
  }
  const rid = req.headers.get("x-request-id") || req.headers.get("idempotency-key");
  const parts = req.nextUrl.pathname.split("/").filter(Boolean); // internal v1 tenants [id] [action]
  let r: Res = { status: 404, body: { error: "unknown endpoint" } };
  try {
    if (parts[2] === "tenants") {
      if (parts.length === 3 && method === "POST") r = await createTenant(input, rid);
      else if (parts.length === 5) {
        const id = decodeURIComponent(parts[3]);
        const action = parts[4];
        if (method === "GET" && action === "usage") r = await tenantUsage(id);
        else if (method === "PATCH" && action === "plan") r = await tenantAction(id, "plan", input, rid);
        else if (method === "POST" && ["suspend", "resume", "cancel"].includes(action)) r = await tenantAction(id, action, input, rid);
      }
    }
  } catch (e) {
    console.error("[internal-api]", e);
    r = { status: 500, body: { error: "internal error" } };
  }
  return NextResponse.json(r.body, { status: r.status, headers: { "cache-control": "no-store" } });
}

export const GET = (req: NextRequest) => route(req, "GET");
export const POST = (req: NextRequest) => route(req, "POST");
export const PATCH = (req: NextRequest) => route(req, "PATCH");
