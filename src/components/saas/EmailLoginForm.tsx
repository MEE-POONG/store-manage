"use client";

import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import Logo from "./Logo";

/** ฟอร์ม login อีเมล+รหัสผ่าน ใช้ทั้งเจ้าของร้าน (/login) และ admin (/admin/login) */
export default function EmailLoginForm({
  title,
  subtitle,
  endpoint,
  redirectTo,
  footer,
}: {
  title: string;
  subtitle: string;
  endpoint: string;
  redirectTo: string;
  footer?: React.ReactNode;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [need2fa, setNeed2fa] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, code: need2fa ? code : undefined }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok) {
      window.location.href = data.setup2fa ? "/admin/me?setup2fa=1" : redirectTo;
      return;
    }
    if (data.need2fa) {
      // ขั้นแรกผ่านแล้ว: แสดงช่องรหัส (ครั้งแรกไม่ต้องขึ้นข้อความผิด)
      setError(need2fa ? data.error : null);
      setNeed2fa(true);
    } else {
      setError(data.error || "เข้าสู่ระบบไม่สำเร็จ");
    }
    setLoading(false);
  };

  const inputCls =
    "mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20";

  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-slate-50 px-4 py-12">
      <form onSubmit={submit} className="w-full max-w-sm rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <Logo />
        <h1 className="mt-6 text-xl font-extrabold text-slate-900">{title}</h1>
        <p className="text-sm text-slate-500">{subtitle}</p>
        {error && (
          <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>
        )}
        <label className="mt-6 block text-xs font-bold text-slate-600">อีเมล</label>
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        <label className="mt-4 block text-xs font-bold text-slate-600">รหัสผ่าน</label>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputCls}
        />
        {need2fa && (
          <>
            <label className="mt-4 block text-xs font-bold text-slate-600">รหัสยืนยันตัวตน (6 หลักจากแอป หรือรหัสสำรอง)</label>
            <input
              autoFocus
              required
              inputMode="text"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputCls} font-mono tracking-widest`}
              placeholder="123456"
            />
          </>
        )}
        <button
          disabled={loading}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
          เข้าสู่ระบบ
        </button>
        {footer && <div className="mt-6 text-center text-sm text-slate-500">{footer}</div>}
      </form>
    </div>
  );
}
