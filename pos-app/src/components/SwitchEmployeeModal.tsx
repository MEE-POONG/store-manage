"use client";

import React, { useEffect, useState } from "react";
import { ROLE_LABELS, usePOS } from "@/context/POSContext";
import { Employee } from "@/types/pos";
import { AlertTriangle, Delete, KeyRound, Loader2, UserCheck, X } from "lucide-react";

/** สลับผู้ใช้บนเครื่องนี้ด้วย PIN (server ตรวจ PIN และสิทธิ์สาขา) + เปลี่ยน PIN ของตัวเอง */
export default function SwitchEmployeeModal() {
  const { isSwitchEmployeeModalOpen, closeSwitchEmployeeModal, employees, currentEmployee, switchEmployee, changeMyPin, branch } = usePOS();

  const staff = employees.filter((e) => e.isActive && (e.role === "owner" || e.branchIds.includes(branch.id)));
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [pin, setPin] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"switch" | "change">("switch");
  const [newPin, setNewPin] = useState("");
  const [newPin2, setNewPin2] = useState("");

  useEffect(() => {
    if (isSwitchEmployeeModalOpen) {
      setSelectedEmp(currentEmployee);
      setPin("");
      setErrorMsg(null);
      setMode("switch");
      setNewPin("");
      setNewPin2("");
    }
  }, [isSwitchEmployeeModalOpen, currentEmployee]);

  if (!isSwitchEmployeeModalOpen) return null;

  const submit = async (value: string) => {
    if (!selectedEmp || busy) return;
    if (value.length < 4) return setErrorMsg("PIN ต้องมี 4-6 หลัก");
    setBusy(true);
    const res = await switchEmployee(selectedEmp.id, value, false);
    setBusy(false);
    if (res.ok) closeSwitchEmployeeModal();
    else {
      setErrorMsg(res.message || "รหัส PIN ไม่ถูกต้อง");
      setTimeout(() => setPin(""), 300);
    }
  };

  const handleDigitClick = (digit: string) => {
    setErrorMsg(null);
    if (pin.length >= 6 || busy) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === 6) void submit(next);
  };

  const quickSwitch = async (emp: Employee) => {
    setBusy(true);
    const res = await switchEmployee(emp.id, "", true);
    setBusy(false);
    if (res.ok) closeSwitchEmployeeModal();
  };

  const saveNewPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(newPin)) return setErrorMsg("PIN ต้องเป็นตัวเลข 4-6 หลัก");
    if (newPin !== newPin2) return setErrorMsg("PIN ทั้งสองช่องไม่ตรงกัน");
    setBusy(true);
    const r = await changeMyPin(newPin);
    setBusy(false);
    if (r.ok) closeSwitchEmployeeModal();
    else setErrorMsg(r.message || "เปลี่ยน PIN ไม่สำเร็จ");
  };

  const isOwner = currentEmployee.role === "owner";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">{mode === "switch" ? "สลับผู้ใช้งาน" : "เปลี่ยน PIN ของฉัน"}</h2>
              <p className="text-xs text-slate-400">
                {mode === "switch" ? "เลือกพนักงานแล้วกดรหัส PIN เพื่อใช้งานตามสิทธิ์ตำแหน่ง" : `${currentEmployee.name} · PIN 4-6 หลัก ห้ามซ้ำกับคนอื่นในร้าน`}
              </p>
            </div>
          </div>
          <button type="button" onClick={closeSwitchEmployeeModal} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode === "change" ? (
          <form onSubmit={saveNewPin} className="space-y-3 p-5">
            {errorMsg && <p className="rounded-xl bg-rose-100 px-3 py-2 text-xs font-bold text-rose-700">{errorMsg}</p>}
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="PIN ใหม่"
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-center text-lg font-bold tracking-[0.4em] outline-none focus:border-emerald-500"
            />
            <input
              type="password"
              inputMode="numeric"
              value={newPin2}
              onChange={(e) => setNewPin2(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="ยืนยัน PIN ใหม่"
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-center text-lg font-bold tracking-[0.4em] outline-none focus:border-emerald-500"
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setMode("switch")} className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold text-slate-700">
                กลับ
              </button>
              <button type="submit" disabled={busy} className="flex-[2] rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                บันทึก PIN ใหม่
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-12">
            <div className="space-y-2.5 md:col-span-7">
              <p className="text-xs font-bold text-slate-600">1. เลือกบัญชีพนักงาน ({staff.length} คน)</p>
              <div className="space-y-2">
                {staff.map((emp) => {
                  const isSelected = selectedEmp?.id === emp.id;
                  const isCurrent = currentEmployee.id === emp.id;
                  const roleInfo = ROLE_LABELS[emp.role];
                  return (
                    <div
                      key={emp.id}
                      onClick={() => {
                        setSelectedEmp(emp);
                        setPin("");
                        setErrorMsg(null);
                      }}
                      className={`cursor-pointer rounded-2xl border p-3 transition ${
                        isSelected ? "border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-500/20" : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-bold text-white shadow-sm ${emp.avatarColor}`}>
                            {emp.name.slice(0, 2)}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-bold text-slate-900">{emp.name}</p>
                              {isCurrent && <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">กำลังใช้งาน</span>}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5">
                              <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${roleInfo.badgeStyle}`}>{roleInfo.short}</span>
                              <span className="font-mono text-[10px] text-slate-400">{emp.code}</span>
                              {!emp.hasPin && <span className="text-[10px] font-bold text-amber-600">ยังไม่ตั้ง PIN</span>}
                            </div>
                          </div>
                        </div>
                        {isOwner && !isCurrent && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void quickSwitch(emp);
                            }}
                            className="shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 shadow-sm hover:bg-slate-100"
                            title="เจ้าของร้านสลับไปเป็นพนักงานคนนี้ได้โดยไม่ต้องใช้ PIN"
                          >
                            สลับเลย
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <button type="button" onClick={() => { setMode("change"); setErrorMsg(null); }} className="text-xs font-bold text-emerald-700 hover:underline">
                {currentEmployee.hasPin ? "เปลี่ยน PIN ของฉัน" : "ตั้ง PIN ของฉัน"}
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50 p-4 md:col-span-5">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <KeyRound className="h-4 w-4 text-emerald-600" />
                  <span>2. กดรหัส PIN (4-6 หลัก)</span>
                </div>
                {selectedEmp && (
                  <p className="mt-1 truncate text-[11px] text-slate-500">
                    เข้าสู่ระบบเป็น: <strong>{selectedEmp.name}</strong>
                  </p>
                )}
                <div className="my-4 flex justify-center gap-2">
                  {[0, 1, 2, 3, 4, 5].map((idx) => (
                    <div
                      key={idx}
                      className={`flex h-9 w-9 items-center justify-center rounded-xl border-2 text-lg font-bold transition ${
                        pin.length > idx ? "border-emerald-600 bg-emerald-600 text-white" : idx < 4 ? "border-slate-300 bg-white" : "border-dashed border-slate-200 bg-white"
                      }`}
                    >
                      {pin.length > idx ? "•" : ""}
                    </div>
                  ))}
                </div>
                {errorMsg && (
                  <div className="mb-3 flex items-center justify-center gap-1 rounded-xl bg-rose-100 px-3 py-1.5 text-[11px] font-bold text-rose-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleDigitClick(d)}
                      className="h-11 rounded-xl border border-slate-200 bg-white text-base font-extrabold text-slate-800 shadow-sm transition hover:bg-emerald-50 active:scale-95"
                    >
                      {d}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPin((p) => p.slice(0, -1))}
                    className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    aria-label="ลบ"
                  >
                    <Delete className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDigitClick("0")}
                    className="h-11 rounded-xl border border-slate-200 bg-white text-base font-extrabold text-slate-800 shadow-sm transition hover:bg-emerald-50 active:scale-95"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    disabled={busy || pin.length < 4}
                    onClick={() => void submit(pin)}
                    className="flex h-11 items-center justify-center rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "ตกลง"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
