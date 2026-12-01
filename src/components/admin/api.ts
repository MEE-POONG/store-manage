/** เรียก API หลังบ้านแบบ JSON คืน { ok, data } (ไม่ throw) */
export async function adminCall<T = Record<string, unknown>>(
  url: string,
  method: "POST" | "PATCH",
  body: unknown
): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : { error: "เชื่อมต่อไม่ได้" };
  return { ok: Boolean(res?.ok && data.ok !== false), data };
}

export const inputCls =
  "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500";
export const labelCls = "block text-xs font-bold text-slate-600";
export const btnDark =
  "inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50";
export const btnLight =
  "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";
