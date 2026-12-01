"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { adminCall, btnDark, btnLight, inputCls, labelCls } from "./api";

type Role = "SUPER" | "SUPPORT" | "VIEWER";
export interface AdminRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  twoFactor: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

const ROLE_TH: Record<Role, string> = { SUPER: "Super admin", SUPPORT: "Support", VIEWER: "Viewer" };
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }) : "-");

/** รหัสชั่วคราวแสดงครั้งเดียว ให้ส่งต่อทางช่องทางที่ปลอดภัย แล้วให้เจ้าตัวเปลี่ยนเองหลัง login */
function TempPassword({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
      <p className="text-sm font-extrabold text-amber-900">รหัสผ่านชั่วคราวของ {email} (แสดงครั้งเดียว)</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="rounded-lg bg-white px-3 py-2 font-mono text-sm ring-1 ring-amber-200">{password}</code>
        <button
          type="button"
          className={btnLight}
          onClick={async () => {
            await navigator.clipboard?.writeText(password).catch(() => null);
            setCopied(true);
          }}
        >
          {copied ? "คัดลอกแล้ว" : "คัดลอก"}
        </button>
        <button type="button" className={btnLight} onClick={onClose}>ปิด (จะไม่เห็นอีก)</button>
      </div>
      <p className="mt-2 text-xs text-amber-800">ส่งให้เจ้าตัวทางช่องทางส่วนตัว แล้วให้เปลี่ยนรหัสที่เมนู “บัญชีของฉัน” หลัง login</p>
    </div>
  );
}

