"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { adminCall, btnDark, btnLight, inputCls, labelCls } from "./api";

/** คืนเงิน (Super admin) พร้อมออกใบลดหนี้อัตโนมัติ */
export default function RefundButton({
  paymentId,
  remaining,
  tenantName,
  allowed,
}: {
  paymentId: string;
  remaining: number; // สตางค์
  tenantName: string;
  allowed: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState((remaining / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [cancelTenant, setCancelTenant] = useState(false);
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; cn?: string | null } | null>(null);

  if (!allowed || remaining <= 0) return null;
  const run = async () => {
    const baht = Number(amount);
    setBusy(true);
    setMsg(null);
    const { ok, data } = await adminCall<{ result?: { creditNote: string | null; creditNoteId: string | null } }>(
      `/api/admin/payments/${paymentId}/refund`,
      "POST",
      { amount: Math.round(baht * 100), reason, cancelTenant, manual }
    );
    setBusy(false);
    if (ok) {
      setMsg({ ok: true, text: `คืนเงินแล้ว${data.result?.creditNote ? ` · ใบลดหนี้ ${data.result.creditNote}` : ""}`, cn: data.result?.creditNoteId });
      setOpen(false);
      router.refresh();
    } else setMsg({ ok: false, text: data.error || "คืนเงินไม่สำเร็จ" });
  };

  return (
    <div>
      {!open && (
        <button type="button" className={btnLight} onClick={() => setOpen(true)}>
          คืนเงิน
        </button>
      )}
      {open && (
        <div className="mt-2 w-72 rounded-2xl bg-slate-50 p-3 text-left ring-1 ring-slate-200">
          <label className={labelCls}>ยอดคืน (บาท) สูงสุด {(remaining / 100).toFixed(2)}</label>
          <input type="number" step="0.01" min={1} max={remaining / 100} value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} />
          <label className={`${labelCls} mt-2`}>เหตุผล (บังคับ แสดงในใบลดหนี้)</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} placeholder="เช่น ลูกค้าขอยกเลิกภายใน 7 วัน" />
          <label className="mt-2 flex items-center gap-2 text-xs font-bold text-slate-600">
            <input type="checkbox" checked={cancelTenant} onChange={(e) => setCancelTenant(e.target.checked)} />
            ยกเลิกร้านทันที (ปิดร้านใน POS)
          </label>
          <label className="mt-1 flex items-start gap-2 text-xs font-bold text-slate-600">
            <input type="checkbox" className="mt-0.5" checked={manual} onChange={(e) => setManual(e.target.checked)} />
            คืนเงินเองนอกระบบแล้ว (เช่น โอนคืนรายการพร้อมเพย์) บันทึกและออกใบลดหนี้อย่างเดียว
          </label>
          <p className="mt-2 text-xs text-slate-500">
            คืน {(Number(amount) || 0).toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท ให้ร้าน {tenantName}
            {cancelTenant ? " และยกเลิกร้าน" : ""} · ทำแล้วย้อนกลับไม่ได้
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={busy || reason.trim().length < 3 || !(Number(amount) >= 1)} onClick={run} className={btnDark}>
              {busy ? "กำลังคืนเงิน..." : "ยืนยันคืนเงิน"}
            </button>
            <button type="button" className={btnLight} onClick={() => setOpen(false)}>ยกเลิก</button>
          </div>
        </div>
      )}
      {msg && (
        <p className={`mt-1 text-xs font-bold ${msg.ok ? "text-emerald-700" : "text-rose-600"}`}>
          {msg.text}
          {msg.cn && <a className="ml-1 underline" href={`/admin/invoices/${msg.cn}`}>เปิดใบลดหนี้</a>}
        </p>
      )}
    </div>
  );
}
