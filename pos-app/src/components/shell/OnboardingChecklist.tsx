"use client";

import { CheckCircle2, Circle, KeyRound, PackagePlus, Settings, Users } from "lucide-react";
import { usePOS } from "@/context/POSContext";

/** ร้านใหม่ (ยังไม่มีสินค้า): รายการสิ่งที่ควรทำก่อนเริ่มขาย */
export default function OnboardingChecklist({ onGoto }: { onGoto?: (tab: "inventory" | "employees" | "settings") => void }) {
  const { shop, settings, currentEmployee, employees, permissions } = usePOS();
  const steps = [
    {
      done: !!settings.phone && !!settings.address,
      icon: Settings,
      title: "ตรวจข้อมูลร้านและหัวใบเสร็จ",
      desc: "ชื่อร้าน ที่อยู่ เลขผู้เสียภาษี พร้อมเพย์ และ VAT",
      tab: "settings" as const,
      show: permissions.canManageSettings,
    },
    {
      done: currentEmployee.hasPin,
      icon: KeyRound,
      title: "ตั้ง PIN ของคุณ",
      desc: "ใช้สลับผู้ใช้กลับมาเป็นคุณ และอนุมัติยกเลิกบิล",
      tab: "employees" as const,
      show: true,
    },
    {
      done: shop.usage.products > 0,
      icon: PackagePlus,
      title: "เพิ่มสินค้าแรก",
      desc: "ตั้งราคา บาร์โค้ด และจำนวนสต็อกเริ่มต้น",
      tab: "inventory" as const,
      show: permissions.canManageProducts,
    },
    {
      done: employees.length > 1,
      icon: Users,
      title: "เพิ่มพนักงาน",
      desc: `แพ็กเกจ ${shop.planName} ใช้ได้ ${shop.limits.employees ?? "ไม่จำกัด"} คน (รวมเจ้าของร้าน)`,
      tab: "employees" as const,
      show: permissions.canManageEmployees,
    },
  ].filter((s) => s.show);

  return (
    <div className="mx-auto max-w-xl py-6">
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-5">
        <h2 className="text-base font-extrabold text-slate-900">ยินดีต้อนรับสู่ {shop.name} 🎉</h2>
        <p className="mt-1 text-sm text-slate-600">ร้านของคุณพร้อมแล้ว ทำตามขั้นตอนด้านล่างเพื่อเริ่มขายสินค้าชิ้นแรก</p>
        <ol className="mt-4 space-y-2">
          {steps.map((s) => {
            const Icon = s.icon;
            return (
              <li key={s.title}>
                <button
                  type="button"
                  onClick={() => onGoto?.(s.tab)}
                  className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition hover:border-emerald-400 hover:bg-emerald-50/50"
                >
                  {s.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" /> : <Circle className="h-5 w-5 shrink-0 text-slate-300" />}
                  <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-bold ${s.done ? "text-slate-400 line-through" : "text-slate-800"}`}>{s.title}</span>
                    <span className="block truncate text-xs text-slate-500">{s.desc}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {!permissions.canManageProducts && (
          <p className="mt-4 text-xs text-slate-500">ร้านยังไม่มีสินค้า ให้เจ้าของร้านหรือผู้จัดการเพิ่มสินค้าก่อนเริ่มขาย</p>
        )}
      </div>
    </div>
  );
}
