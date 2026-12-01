"use client";

import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { usePOS } from "@/context/POSContext";

/** ข้อความแจ้งผลการทำงาน (บันทึกสำเร็จ / ผิดพลาด / เกินลิมิตแพ็กเกจ) มุมล่างขวา */
export default function Toasts() {
  const { toasts, dismissToast, permissions } = usePOS();
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-20 z-[80] flex flex-col items-end gap-2 print:hidden lg:bottom-6 lg:right-6 lg:left-auto">
      {toasts.map((t) => {
        const Icon = t.tone === "error" ? XCircle : t.tone === "success" ? CheckCircle2 : Info;
        return (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-lg ${
              t.tone === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : t.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p>{t.message}</p>
              {t.manageUrl && permissions.canManageSettings && (
                <a href={t.manageUrl} className="mt-1.5 inline-flex rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700">
                  อัปเกรดแพ็กเกจ
                </a>
              )}
            </div>
            <button type="button" onClick={() => dismissToast(t.id)} className="rounded p-0.5 opacity-60 hover:opacity-100" aria-label="ปิด">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
