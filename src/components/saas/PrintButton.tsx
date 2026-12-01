"use client";

import { Printer } from "lucide-react";

export default function PrintButton() {
  return (
    <button
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 print:hidden"
    >
      <Printer className="h-4 w-4" /> พิมพ์ / บันทึกเป็น PDF
    </button>
  );
}
