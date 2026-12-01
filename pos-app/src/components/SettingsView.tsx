"use client";

import React, { useEffect, useState } from "react";
import { usePOS, type BranchInput } from "@/context/POSContext";
import { Building2, Crown, Download, Edit3, Plus, Save, Store, X } from "lucide-react";

const inputCls = "w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-50";

function Usage({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="text-[11px] font-semibold text-slate-500">{label}</p>
      <p className="mt-0.5 text-lg font-extrabold text-slate-900">
        {used.toLocaleString("th-TH")}
        <span className="text-xs font-semibold text-slate-400"> / {limit == null ? "ไม่จำกัด" : limit.toLocaleString("th-TH")}</span>
      </p>
      {limit != null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full rounded-full ${pct >= 100 ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

export default function SettingsView() {
  const { settings, shop, branch, branches, permissions, openSwitchEmployeeModal, updateSettings, saveBranch, canAdd, notify } = usePOS();
  const [form, setForm] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [branchForm, setBranchForm] = useState<BranchInput | null>(null);
  const can = permissions.canManageSettings;

  useEffect(() => setForm(settings), [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await updateSettings(form);
    setSaving(false);
  };

  const openNewBranch = () => {
    if (!canAdd("branches")) {
      notify(`แพ็กเกจ ${shop.planName} เปิดได้สูงสุด ${shop.limits.branches} สาขา อัปเกรดแพ็กเกจเพื่อเพิ่มสาขา`, "error", shop.manageUrl);
      return;
    }
    setBranchForm({ name: "", address: "", phone: "", isActive: true });
  };

  const submitBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchForm) return;
    setSaving(true);
    const r = await saveBranch(branchForm);
    setSaving(false);
    if (r.ok) setBranchForm(null);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">ตั้งค่าร้านค้า สาขา และแพ็กเกจ</h1>
        <p className="text-xs text-slate-500">ข้อมูลหัวใบเสร็จ ภาษี พร้อมเพย์ สาขา และการใช้งานตามแพ็กเกจ (บันทึกบนเซิร์ฟเวอร์ ใช้ร่วมกันทุกเครื่องในร้าน)</p>
      </div>

      {!can && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <span>
            🔒 เฉพาะบัญชี <strong>เจ้าของร้าน</strong> แก้ไขการตั้งค่าร้าน สาขา และดูแพ็กเกจได้
          </span>
          <button type="button" onClick={openSwitchEmployeeModal} className="shrink-0 rounded-xl bg-amber-600 px-3.5 py-2 font-bold text-white hover:bg-amber-700">
            สลับเป็นเจ้าของร้าน
          </button>
        </div>
      )}

      {/* แพ็กเกจและการใช้งาน */}
      {can && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Crown className="h-5 w-5 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-800">แพ็กเกจ {shop.planName}</h2>
              {shop.currentPeriodEnd && (
                <span className="text-xs text-slate-500">ใช้ได้ถึง {new Date(shop.currentPeriodEnd).toLocaleDateString("th-TH", { dateStyle: "long" })}</span>
              )}
            </div>
            <a href={shop.manageUrl} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700">
              อัปเกรด / จัดการแพ็กเกจ
            </a>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Usage label="สาขาที่เปิด" used={shop.usage.branches} limit={shop.limits.branches} />
            <Usage label="ผู้ใช้งาน (รวมเจ้าของร้าน)" used={shop.usage.employees} limit={shop.limits.employees} />
            <Usage label="สินค้า" used={shop.usage.products} limit={shop.limits.products} />
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Store className="h-5 w-5 text-emerald-600" />
          <h2 className="text-sm font-bold text-slate-800">ข้อมูลร้านค้าบนหัวใบเสร็จ</h2>
        </div>

        <fieldset disabled={!can} className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">ชื่อร้านค้า *</span>
            <input type="text" required value={form.storeName} onChange={(e) => setForm({ ...form, storeName: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">
              ชื่อสาขาที่เลือกอยู่ (สาขาที่ {branch.no} · {branch.code})
            </span>
            <input type="text" value={form.branchName} onChange={(e) => setForm({ ...form, branchName: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">เบอร์โทรศัพท์ร้าน</span>
            <input type="text" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">หมายเลขพร้อมเพย์ (รับเงินลูกค้า)</span>
            <input type="text" value={form.promptPayId} onChange={(e) => setForm({ ...form, promptPayId: e.target.value })} className={`${inputCls} font-mono`} />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block font-semibold text-slate-700">ที่อยู่ร้านค้า</span>
            <input type="text" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputCls} />
          </label>

          <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <label className="flex items-center gap-2 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={form.vatRegistered}
                onChange={(e) => setForm({ ...form, vatRegistered: e.target.checked, vatRate: e.target.checked ? form.vatRate || 7 : 0 })}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600"
              />
              ร้านจดทะเบียนภาษีมูลค่าเพิ่ม (ออกใบกำกับภาษีอย่างย่อได้)
            </label>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">ชื่อผู้ประกอบการตามทะเบียน</span>
                <input type="text" value={form.taxpayerName} onChange={(e) => setForm({ ...form, taxpayerName: e.target.value })} className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">เลขประจำตัวผู้เสียภาษี (13 หลัก)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.taxId}
                  onChange={(e) => setForm({ ...form, taxId: e.target.value.replace(/\D/g, "").slice(0, 13) })}
                  className={`${inputCls} font-mono`}
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">รหัสสาขาตาม ภ.พ.20 (00000 = สำนักงานใหญ่)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.rdBranchCode}
                  onChange={(e) => setForm({ ...form, rdBranchCode: e.target.value.replace(/\D/g, "").slice(0, 5) })}
                  className={`${inputCls} font-mono`}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">VAT (%)</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max="30"
                    disabled={!form.vatRegistered}
                    value={form.vatRate}
                    onChange={(e) => setForm({ ...form, vatRate: parseFloat(e.target.value) || 0 })}
                    className={inputCls}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">วิธีคิด VAT</span>
                  <select
                    disabled={!form.vatRegistered}
                    value={form.vatIncluded ? "included" : "excluded"}
                    onChange={(e) => setForm({ ...form, vatIncluded: e.target.value === "included" })}
                    className={inputCls}
                  >
                    <option value="included">รวมในราคาแล้ว</option>
                    <option value="excluded">บวกเพิ่มจากราคา</option>
                  </select>
                </label>
              </div>
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">เงินทอนตั้งต้นประจำวัน (฿)</span>
            <input
              type="number"
              min="0"
              step="any"
              value={form.defaultOpeningCash ?? 0}
              onChange={(e) => setForm({ ...form, defaultOpeningCash: parseFloat(e.target.value) || 0 })}
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">ข้อความท้ายใบเสร็จ</span>
            <input type="text" value={form.receiptFooter} onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })} className={inputCls} />
          </label>
        </fieldset>

        <div className="flex justify-end border-t border-slate-100 pt-4">
          <button
            type="submit"
            disabled={!can || saving}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "กำลังบันทึก..." : "บันทึกการตั้งค่า"}</span>
          </button>
        </div>
      </form>

      {/* สาขา */}
      {can && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-800">
                สาขา ({shop.usage.branches}
                {shop.limits.branches != null ? ` / ${shop.limits.branches}` : ""} ที่เปิดอยู่)
              </h2>
            </div>
            <button type="button" onClick={openNewBranch} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800">
              <Plus className="h-4 w-4" /> เพิ่มสาขา
            </button>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">สินค้าและราคาใช้ร่วมทุกสาขา · สต็อก บิล และลิ้นชักเงินสดแยกตามสาขา · เลขที่ใบเสร็จเริ่ม 0001 แยกตามสาขา</p>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {branches.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <p className="font-bold text-slate-800">
                    สาขาที่ {b.no} · {b.name} <span className="font-mono text-xs text-slate-400">{b.code}</span>
                    {b.id === branch.id && <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">กำลังใช้</span>}
                    {!b.isActive && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">ปิดอยู่</span>}
                  </p>
                  {(b.address || b.phone) && <p className="text-xs text-slate-500">{[b.address, b.phone].filter(Boolean).join(" · ")}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => setBranchForm({ id: b.id, name: b.name, address: b.address, phone: b.phone, isActive: b.isActive })}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                  title="แก้ไขสาขา"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {can && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-bold text-slate-800">สำรองข้อมูลร้าน</h2>
          <p className="mt-1 text-xs text-slate-500">ดาวน์โหลดข้อมูลทั้งร้าน (สินค้า สต็อกทุกสาขา บิลขาย พนักงาน ลิ้นชักเงินสด) เป็นไฟล์ JSON เก็บไว้เอง</p>
          <a
            href="/api/pos/export"
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> ส่งออกข้อมูล (JSON)
          </a>
        </div>
      )}

      {branchForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form onSubmit={submitBranch} className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-slate-900 px-5 py-4 text-white">
              <h3 className="text-base font-bold">{branchForm.id ? "แก้ไขสาขา" : "เพิ่มสาขาใหม่"}</h3>
              <button type="button" onClick={() => setBranchForm(null)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">ชื่อสาขา *</span>
                <input required value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">ที่อยู่สาขา (หัวใบเสร็จ)</span>
                <input value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">เบอร์โทรสาขา</span>
                <input value={branchForm.phone} onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })} className={inputCls} />
              </label>
              {branchForm.id && (
                <label className="flex items-center gap-2 font-semibold text-slate-700">
                  <input type="checkbox" checked={branchForm.isActive} onChange={(e) => setBranchForm({ ...branchForm, isActive: e.target.checked })} />
                  เปิดใช้งานสาขานี้ (ปิดแล้วข้อมูลยังอยู่ เปิดใหม่ได้ภายหลังถ้ายังไม่เกินแพ็กเกจ)
                </label>
              )}
            </div>
            <div className="flex gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4">
              <button type="button" onClick={() => setBranchForm(null)} className="flex-1 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-700">
                ยกเลิก
              </button>
              <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                บันทึกสาขา
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
