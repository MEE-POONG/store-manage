"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { adminCall, btnDark, btnLight, inputCls, labelCls } from "./api";

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
      <p className="text-sm font-extrabold text-amber-900">รหัสสำรอง 10 รหัส (แสดงครั้งเดียว)</p>
      <p className="mt-1 text-xs text-amber-800">ใช้แทนรหัสจากแอปเมื่อมือถือหาย รหัสละ 1 ครั้ง เก็บไว้ในที่ปลอดภัย เช่น ตัวจัดการรหัสผ่าน</p>
      <ul className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm">
        {codes.map((c) => <li key={c} className="rounded bg-white px-2 py-1 ring-1 ring-amber-200">{c}</li>)}
      </ul>
      <div className="mt-3 flex gap-2">
        <button type="button" className={btnLight} onClick={async () => { await navigator.clipboard?.writeText(codes.join("\n")).catch(() => null); setCopied(true); }}>
          {copied ? "คัดลอกแล้ว" : "คัดลอกทั้งหมด"}
        </button>
        <button type="button" className={btnDark} onClick={onDone}>เก็บแล้ว</button>
      </div>
    </div>
  );
}

/** ตั้งค่า/จัดการยืนยันตัวตน 2 ชั้นของตัวเอง */
export default function TwoFactorPanel({
  enabled,
  required,
  recoveryLeft,
}: {
  enabled: boolean;
  required: boolean;
  recoveryLeft: number;
}) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [mode, setMode] = useState<"regenerate" | "disable" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const call = async <T,>(body: Record<string, unknown>) => {
    setBusy(true);
    setErr("");
    const r = await adminCall<T>("/api/admin/me/2fa", "POST", body);
    setBusy(false);
    if (!r.ok) setErr(r.data.error || "ทำรายการไม่สำเร็จ");
    return r;
  };

  if (codes)
    return (
      <RecoveryCodes
        codes={codes}
        onDone={() => {
          setCodes(null);
          setSetup(null);
          setMode(null);
          setCode("");
          router.refresh();
        }}
      />
    );

  if (!enabled)
    return (
      <div>
        <p className="text-sm text-slate-600">
          ยังไม่ได้เปิด {required && <b className="text-rose-600">· ระบบบังคับให้เปิดก่อนใช้งานหลังบ้าน</b>}
        </p>
        {!setup ? (
          <button
            type="button"
            className={`${btnDark} mt-3`}
            disabled={busy}
            onClick={async () => {
              const r = await call<{ qr: string; secret: string }>({ action: "start" });
              if (r.ok) setSetup({ qr: r.data.qr, secret: r.data.secret });
            }}
          >
            <ShieldCheck className="h-4 w-4" /> เริ่มตั้งค่า 2FA
          </button>
        ) : (
          <div className="mt-3 grid gap-4 sm:grid-cols-[auto_1fr]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={setup.qr} alt="QR สำหรับแอปยืนยันตัวตน" width={220} height={220} className="rounded-xl ring-1 ring-slate-200" />
            <div>
              <p className="text-sm">1. เปิดแอป Google Authenticator / Microsoft Authenticator / 1Password แล้วสแกน QR</p>
              <p className="mt-1 text-xs text-slate-500">สแกนไม่ได้ กรอกรหัสนี้เอง:</p>
              <code className="mt-1 block break-all rounded bg-slate-100 px-2 py-1 font-mono text-xs">{setup.secret}</code>
              <label className={`${labelCls} mt-3`}>2. กรอกรหัส 6 หลักที่แอปแสดง</label>
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" className={`${inputCls} max-w-[10rem] font-mono tracking-widest`} />
              <button
                type="button"
                className={`${btnDark} mt-3`}
                disabled={busy || code.replace(/\s/g, "").length !== 6}
                onClick={async () => {
                  const r = await call<{ recoveryCodes: string[] }>({ action: "confirm", code });
                  if (r.ok) setCodes(r.data.recoveryCodes);
                }}
              >
                ยืนยันและเปิดใช้
              </button>
            </div>
          </div>
        )}
        {err && <p className="mt-2 text-sm font-bold text-rose-600">{err}</p>}
      </div>
    );

  return (
    <div>
      <p className="text-sm text-emerald-700"><b>เปิดใช้อยู่</b> · เหลือรหัสสำรอง {recoveryLeft} รหัส</p>
      {!mode && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnLight} onClick={() => setMode("regenerate")}>สร้างรหัสสำรองใหม่</button>
          {!required && <button type="button" className={btnLight} onClick={() => setMode("disable")}>ปิด 2FA</button>}
        </div>
      )}
      {mode && (
        <div className="mt-3 max-w-sm rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
          {mode === "disable" && (
            <>
              <label className={labelCls}>รหัสผ่าน</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} autoComplete="current-password" />
            </>
          )}
          <label className={`${labelCls} mt-2`}>รหัส 6 หลักจากแอป (หรือรหัสสำรอง)</label>
          <input value={code} onChange={(e) => setCode(e.target.value)} className={`${inputCls} font-mono`} autoComplete="one-time-code" />
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className={btnDark}
              disabled={busy || !code}
              onClick={async () => {
                if (mode === "regenerate") {
                  const r = await call<{ recoveryCodes: string[] }>({ action: "regenerate", code });
                  if (r.ok) setCodes(r.data.recoveryCodes);
                } else {
                  const r = await call({ action: "disable", code, password });
                  if (r.ok) {
                    setMode(null);
                    router.refresh();
                  }
                }
              }}
            >
              ยืนยัน
            </button>
            <button type="button" className={btnLight} onClick={() => { setMode(null); setErr(""); }}>ยกเลิก</button>
          </div>
        </div>
      )}
      {err && <p className="mt-2 text-sm font-bold text-rose-600">{err}</p>}
    </div>
  );
}
