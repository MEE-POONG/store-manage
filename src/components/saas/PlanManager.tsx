"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { formatBaht } from "@/lib/saas/plans";
import { useCardForm, type PayConfig } from "./PayClient";

export interface PlanOption {
  code: string;
  name: string;
  monthly: number; // บาท
  yearly: number;
  branches: number | null;
  features: string[];
}

/** จัดการแพ็กเกจของร้าน: เปลี่ยนแพลน (อัปเกรดทันที / เปลี่ยนรอบถัดไป), ยกเลิก, วิธีชำระ */
export default function PlanManager({
  tenantId,
  plans,
  current,
  config,
}: {
  tenantId: string;
  plans: PlanOption[];
  current: {
    planCode: string;
    cycle: "monthly" | "yearly";
    price: number; // บาท ต่อรอบ
    nextPlanCode: string | null;
    nextCycle: "monthly" | "yearly" | null;
    cancelAtPeriodEnd: boolean;
    periodEnd: string | null;
    method: "card" | "promptpay";
    hasSavedCard: boolean;
    canUpgrade: boolean; // สถานะปกติ (ไม่ค้างชำระ)
  };
  config: PayConfig;
}) {
  const router = useRouter();
  const [cycle, setCycle] = useState<"monthly" | "yearly">(current.nextCycle ?? current.cycle);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showCard, setShowCard] = useState(false);
  const cardForm = useCardForm(config);

  const post = async (key: string, body: Record<string, unknown>, okText: string) => {
    setBusy(key);
    setMsg(null);
    const res = await fetch("/api/account/subscription", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tenantId, ...body }),
    }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    setBusy(null);
    if (res?.ok) {
      setMsg({ ok: true, text: okText });
      router.refresh();
      return true;
    }
    setMsg({ ok: false, text: d.error || "ทำรายการไม่สำเร็จ" });
    return false;
  };

  const endTxt = current.periodEnd ? new Date(current.periodEnd).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium" }) : "-";
  const curPlan = plans.find((p) => p.code === current.planCode);

  return (
    <div className="space-y-6">
      {msg && (
        <p className={`rounded-xl p-3 text-sm font-semibold ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>{msg.text}</p>
      )}

      <section className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-extrabold">เปลี่ยนแพ็กเกจ</h2>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-bold">
            {(["monthly", "yearly"] as const).map((c) => (
              <button key={c} onClick={() => setCycle(c)} className={`rounded-lg px-3 py-1.5 ${cycle === c ? "bg-white shadow-sm" : "text-slate-500"}`}>
                {c === "monthly" ? "รายเดือน" : "รายปี"}
              </button>
            ))}
          </div>
        </div>
        {(current.nextPlanCode || current.nextCycle) && (
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            ตั้งเปลี่ยนเป็น {plans.find((p) => p.code === (current.nextPlanCode ?? current.planCode))?.name} (
            {(current.nextCycle ?? current.cycle) === "yearly" ? "รายปี" : "รายเดือน"}) มีผล {endTxt}{" "}
            <button disabled={!!busy} onClick={() => post("undo", { action: "schedule", planCode: current.planCode, cycle: current.cycle }, "ยกเลิกการเปลี่ยนแล้ว")} className="font-bold underline">
              ยกเลิกการเปลี่ยน
            </button>
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {plans.map((p) => {
            const price = cycle === "yearly" ? p.yearly : p.monthly;
            const isCurrent = p.code === current.planCode && cycle === current.cycle;
            const isNext = p.code === (current.nextPlanCode ?? "") && cycle === (current.nextCycle ?? current.cycle);
            const upgradeNow = cycle === current.cycle && price > current.price && current.canUpgrade;
            return (
              <div key={p.code} className={`rounded-2xl p-4 ring-1 ${isCurrent ? "bg-emerald-50 ring-emerald-300" : "ring-slate-200"}`}>
                <p className="font-extrabold">{p.name}</p>
                <p className="text-lg font-extrabold">{formatBaht(price)}<span className="text-xs font-semibold text-slate-500"> / {cycle === "yearly" ? "ปี" : "เดือน"}</span></p>
                <p className="text-xs text-slate-500">{p.branches == null ? "สาขาไม่จำกัด" : `สูงสุด ${p.branches} สาขา`}</p>
                <div className="mt-3">
                  {isCurrent ? (
                    <span className="inline-flex items-center gap-1 text-sm font-bold text-emerald-700"><Check className="h-4 w-4" /> แพ็กเกจปัจจุบัน</span>
                  ) : isNext ? (
                    <span className="text-sm font-bold text-amber-700">เริ่มรอบถัดไป</span>
                  ) : upgradeNow ? (
                    <Link href={`/account/pay/${tenantId}?upgrade=${p.code}`} className="inline-flex rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                      อัปเกรดทันที
                    </Link>
                  ) : (
                    <button
                      disabled={!!busy}
                      onClick={() => post(p.code + cycle, { action: "schedule", planCode: p.code, cycle }, `ตั้งเปลี่ยนเป็น ${p.name} ในรอบถัดไป (${endTxt}) แล้ว`)}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {busy === p.code + cycle && <Loader2 className="h-4 w-4 animate-spin" />} เปลี่ยนรอบถัดไป
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          อัปเกรดมีผลทันที จ่ายส่วนต่างตามวันที่เหลือ · ดาวน์เกรดหรือเปลี่ยนรายเดือน/รายปีมีผลรอบถัดไป · ดาวน์เกรดได้เมื่อสาขาที่เปิดอยู่ไม่เกินแพ็กเกจใหม่
          {curPlan ? "" : ""}
        </p>
      </section>

      <section className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h2 className="font-extrabold">วิธีชำระรอบถัดไป</h2>
        <p className="mt-1 text-sm text-slate-600">
          {current.method === "card" && current.hasSavedCard
            ? "ตัดบัตรที่บันทึกไว้อัตโนมัติเมื่อถึงวันต่ออายุ"
            : "จ่ายเองด้วยพร้อมเพย์หรือบัตร (ระบบส่งบิลทางอีเมลก่อนครบกำหนด 7 วัน)"}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => setShowCard((v) => !v)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
            {current.hasSavedCard ? "เปลี่ยนบัตร" : "เพิ่มบัตรเพื่อตัดอัตโนมัติ"}
          </button>
          {current.method === "card" && (
            <button disabled={!!busy} onClick={() => post("pp", { action: "use_promptpay" }, "เปลี่ยนเป็นจ่ายเองด้วยพร้อมเพย์แล้ว")} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              เลิกตัดบัตรอัตโนมัติ (จ่ายพร้อมเพย์เอง)
            </button>
          )}
        </div>
        {showCard && (
          <div className="mt-4 max-w-md rounded-2xl bg-slate-50 p-4">
            {cardForm.fields}
            <button
              disabled={!!busy}
              onClick={async () => {
                let extra: Record<string, string>;
                try {
                  extra = await cardForm.payload();
                } catch (e) {
                  setMsg({ ok: false, text: e instanceof Error ? e.message : "ข้อมูลบัตรไม่ถูกต้อง" });
                  return;
                }
                if (await post("card", { action: "change_card", ...extra }, "บันทึกบัตรใหม่แล้ว รอบถัดไปจะตัดบัตรนี้")) setShowCard(false);
              }}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              {busy === "card" && <Loader2 className="h-4 w-4 animate-spin" />} บันทึกบัตร
            </button>
          </div>
        )}
      </section>

      <section className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h2 className="font-extrabold">ยกเลิกแพ็กเกจ</h2>
        {current.cancelAtPeriodEnd ? (
          <>
            <p className="mt-1 text-sm text-rose-700">ตั้งยกเลิกไว้แล้ว ร้านจะใช้ได้ถึง {endTxt} แล้วหยุดต่ออายุ</p>
            <button disabled={!!busy} onClick={() => post("undo_cancel", { action: "undo_cancel" }, "ยกเลิกการยกเลิกแล้ว ร้านจะต่ออายุตามปกติ")} className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              ไม่ยกเลิกแล้ว ใช้งานต่อ
            </button>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-slate-600">ใช้งานได้จนถึง {endTxt} แล้วไม่ต่ออายุ ไม่มีการคืนเงินส่วนที่เหลือ</p>
            <button
              disabled={!!busy}
              onClick={() => {
                if (window.confirm("ยืนยันยกเลิกเมื่อสิ้นรอบ?")) void post("cancel", { action: "cancel" }, `ตั้งยกเลิกแล้ว ร้านใช้ได้ถึง ${endTxt}`);
              }}
              className="mt-3 rounded-xl border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              ยกเลิกเมื่อสิ้นรอบ
            </button>
          </>
        )}
      </section>
    </div>
  );
}