export default function AdminUsersManager({ rows, meId }: { rows: AdminRow[]; meId: string }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [nf, setNf] = useState({ email: "", name: "", role: "SUPPORT" as Role, reason: "" });
  const [edit, setEdit] = useState<{ id: string; action: string; role?: Role } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [temp, setTemp] = useState<{ email: string; password: string } | null>(null);

  const create = async () => {
    setBusy(true);
    setMsg(null);
    const { ok, data } = await adminCall<{ tempPassword?: string; admin?: { email: string } }>("/api/admin/admins", "POST", nf);
    setBusy(false);
    if (ok && data.tempPassword) {
      setTemp({ email: data.admin?.email ?? nf.email, password: data.tempPassword });
      setCreating(false);
      setNf({ email: "", name: "", role: "SUPPORT", reason: "" });
      router.refresh();
    } else setMsg({ ok: false, text: data.error || "สร้างไม่สำเร็จ" });
  };

  const apply = async () => {
    if (!edit) return;
    setBusy(true);
    setMsg(null);
    const { ok, data } = await adminCall<{ tempPassword?: string | null; admin?: { email: string }; loggedOut?: boolean }>(
      `/api/admin/admins/${edit.id}`,
      "PATCH",
      { action: edit.action, role: edit.role, reason }
    );
    setBusy(false);
    if (!ok) return setMsg({ ok: false, text: data.error || "ทำรายการไม่สำเร็จ" });
    if (data.loggedOut) {
      window.location.href = "/admin/login";
      return;
    }
    if (data.tempPassword) setTemp({ email: data.admin?.email ?? "", password: data.tempPassword });
    setMsg({ ok: true, text: "เรียบร้อย" });
    setEdit(null);
    setReason("");
    router.refresh();
  };

  return (
    <div>
      {temp && <TempPassword email={temp.email} password={temp.password} onClose={() => setTemp(null)} />}
      <div className="mt-4">
        {!creating ? (
          <button type="button" className={btnDark} onClick={() => setCreating(true)}>+ เพิ่ม admin</button>
        ) : (
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className={labelCls}>อีเมล</label><input value={nf.email} onChange={(e) => setNf({ ...nf, email: e.target.value })} className={inputCls} /></div>
              <div><label className={labelCls}>ชื่อ</label><input value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} className={inputCls} /></div>
              <div>
                <label className={labelCls}>สิทธิ์</label>
                <select value={nf.role} onChange={(e) => setNf({ ...nf, role: e.target.value as Role })} className={inputCls}>
                  {(Object.keys(ROLE_TH) as Role[]).map((r) => <option key={r} value={r}>{ROLE_TH[r]}</option>)}
                </select>
              </div>
            </div>
            <label className={`${labelCls} mt-3`}>เหตุผล (บังคับ)</label>
            <input value={nf.reason} onChange={(e) => setNf({ ...nf, reason: e.target.value })} className={inputCls} placeholder="เช่น พนักงานใหม่ฝ่ายซัพพอร์ต" />
            <div className="mt-3 flex gap-2">
              <button type="button" className={btnDark} disabled={busy || nf.reason.trim().length < 3 || !nf.email} onClick={create}>สร้างและสุ่มรหัสผ่าน</button>
              <button type="button" className={btnLight} onClick={() => setCreating(false)}>ยกเลิก</button>
            </div>
          </div>
        )}
      </div>
      {msg && <p className={`mt-3 text-sm font-bold ${msg.ok ? "text-emerald-700" : "text-rose-600"}`}>{msg.text}</p>}

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr><th className="p-3">ชื่อ / อีเมล</th><th className="p-3">สิทธิ์</th><th className="p-3">สถานะ</th><th className="p-3">2FA</th><th className="p-3">เข้าใช้ล่าสุด</th><th className="p-3">จัดการ</th></tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const me = a.id === meId;
              const editing = edit?.id === a.id;
              return (
                <tr key={a.id} className="border-t border-slate-100 align-top">
                  <td className="p-3"><b>{a.name}</b>{me && <span className="ml-1 text-xs text-emerald-700">(คุณ)</span>}<br /><span className="text-xs text-slate-400">{a.email}</span></td>
                  <td className="p-3">{ROLE_TH[a.role]}</td>
                  <td className="p-3">{a.isActive ? <span className="text-emerald-700">ใช้งาน</span> : <span className="text-slate-400">ปิดใช้งาน</span>}</td>
                  <td className="p-3 text-xs">{a.twoFactor ? <span className="font-bold text-emerald-700">เปิด</span> : <span className="text-slate-400">ยังไม่เปิด</span>}</td>
                  <td className="p-3 text-xs">{fmt(a.lastLoginAt)}</td>
                  <td className="p-3">
                    {!editing ? (
                      <div className="flex flex-wrap gap-1">
                        <select
                          disabled={me}
                          value=""
                          onChange={(e) => e.target.value && setEdit({ id: a.id, action: "role", role: e.target.value as Role })}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs disabled:opacity-40"
                          title={me ? "แก้สิทธิ์ตัวเองไม่ได้" : ""}
                        >
                          <option value="">เปลี่ยนสิทธิ์…</option>
                          {(Object.keys(ROLE_TH) as Role[]).filter((r) => r !== a.role).map((r) => <option key={r} value={r}>{ROLE_TH[r]}</option>)}
                        </select>
                        <button type="button" disabled={me} className={`${btnLight} px-2 py-1 text-xs`} onClick={() => setEdit({ id: a.id, action: a.isActive ? "deactivate" : "activate" })}>
                          {a.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                        </button>
                        <button type="button" disabled={me} title={me ? "เปลี่ยนรหัสตัวเองที่เมนู บัญชีของฉัน" : ""} className={`${btnLight} px-2 py-1 text-xs`} onClick={() => setEdit({ id: a.id, action: "reset_password" })}>
                          รีเซ็ตรหัสผ่าน
                        </button>
                        {a.twoFactor && (
                          <button type="button" disabled={me} className={`${btnLight} px-2 py-1 text-xs`} onClick={() => setEdit({ id: a.id, action: "reset_2fa" })}>
                            รีเซ็ต 2FA
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="w-64">
                        <p className="text-xs font-bold">
                          {edit.action === "role" ? `เปลี่ยนเป็น ${ROLE_TH[edit.role!]}` : edit.action === "deactivate" ? "ปิดใช้งาน (ออกจากระบบทันที)" : edit.action === "activate" ? "เปิดใช้งาน" : edit.action === "reset_2fa" ? "รีเซ็ต 2FA (ต้องตั้งใหม่ตอน login ครั้งถัดไป)" : "รีเซ็ตรหัสผ่าน (ออกจากระบบทันที)"}
                        </p>
                        <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} placeholder="เหตุผล (บังคับ)" />
                        <div className="mt-2 flex gap-1">
                          <button type="button" className={`${btnDark} px-3 py-1 text-xs`} disabled={busy || reason.trim().length < 3} onClick={apply}>ยืนยัน</button>
                          <button type="button" className={`${btnLight} px-2 py-1 text-xs`} onClick={() => setEdit(null)}>ยกเลิก</button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
