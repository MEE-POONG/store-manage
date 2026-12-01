"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CreditCard, Loader2, Lock, QrCode, RotateCcw } from "lucide-react";
import { formatBaht } from "@/lib/saas/plans";
import { FakeQR, loadOmise, MOCK_FAIL_CARD, TEST_OK_CARD, tokenize } from "./payment-ui";

export interface PayConfig {
  provider: "mock" | "omise";
  publicKey: string | null;
  testMode: boolean;
}

type Phase = "form" | "processing" | "qr" | "done" | "failed";
type Method = "saved" | "card" | "promptpay";

/** ฟอร์มบัตร (ใช้ทั้งจ่ายบิลและเปลี่ยนบัตร) คืน payload สำหรับ API: { token } หรือ mock { outcome } */
export function useCardForm(config: PayConfig) {
  const isMock = config.provider === "mock";
  const [card, setCard] = useState(config.testMode ? TEST_OK_CARD : "");
  const [name, setName] = useState(config.testMode ? "SOMCHAI JAIDEE" : "");
  const [exp, setExp] = useState(config.testMode ? "12/29" : "");
  const [cvc, setCvc] = useState(config.testMode ? "123" : "");
  const payload = async (): Promise<Record<string, string>> => {
    if (isMock) return { outcome: card.replace(/\D/g, "") === MOCK_FAIL_CARD.replace(/\s/g, "") ? "fail" : "success" };
    if (!config.publicKey) throw new Error("ยังไม่ได้ตั้งค่า OMISE_PUBLIC_KEY");
    const omise = await loadOmise(config.publicKey);
    return { token: await tokenize(omise, { number: card, name, exp, cvc }) };
  };
  const input = "mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono outline-none focus:border-emerald-500";
  const fields = (
    <div>
      <label className="block text-xs font-bold text-slate-600">หมายเลขบัตร</label>
      <input className={input} inputMode="numeric" autoComplete="cc-number" value={card} onChange={(e) => setCard(e.target.value)} />
      {config.testMode && (
        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
          <button type="button" onClick={() => setCard(TEST_OK_CARD)} className="rounded-lg bg-emerald-50 px-2 py-1 font-bold text-emerald-700">
            บัตรทดสอบ: ผ่าน
          </button>
          {isMock && (
            <button type="button" onClick={() => setCard(MOCK_FAIL_CARD)} className="rounded-lg bg-rose-50 px-2 py-1 font-bold text-rose-700">
              บัตรทดสอบ: ถูกปฏิเสธ
            </button>
          )}
        </div>
      )}
      <label className="mt-3 block text-xs font-bold text-slate-600">ชื่อบนบัตร</label>
      <input className={input} autoComplete="cc-name" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-bold text-slate-600">วันหมดอายุ (ดด/ปป)</label>
          <input className={input} autoComplete="cc-exp" placeholder="12/29" value={exp} onChange={(e) => setExp(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-600">CVC</label>
          <input className={input} inputMode="numeric" autoComplete="cc-csc" value={cvc} onChange={(e) => setCvc(e.target.value)} />
        </div>
      </div>
    </div>
  );
  return { fields, payload };
}

/** หน้าจ่ายบิลต่ออายุ / ค้างชำระ / ส่วนต่างอัปเกรด */
export default function PayClient({
  tenantId,
  purpose,
  planCode,
  amount,
  config,
  hasSavedCard,
  returned,
}: {
  tenantId: string;
  purpose: "renewal" | "upgrade";
  planCode?: string;
  amount: number; // บาท
  config: PayConfig;
  hasSavedCard: boolean;
  returned: boolean;
}) {
  const [method, setMethod] = useState<Method>(hasSavedCard ? "saved" : "card");
  const [phase, setPhase] = useState<Phase>(returned ? "processing" : "form");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [qr, setQr] = useState<{ url: string; expiresAt: string | null } | null>(null);
  const [now, setNow] = useState(Date.now());
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const cardForm = useCardForm(config);

  const stop = () => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
  };
  const watch = useCallback((id: string) => {
    stop();
    poll.current = setInterval(async () => {
      const r = await fetch(`/api/account/payments/${id}`, { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const s = await r.json();
      if (s.status === "successful") {
        stop();
        setPhase("done");
      } else if (s.status === "failed" || s.status === "expired") {
        stop();
        setFailure(s.failureMessage);
        setPhase("failed");
      }
    }, 1500);
  }, []);
  useEffect(() => () => stop(), []);
  useEffect(() => {
    if (phase !== "qr") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);
  // กลับมาจาก 3-D Secure: ยังไม่รู้ payment id ให้ดูที่หน้าบัญชีแทน
  useEffect(() => {
    if (returned) {
      const t = setTimeout(() => (window.location.href = "/account"), 4000);
      return () => clearTimeout(t);
    }
  }, [returned]);

  const pay = async () => {
    setBusy(true);
    setFailure(null);
    let extra: Record<string, unknown> = {};
    try {
      if (method === "card") extra = await cardForm.payload();
    } catch (e) {
      setBusy(false);
      setFailure(e instanceof Error ? e.message : "ข้อมูลบัตรไม่ถูกต้อง");
      return;
    }
    const res = await fetch("/api/account/pay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tenantId,
        purpose,
        planCode,
        method: method === "promptpay" ? "promptpay" : "card",
        useSavedCard: method === "saved",
        // ยอดที่แสดงบนหน้านี้ (สตางค์) server ตัดยอดนี้เท่านั้น ถ้าไม่ตรงจะให้โหลดหน้าใหม่
        expectedAmount: Math.round(amount * 100),
        ...extra,
      }),
    }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) {
      setFailure(d.error || "ชำระเงินไม่สำเร็จ");
      setPhase("failed");
      return;
    }
    if (d.applied || d.status === "successful") return setPhase("done");
    if (d.authorizeUri) {
      window.location.href = d.authorizeUri;
      return;
    }
    if (d.status === "failed" || d.status === "expired") {
      setFailure(d.failureMessage || "ชำระเงินไม่สำเร็จ");
      return setPhase("failed");
    }
    if (d.paymentId) setPaymentId(d.paymentId);
    if (d.method === "promptpay" && d.qrImageUrl) {
      setQr({ url: d.qrImageUrl, expiresAt: d.expiresAt });
      setPhase("qr");
    } else setPhase("processing");
    if (d.paymentId) watch(d.paymentId);
  };

  const simulate = async (outcome: "success" | "fail") => {
    if (!paymentId) return;
    setBusy(true);
    const r = await fetch(`/api/account/payments/${paymentId}/simulate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ outcome }),
    }).catch(() => null);
    setBusy(false);
    if (!r?.ok) setFailure(((await r?.json().catch(() => ({}))) as { error?: string })?.error || "จำลองไม่สำเร็จ");
  };

  const qrLeft = qr?.expiresAt ? Math.max(0, Math.floor((new Date(qr.expiresAt).getTime() - now) / 1000)) : null;
  const tab = (m: Method, label: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setMethod(m)}
      className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 ${method === m ? "bg-white shadow-sm" : "text-slate-500"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
      {phase === "form" && (
        <>
          <div className={`grid ${hasSavedCard ? "grid-cols-3" : "grid-cols-2"} gap-2 rounded-2xl bg-slate-100 p-1 text-sm font-bold`}>
            {hasSavedCard && tab("saved", <><CreditCard className="h-4 w-4" /> บัตรที่บันทึกไว้</>)}
            {tab("card", <><CreditCard className="h-4 w-4" /> บัตรใบใหม่</>)}
            {tab("promptpay", <><QrCode className="h-4 w-4" /> พร้อมเพย์</>)}
          </div>
          <div className="mt-6">
            {method === "card" && (
              <>
                {cardForm.fields}
                <p className="mt-2 text-xs text-slate-500">บัตรใบนี้จะถูกบันทึกเป็นบัตรหลักสำหรับตัดรอบถัดไป</p>
              </>
            )}
            {method === "saved" && <p className="text-sm text-slate-600">ตัดบัตรที่บันทึกไว้ในระบบ</p>}
            {method === "promptpay" && <p className="text-sm text-slate-600">ระบบจะสร้าง QR พร้อมเพย์ให้สแกนจ่ายด้วยแอปธนาคารใดก็ได้</p>}
          </div>
          <button
            disabled={busy}
            onClick={pay}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : method === "promptpay" ? <QrCode className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            {method === "promptpay" ? "สร้าง QR พร้อมเพย์" : `ชำระเงิน ${formatBaht(amount)}`}
          </button>
          {failure && <p className="mt-3 text-sm font-semibold text-rose-600">{failure}</p>}
          <p className="mt-4 text-center text-xs text-slate-400">
            {config.provider === "mock" ? "Mock Gateway · ไม่มีการตัดเงินจริง" : config.testMode ? "Omise test mode · ไม่มีการตัดเงินจริง" : "ชำระเงินผ่าน Omise · ข้อมูลบัตรไม่ถูกเก็บในระบบเรา"}
          </p>
        </>
      )}

      {phase === "qr" && qr && (
        <div className="flex flex-col items-center text-center">
          <div className="rounded-2xl border-2 border-sky-900 p-3">
            <p className="mb-2 rounded bg-sky-900 py-1 text-xs font-extrabold tracking-widest text-white">PromptPay</p>
            {qr.url.startsWith("mock-qr:") ? (
              <FakeQR seed={qr.url} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr.url} alt="QR พร้อมเพย์" className="h-56 w-56" />
            )}
          </div>
          <p className="mt-3 text-2xl font-extrabold">{formatBaht(amount)}</p>
          <p className="text-sm text-slate-500">
            สแกนด้วยแอปธนาคารใดก็ได้
            {qrLeft != null && <> · หมดอายุใน {Math.floor(qrLeft / 60)}:{String(qrLeft % 60).padStart(2, "0")} นาที</>}
          </p>
          <p className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> รอยืนยันการชำระเงิน...
          </p>
          {config.testMode && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button disabled={busy} onClick={() => simulate("success")} className="rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">
                ทดสอบ: ลูกค้าสแกนจ่ายแล้ว
              </button>
              <button disabled={busy} onClick={() => simulate("fail")} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-60">
                ทดสอบ: จ่ายไม่สำเร็จ
              </button>
            </div>
          )}
          {failure && <p className="mt-3 text-sm font-semibold text-rose-600">{failure}</p>}
        </div>
      )}

      {phase === "processing" && (
        <div className="py-6 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-emerald-600" />
          <p className="mt-3 font-bold">กำลังยืนยันการชำระเงิน...</p>
          {returned && <p className="mt-1 text-sm text-slate-500">กำลังพากลับไปหน้าร้านของฉัน</p>}
        </div>
      )}

      {phase === "done" && (
        <div className="py-6 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
          <h2 className="mt-3 text-xl font-extrabold">ชำระเงินสำเร็จ</h2>
          <p className="mt-1 text-sm text-slate-500">ใบเสร็จดูได้ที่หน้าร้านของฉัน</p>
          <Link href="/account" className="mt-5 inline-flex rounded-xl bg-emerald-600 px-5 py-2.5 font-bold text-white hover:bg-emerald-700">
            กลับไปร้านของฉัน
          </Link>
        </div>
      )}

      {phase === "failed" && (
        <div className="py-6 text-center">
          <p className="text-lg font-extrabold text-rose-600">ชำระเงินไม่สำเร็จ</p>
          {failure && <p className="mt-1 text-sm text-slate-600">{failure}</p>}
          <button
            onClick={() => {
              setPhase("form");
              setFailure(null);
            }}
            className="mt-5 inline-flex items-center gap-2 rounded-xl border border-slate-200 px-5 py-2.5 font-bold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-4 w-4" /> ลองใหม่
          </button>
        </div>
      )}
    </div>
  );
}
