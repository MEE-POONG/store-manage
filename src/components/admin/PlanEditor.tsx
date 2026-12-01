"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { adminCall, btnDark, btnLight, inputCls, labelCls } from "./api";

export interface PlanForm {
  code: string;
  name: string;
  tagline: string;
  monthlyPrice: string; // บาท
  yearlyPrice: string;
  branches: string;
  employees: string;
  products: string;
  features: string; // บรรทัดละข้อ
  highlight: boolean;
  isActive: boolean;
  sortOrder: string;
}

export const EMPTY_PLAN: PlanForm = {
  code: "",
  name: "",
  tagline: "",
  monthlyPrice: "",
  yearlyPrice: "",
  branches: "",
  employees: "",
  products: "",
  features: "",
  highlight: false,
  isActive: true,
  sortOrder: "10",
};

/** ฟอร์มสร้าง/แก้แพ็กเกจ (Super admin) */
export default function PlanEditor({ initial, isNew, subscribers }: { initial: PlanForm; isNew?: boolean; subscribers?: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<PlanForm>(initial);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = <K extends keyof PlanForm>(k: K, v: PlanForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const priceChanged = !isNew && (f.monthlyPrice !== initial.monthlyPrice || f.yearlyPrice !== initial.yearlyPrice);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const body = { ...f, reason, features: f.features.split("\n") };
    const { ok, data } = isNew
      ? await adminCall("/api/admin/plans", "POST", body)
      : await adminCall<{ locked?: number; pushed?: number }>(`/api/admin/plans/${initial.code}`, "PATCH", body);
    setBusy(false);
    if (ok) {
      const d = data as { locked?: number; pushed?: number };
      const extra = [d.locked ? `ล็อกราคาเดิมให้ ${d.locked} ร้าน` : "", d.pushed ? `ส่งโควตาใหม่ให้ POS ${d.pushed} ร้าน` : ""].filter(Boolean).join(" · ");
      setMsg({ ok: true, text: `บันทึกแล้ว${extra ? ` (${extra})` : ""}` });
      setOpen(false);
      setReason("");
      if (isNew) setF(EMPTY_PLAN);
      router.refresh();
    } else setMsg({ ok: false, text: data.error || "บันทึกไม่สำเร็จ" });
  };

  const field = (k: keyof PlanForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className={labelCls}>{label}</label>
      <input value={String(f[k])} onChange={(e) => set(k, e.target.value as never)} className={inputCls} {...props} />
    </div>
  );

  return (
    <div>
      {!open && (
        <button type="button" className={isNew ? btnDark : btnLight} onClick={() => setOpen(true)}>
          {isNew ? "+ เพิ่มแพ็กเกจ" : "แก้ไข"}
        </button>
      )}
      {open && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
          <div className="grid gap-3 sm:grid-cols-3">
            {isNew && field("code", "รหัส (a-z 0-9 -) แก้ภายหลังไม่ได้", { placeholder: "เช่น enterprise" })}
            {field("name", "ชื่อแพ็กเกจ")}
            {field("tagline", "คำอธิบายสั้น")}
            {field("monthlyPrice", "ราคารายเดือน (บาท รวม VAT)", { type: "number", step: "1" })}
            {field("yearlyPrice", "ราคารายปี (บาท รวม VAT)", { type: "number", step: "1" })}
            {field("sortOrder", "ลำดับแสดง", { type: "number" })}
            {field("branches", "สาขาสูงสุด (ว่าง = ไม่จำกัด)", { type: "number" })}
            {field("employees", "พนักงานสูงสุด (ว่าง = ไม่จำกัด)", { type: "number" })}
            {field("products", "สินค้าสูงสุด (ว่าง = ไม่จำกัด)", { type: "number" })}
          </div>
          <label className={`${labelCls} mt-3`}>จุดเด่น (บรรทัดละข้อ)</label>
          <textarea rows={4} value={f.features} onChange={(e) => set("features", e.target.value)} className={inputCls} />
          <div className="mt-3 flex flex-wrap gap-4 text-sm font-bold text-slate-600">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.highlight} onChange={(e) => set("highlight", e.target.checked)} /> แนะนำ (ไฮไลต์)</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} /> เปิดขาย (ปิด = ซ่อนจากหน้าเว็บ ร้านเดิมใช้ต่อได้)</label>
          </div>
          {priceChanged && (
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">
              ราคาใหม่ใช้กับร้านที่สมัครหลังจากนี้ ร้านเดิม{subscribers ? ` ${subscribers} ร้าน` : ""}ยังจ่ายราคาเดิมทุกรอบ
              (ยกเว้นตอนเปลี่ยนแพ็กเกจ/รอบบิลเอง)
            </p>
          )}
          <label className={`${labelCls} mt-3`}>เหตุผล (บังคับ บันทึกใน audit log)</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={busy || reason.trim().length < 3} onClick={save} className={btnDark}>
              {busy ? "กำลังบันทึก..." : "บันทึก"}
            </button>
            <button type="button" className={btnLight} onClick={() => { setOpen(false); setF(initial); }}>ยกเลิก</button>
          </div>
        </div>
      )}
      {msg && <p className={`mt-2 text-xs font-bold ${msg.ok ? "text-emerald-700" : "text-rose-600"}`}>{msg.text}</p>}
    </div>
  );
}
