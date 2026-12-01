import { signHeaders } from "./signature";
import { PosError, type PosClient } from "./types";

/**
 * เรียก POS จริงผ่าน HTTP ตามสัญญา v1 (docs/pos-contract.yaml)
 * POS_API_URL เช่น http://127.0.0.1:3001 (tools/mock-pos) / production: https://pos-internal.tech.com
 */
const TIMEOUT_MS = 10_000;

function baseUrl() {
  return (process.env.POS_API_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
}

async function call<T>(method: string, path: string, body: unknown, requestId?: string): Promise<T> {
  const text = body === undefined ? "" : JSON.stringify(body);
  const headers: Record<string, string> = {
    ...signHeaders(method, path, text),
    accept: "application/json",
    "X-Pos-Contract": "1",
  };
  if (text) headers["content-type"] = "application/json";
  if (requestId) {
    headers["X-Request-Id"] = requestId;
    headers["Idempotency-Key"] = requestId;
  }
  let res: Response;
  try {
    res = await fetch(baseUrl() + path, {
      method,
      headers,
      body: text || undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new PosError(`เชื่อมต่อ POS ไม่ได้: ${e instanceof Error ? e.message : String(e)}`, null, true);
  }
  const raw = await res.text();
  let data: unknown = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    /* ไม่ใช่ JSON */
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error || raw.slice(0, 200) || res.statusText;
    // 408/409(กำลังทำอยู่)/425/429/5xx ลองใหม่ได้, 4xx อื่น = ผิดสัญญา
    const retryable = res.status >= 500 || [408, 409, 425, 429].includes(res.status);
    throw new PosError(`POS ${method} ${path} -> ${res.status}: ${msg}`, res.status, retryable);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const httpPosClient: PosClient = {
  name: "http",
  async createTenant(input, o) {
    const r = await call<{ posTenantRef?: string }>("POST", "/internal/v1/tenants", input, o.requestId);
    if (!r?.posTenantRef) throw new PosError("POS ไม่ได้ส่ง posTenantRef กลับมา", 200, false);
    return { posTenantRef: String(r.posTenantRef) };
  },
  async updatePlan(id, input, o) {
    await call("PATCH", `/internal/v1/tenants/${enc(id)}/plan`, input, o.requestId);
  },
  async suspend(id, input, o) {
    await call("POST", `/internal/v1/tenants/${enc(id)}/suspend`, input, o.requestId);
  },
  async resume(id, input, o) {
    await call("POST", `/internal/v1/tenants/${enc(id)}/resume`, input, o.requestId);
  },
  async cancel(id, input, o) {
    await call("POST", `/internal/v1/tenants/${enc(id)}/cancel`, input, o.requestId);
  },
  async getUsage(id) {
    const r = await call<{ activeBranches: number; employees: number; products: number }>(
      "GET",
      `/internal/v1/tenants/${enc(id)}/usage`,
      undefined
    );
    return { activeBranches: Number(r.activeBranches) || 0, employees: Number(r.employees) || 0, products: Number(r.products) || 0 };
  },
};
