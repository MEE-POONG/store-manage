"use client";

import { useState } from "react";
import { adminCall, btnDark, inputCls, labelCls } from "./api";

export default function ChangePasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const mismatch = again.length > 0 && again !== next;
  return (
    <form
      className="max-w-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        const { ok, data } = await adminCall("/api/admin/me/password", "POST", { current, next });
        setBusy(false);
        if (ok) window.location.href = "/admin/login";
        else setErr(data.error || "เปลี่ยนรหัสผ่านไม่สำเร็จ");
      }}
    >
      <label className={labelCls}>รหัสผ่านปัจจุบัน</label>
      <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputCls} />
      <label className={`${labelCls} mt-3`}>รหัสผ่านใหม่ (10 ตัวขึ้นไป)</label>
      <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={inputCls} />
      <label className={`${labelCls} mt-3`}>ยืนยันรหัสผ่านใหม่</label>
      <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={inputCls} />
      {mismatch && <p className="mt-1 text-xs font-bold text-rose-600">รหัสผ่านไม่ตรงกัน</p>}
      {err && <p className="mt-2 text-sm font-bold text-rose-600">{err}</p>}
      <button type="submit" disabled={busy || !current || next.length < 10 || next !== again} className={`${btnDark} mt-4`}>
        {busy ? "กำลังบันทึก..." : "เปลี่ยนรหัสผ่าน (ต้อง login ใหม่)"}
      </button>
    </form>
  );
}
