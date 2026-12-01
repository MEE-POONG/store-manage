"use client";

import { useState } from "react";
import { KeyRound, Loader2, Store, UserRound } from "lucide-react";

/** หน้าเข้าสู่ระบบเครื่อง POS: พนักงานใช้รหัสพนักงาน + PIN / เจ้าของร้านเข้าจากเว็บ SabaiPOS */
export default function LoginForm({ shopName, ownerUrl, error }: { shopName: string; ownerUrl: string; error: string | null }) {
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(error);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/pos/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, pin }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (b.code === "suspended") return window.location.assign("/");
        setMsg(b.error || "เข้าสู่ระบบไม่สำเร็จ");
        setPin("");
        return;
      }
      window.location.assign("/");
    } catch {
      setMsg("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm shadow-emerald-600/30">
            <Store className="h-6 w-6" />
          </span>
          <div>
            <p className="text-lg font-extrabold leading-tight text-slate-900">{shopName}</p>
            <p className="text-xs text-slate-500">SabaiPOS · เข้าสู่ระบบเครื่องขาย</p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-base font-extrabold text-slate-900">พนักงานเข้าสู่ระบบ</h1>
          {msg && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{msg}</p>}
          <label className="block">
            <span className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <UserRound className="h-3.5 w-3.5" /> รหัสพนักงาน
            </span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="เช่น EMP-002 หรือ 2"
              autoComplete="username"
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold uppercase outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              required
            />
          </label>
          <label className="block">
            <span className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <KeyRound className="h-3.5 w-3.5" /> PIN
            </span>
            <input
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              placeholder="••••"
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-center text-lg font-bold tracking-[0.5em] outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              required
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} เข้าสู่ระบบ
          </button>
        </form>

        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center text-sm">
          <p className="font-bold text-emerald-900">เจ้าของร้าน</p>
          <p className="mt-1 text-emerald-800">เข้าสู่ระบบที่เว็บ SabaiPOS แล้วกด “เข้าร้าน” จากหน้าร้านของฉัน</p>
          <a href={ownerUrl} className="mt-3 inline-flex rounded-xl bg-white px-4 py-2 text-xs font-bold text-emerald-700 shadow-sm hover:bg-emerald-100">
            ไปหน้าร้านของฉัน
          </a>
        </div>
      </div>
    </div>
  );
}
