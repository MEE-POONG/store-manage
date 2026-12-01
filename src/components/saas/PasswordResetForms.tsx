"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, Mail } from "lucide-react";
import Logo from "./Logo";

const inputCls =
  "mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20";
const btnCls =
  "mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60";

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-sm rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <Logo />
        {children}
      </div>
    </div>
  );
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  return { ok: Boolean(res?.ok), error: (data.error as string) || "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง" };
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  if (done)
    return (
      <Card>
        <CheckCircle2 className="mt-6 h-8 w-8 text-emerald-600" />
        <h1 className="mt-2 text-xl font-extrabold">ตรวจอีเมลของคุณ</h1>
        <p className="mt-2 text-sm text-slate-600">
          ถ้า {email} เป็นอีเมลที่สมัครไว้ เราได้ส่งลิงก์ตั้งรหัสผ่านใหม่ไปแล้ว ลิงก์ใช้ได้ 60 นาที (ดูในกล่องจดหมายขยะด้วย)
        </p>
        <Link href="/login" className="mt-6 block text-center text-sm font-bold text-emerald-700 hover:underline">กลับไปหน้าเข้าสู่ระบบ</Link>
      </Card>
    );
  return (
    <Card>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          const r = await post("/api/auth/forgot", { email });
          setBusy(false);
          if (r.ok) setDone(true);
          else setError(r.error);
        }}
      >
        <h1 className="mt-6 text-xl font-extrabold text-slate-900">ลืมรหัสผ่าน</h1>
        <p className="text-sm text-slate-500">กรอกอีเมลที่ใช้สมัคร เราจะส่งลิงก์ตั้งรหัสผ่านใหม่ให้</p>
        {error && <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}
        <label className="mt-6 block text-xs font-bold text-slate-600">อีเมล</label>
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        <button disabled={busy} className={btnCls}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} ส่งลิงก์
        </button>
        <Link href="/login" className="mt-6 block text-center text-sm text-slate-500 hover:underline">กลับไปหน้าเข้าสู่ระบบ</Link>
      </form>
    </Card>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(token ? "" : "ลิงก์ไม่ครบ กรุณาเปิดจากอีเมลอีกครั้ง");
  if (done)
    return (
      <Card>
        <CheckCircle2 className="mt-6 h-8 w-8 text-emerald-600" />
        <h1 className="mt-2 text-xl font-extrabold">ตั้งรหัสผ่านใหม่แล้ว</h1>
        <p className="mt-2 text-sm text-slate-600">ระบบออกจากระบบทุกเครื่องให้แล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่ได้เลย</p>
        <Link href="/login" className={btnCls}>เข้าสู่ระบบ</Link>
      </Card>
    );
  return (
    <Card>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (password !== again) return setError("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
          setBusy(true);
          setError("");
          const r = await post("/api/auth/reset", { token, password });
          setBusy(false);
          if (r.ok) setDone(true);
          else setError(r.error);
        }}
      >
        <h1 className="mt-6 text-xl font-extrabold text-slate-900">ตั้งรหัสผ่านใหม่</h1>
        {error && <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}
        <label className="mt-6 block text-xs font-bold text-slate-600">รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)</label>
        <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
        <label className="mt-4 block text-xs font-bold text-slate-600">ยืนยันรหัสผ่านใหม่</label>
        <input type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={inputCls} />
        <button disabled={busy || !token} className={btnCls}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} บันทึกรหัสผ่านใหม่
        </button>
        <Link href="/forgot-password" className="mt-6 block text-center text-sm text-slate-500 hover:underline">ขอลิงก์ใหม่</Link>
      </form>
    </Card>
  );
}
