"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

type Action = "suspend" | "resume" | "extend" | "note" | "retry";

const LABEL: Record<Action, string> = {
  suspend: "ระงับร้าน",
  resume: "เปิดร้านอีกครั้ง",
  extend: "ขยายวันหมดอายุ",
  note: "บันทึกโน้ตภายใน",
  retry: "ส่งงานให้ POS ใหม่",
};

/** ปุ่มคำสั่ง admin: ทุกคำสั่งต้องกรอกเหตุผล (ลง audit log) ปุ่มที่ไม่มีสิทธิ์จะกดไม่ได้ และ API ก็ตรวจซ้ำ */
export default function TenantActions({
  tenantId,
  status,
  hasPeriod,
  notes,
  retryableJobs,
  allowed,
}: {
  tenantId: string;
  status: string;
  hasPeriod: boolean;
  notes: string;
  /** งานส่งให้ POS ที่ล้มเหลวหรือรอลองใหม่ */
  retryableJobs: number;
  allowed: Record<Action, boolean>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState(7);
  const [note, setNote] = useState(notes);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const applicable: Record<Action, boolean> = {
    suspend: ["ACTIVE", "PAST_DUE", "PROVISIONING"].includes(status),
    resume: status === "SUSPENDED",
    extend: hasPeriod,
    note: true,
    retry: retryableJobs > 0,
  };

  const run = async () => {
    if (!open) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch(`/api/admin/tenants/${tenantId}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: open, reason, days, note }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (res?.ok) {
      setMsg({ ok: true, text: `${LABEL[open]} เรียบร้อย` });
      setOpen(null);
      setReason("");
      router.refresh();
    } else {
      setMsg({ ok: false, text: data.error || "ทำรายการไม่สำเร็จ" });
    }
  };

  const inputCls = "mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500";

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(LABEL) as Action[]).map((a) => {
          const disabled = !allowed[a] || !applicable[a];
          return (
            <button
              key={a}
              type="button"
              disabled={disabled}
              title={!allowed[a] ? "สิทธิ์ของคุณทำรายการนี้ไม่ได้" : !applicable[a] ? "ใช้กับสถานะร้านตอนนี้ไม่ได้" : ""}
              onClick={() => {
                setOpen(a);
                setMsg(null);
              }}
              className={`rounded-xl px-3 py-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
                a === "suspend" ? "bg-rose-600 text-white hover:bg-rose-700" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              } ${open === a ? "ring-2 ring-emerald-500" : ""}`}
            >
              {LABEL[a]}
            </button>
          );
        })}
      </div>
      {!allowed.suspend && <p className="mt-2 text-xs text-slate-500">บัญชีของคุณดูข้อมูลได้อย่างเดียว</p>}

      {open && (
        <div className="mt-4 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
          <p className="text-sm font-extrabold">{LABEL[open]}</p>
          {open === "extend" && (
            <>
              <label className="mt-3 block text-xs font-bold text-slate-600">จำนวนวัน (1-90)</label>
              <input type="number" min={1} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} className={inputCls} />
            </>
          )}
          {open === "note" && (
            <>
              <label className="mt-3 block text-xs font-bold text-slate-600">โน้ต (เห็นเฉพาะทีมงาน)</label>
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
            </>
          )}
          <label className="mt-3 block text-xs font-bold text-slate-600">เหตุผล (บังคับ บันทึกใน audit log)</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} placeholder="เช่น ลูกค้าแจ้งปิดร้านชั่วคราว" />
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy || reason.trim().length < 3}
              onClick={run}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} ยืนยัน
            </button>
            <button type="button" onClick={() => setOpen(null)} className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200">
              ยกเลิก
            </button>
          </div>
        </div>
      )}
      {msg && <p className={`mt-3 text-sm font-semibold ${msg.ok ? "text-emerald-700" : "text-rose-600"}`}>{msg.text}</p>}
    </div>
  );
}
