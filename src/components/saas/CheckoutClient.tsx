"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  QrCode,
  RotateCcw,
  Store,
} from "lucide-react";
import { formatBaht } from "@/lib/saas/plans";
import { FakeQR, loadOmise, MOCK_FAIL_CARD, TEST_OK_CARD, tokenize } from "./payment-ui";

interface OrderView {
  id: string;
  planName: string;
  billingCycle: "monthly" | "yearly";
  amount: number;
  shopName: string;
  slug: string;
  email: string;
  status: string;
}

export interface PaymentConfig {
  provider: "mock" | "omise";
  publicKey: string | null; // pkey_... สำหรับ Omise.js
  testMode: boolean;
  pending: { method: "card" | "promptpay"; qrImageUrl: string | null; expiresAt: string | null } | null;
  returned: boolean; // กลับมาจากหน้า 3-D Secure
}

type Phase = "form" | "processing" | "qr" | "done" | "failed";

const STEPS = [
  "ส่งคำสั่งชำระเงินไปยังผู้ให้บริการ",
  "รอยืนยันผลจากธนาคาร",
  "สร้างร้านและพื้นที่ข้อมูลแยกของร้าน",
  "ออกใบเสร็จ / ใบกำกับภาษี",
  "พร้อมใช้งาน",
];


export default function CheckoutClient({ order, config }: { order: OrderView; config: PaymentConfig }) {
  const isMock = config.provider === "mock";
  const [method, setMethod] = useState<"card" | "promptpay">(config.pending?.method ?? "card");
  const [card, setCard] = useState(config.testMode ? TEST_OK_CARD : "");
  const [name, setName] = useState(config.testMode ? "SOMCHAI JAIDEE" : "");
  const [exp, setExp] = useState(config.testMode ? "12/29" : "");
  const [cvc, setCvc] = useState(config.testMode ? "123" : "");
  const initialPhase: Phase =
    order.status === "completed" || order.status === "provisioning"
      ? "processing"
      : order.status === "processing"
      ? config.pending?.method === "promptpay" && config.pending.qrImageUrl
        ? "qr"
        : "processing"
      : order.status === "failed" && config.returned
      ? "failed"
      : "form";
  const [phase, setPhase] = useState<Phase>(initialPhase);
  const [step, setStep] = useState(order.status === "provisioning" ? 2 : order.status === "processing" ? 1 : 0);
  const [busy, setBusy] = useState(false);
  const [chargeId, setChargeId] = useState<string | null>(null);
  const [qr, setQr] = useState<{ url: string; expiresAt: string | null } | null>(
    config.pending?.qrImageUrl ? { url: config.pending.qrImageUrl, expiresAt: config.pending.expiresAt } : null
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(4);
  const [now, setNow] = useState(Date.now());
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };

  const startPolling = useCallback(() => {
    stopPolling();
    pollRef.current = setInterval(async () => {
      const r = await fetch(`/api/checkout/${order.id}`, { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const s = await r.json();
      if (s.status === "failed") {
        stopPolling();
        setPhase("failed");
        setFailure(s.failureMessage);
      } else if (s.status === "provisioning") {
        // จ่ายแล้ว ระบบ POS กำลังสร้างร้าน: แสดงขั้นที่ 3 แล้ว poll ต่อ
        setPhase("processing");
        setStep(2);
      } else if (s.status === "completed") {
        stopPolling();
        setPhase("processing");
        setStep(2);
        setTimeout(() => setStep(3), 600);
        setTimeout(() => setStep(4), 1200);
        setTimeout(() => {
          setRedirectUrl(s.redirectUrl);
          setPhase("done");
        }, 1700);
      }
    }, 1500);
  }, [order.id]);

  useEffect(() => () => stopPolling(), []);

  // เปิดหน้านี้ซ้ำ / กลับมาจาก 3-D Secure
  useEffect(() => {
    if (order.status === "completed" || order.status === "processing" || order.status === "provisioning") startPolling();
  }, [order.status, startPolling]);

  // นับถอยหลัง QR
  useEffect(() => {
    if (phase !== "qr") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== "done" || !redirectUrl) return;
    if (countdown <= 0) {
      window.location.href = redirectUrl;
      return;
    }
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, redirectUrl, countdown]);

  const fail = (msg: string) => {
    setPhase("failed");
    setFailure(msg);
    setBusy(false);
  };

  const charge = async (payload: Record<string, unknown>) => {
    const res = await fetch(`/api/checkout/${order.id}/charge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) return fail(data.error || "ไม่สามารถชำระเงินได้");
    setChargeId(data.chargeId);
    setBusy(false);
    if (data.authorizeUri) {
      // บัตรที่ต้องยืนยันตัวตน (3-D Secure) ไปหน้าธนาคารแล้วกลับมาที่หน้านี้
      window.location.href = data.authorizeUri;
      return;
    }
    if (data.status === "failed" || data.status === "expired") return fail(data.failureMessage || "การชำระเงินไม่สำเร็จ");
    if (data.method === "promptpay" && data.status === "pending" && data.qrImageUrl) {
      setQr({ url: data.qrImageUrl, expiresAt: data.expiresAt });
      setPhase("qr");
    } else {
      setPhase("processing");
      setStep(1);
    }
    startPolling();
  };

  const payCard = async () => {
    setBusy(true);
    setFailure(null);
    if (isMock) {
      const willFail = card.replace(/\D/g, "") === MOCK_FAIL_CARD.replace(/\s/g, "");
      return charge({ method: "card", outcome: willFail ? "fail" : "success" });
    }
    if (!config.publicKey) return fail("ยังไม่ได้ตั้งค่า OMISE_PUBLIC_KEY");
    try {
      const omise = await loadOmise(config.publicKey);
      const token = await tokenize(omise, { number: card, name, exp, cvc });
      await charge({ method: "card", token });
    } catch (e) {
      fail(e instanceof Error ? e.message : "ข้อมูลบัตรไม่ถูกต้อง");
    }
  };

  const payPromptPay = async () => {
    setBusy(true);
    setFailure(null);
    await charge({ method: "promptpay" });
  };

  const simulate = async (outcome: "success" | "fail") => {
    setBusy(true);
    const res = await fetch(`/api/checkout/${order.id}/simulate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ outcome }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const d = res ? await res.json().catch(() => ({})) : {};
      setFailure(d.error || "จำลองไม่สำเร็จ");
    }
  };

  const qrLeft = qr?.expiresAt ? Math.max(0, Math.floor((new Date(qr.expiresAt).getTime() - now) / 1000)) : null;

  const input =
    "mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20";

  return (
    <div className="mx-auto grid max-w-5xl gap-6 px-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
      <div>
        <p className="text-sm font-bold text-emerald-600">ขั้นตอนสุดท้าย</p>
        <h1 className="text-3xl font-extrabold tracking-tight">ชำระเงิน</h1>

        <div className="mt-6 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          {phase === "form" && (
            <>
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1 text-sm font-bold">
                <button onClick={() => setMethod("card")} className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 ${method === "card" ? "bg-white shadow-sm" : "text-slate-500"}`}>
                  <CreditCard className="h-4 w-4" /> บัตรเครดิต/เดบิต
                </button>
                <button onClick={() => setMethod("promptpay")} className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 ${method === "promptpay" ? "bg-white shadow-sm" : "text-slate-500"}`}>
                  <QrCode className="h-4 w-4" /> พร้อมเพย์
                </button>
              </div>

              {method === "card" ? (
                <div className="mt-6">
                  <label className="block text-xs font-bold text-slate-600">หมายเลขบัตร</label>
                  <input className={input} inputMode="numeric" autoComplete="cc-number" value={card} onChange={(e) => setCard(e.target.value)} />
                  {config.testMode && (
                    <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                      <button type="button" onClick={() => setCard(TEST_OK_CARD)} className="rounded-lg bg-emerald-50 px-2 py-1 font-bold text-emerald-700">
                        บัตรทดสอบ: ผ่าน
                      </button>
                      {isMock ? (
                        <button type="button" onClick={() => setCard(MOCK_FAIL_CARD)} className="rounded-lg bg-rose-50 px-2 py-1 font-bold text-rose-700">
                          บัตรทดสอบ: ถูกปฏิเสธ
                        </button>
                      ) : (
                        <a href="https://docs.opn.ooo/api-testing" target="_blank" rel="noreferrer" className="rounded-lg bg-slate-100 px-2 py-1 font-bold text-slate-600">
                          บัตรทดสอบแบบอื่น (Omise docs)
                        </a>
                      )}
                    </div>
                  )}
                  <label className="mt-4 block text-xs font-bold text-slate-600">ชื่อบนบัตร</label>
                  <input className={input} autoComplete="cc-name" value={name} onChange={(e) => setName(e.target.value)} />
                  <div className="mt-4 grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-600">วันหมดอายุ (ดด/ปป)</label>
                      <input className={input} autoComplete="cc-exp" placeholder="12/29" value={exp} onChange={(e) => setExp(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600">CVC</label>
                      <input className={input} inputMode="numeric" autoComplete="cc-csc" value={cvc} onChange={(e) => setCvc(e.target.value)} />
                    </div>
                  </div>
                  <button
                    disabled={busy}
                    onClick={payCard}
                    className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 font-bold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} ชำระเงิน {formatBaht(order.amount)}
                  </button>
                </div>
              ) : (
                <div className="mt-6 flex flex-col items-center text-center">
                  <QrCode className="h-12 w-12 text-sky-800" />
                  <p className="mt-3 text-sm text-slate-600">ระบบจะสร้าง QR พร้อมเพย์ ยอด {formatBaht(order.amount)} ให้สแกนจ่ายด้วยแอปธนาคารใดก็ได้</p>
                  <button
                    disabled={busy}
                    onClick={payPromptPay}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-sky-700 px-5 py-3 text-sm font-bold text-white hover:bg-sky-800 disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />} สร้าง QR พร้อมเพย์
                  </button>
                </div>
              )}
              <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-slate-400">
                <Lock className="h-3.5 w-3.5" />
                {isMock
                  ? "Mock Gateway · ไม่มีการตัดเงินจริง"
                  : config.testMode
                  ? "Omise test mode · ไม่มีการตัดเงินจริง"
                  : "ชำระเงินอย่างปลอดภัยผ่าน Omise · ข้อมูลบัตรไม่ถูกเก็บในระบบเรา"}
              </p>
            </>
          )}

          {phase === "qr" && qr && (
            <div className="flex flex-col items-center py-2 text-center">
              <div className="rounded-2xl border-2 border-sky-900 p-3">
                <p className="mb-2 rounded bg-sky-900 py-1 text-xs font-extrabold tracking-widest text-white">PromptPay</p>
                {qr.url.startsWith("mock-qr:") ? (
                  <FakeQR seed={qr.url} />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qr.url} alt="QR พร้อมเพย์" className="h-56 w-56" />
                )}
              </div>
              <p className="mt-3 text-2xl font-extrabold">{formatBaht(order.amount)}</p>
              <p className="text-sm text-slate-500">
                สแกนด้วยแอปธนาคารใดก็ได้
                {qrLeft != null && <> · หมดอายุใน {Math.floor(qrLeft / 60)}:{String(qrLeft % 60).padStart(2, "0")} นาที</>}
              </p>
              <p className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> รอยืนยันการชำระเงิน...
              </p>
              {config.testMode && (
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <button disabled={busy} onClick={() => simulate("success")} className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-800 disabled:opacity-60">
                    <CheckCircle2 className="h-4 w-4" /> ทดสอบ: ลูกค้าสแกนจ่ายแล้ว
                  </button>
                  <button disabled={busy} onClick={() => simulate("fail")} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-60">
                    ทดสอบ: จ่ายไม่สำเร็จ
                  </button>
                </div>
              )}
              {failure && <p className="mt-3 text-sm font-semibold text-rose-600">{failure}</p>}
            </div>
          )}

          {phase === "processing" && (
            <div className="py-4">
              <h2 className="text-lg font-extrabold">กำลังดำเนินการ...</h2>
              {chargeId && <p className="font-mono text-xs text-slate-400">charge: {chargeId}</p>}
              <ol className="mt-5 space-y-3">
                {STEPS.map((s, i) => (
                  <li key={s} className="flex items-center gap-3 text-sm">
                    {i < step ? (
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    ) : i === step ? (
                      <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                    ) : (
                      <span className="h-5 w-5 rounded-full border-2 border-slate-200" />
                    )}
                    <span className={i <= step ? "font-semibold text-slate-900" : "text-slate-400"}>{s}</span>
                  </li>
                ))}
              </ol>
              {step === 2 && (
                <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
                  ชำระเงินเรียบร้อยแล้ว ระบบกำลังเตรียมร้านให้ ปกติใช้เวลาไม่กี่วินาที
                  ถ้านานกว่านั้นปิดหน้านี้ได้เลย ร้านจะพร้อมให้เข้าที่หน้า “ร้านของฉัน”
                </p>
              )}
            </div>
          )}

          {phase === "done" && (
            <div className="py-6 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
                <CheckCircle2 className="h-9 w-9 text-emerald-600" />
              </div>
              <h2 className="mt-4 text-2xl font-extrabold">ชำระเงินสำเร็จ!</h2>
              <p className="mt-1 text-slate-500">ร้าน “{order.shopName}” พร้อมใช้งานแล้ว · ใบเสร็จดูได้ที่หน้า “ร้านของฉัน”</p>
              {redirectUrl ? (
                <>
                  <a href={redirectUrl} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 font-bold text-white hover:bg-emerald-700">
                    <Store className="h-4 w-4" /> เข้าสู่ร้านของฉัน
                  </a>
                  <p className="mt-3 text-xs text-slate-400">กำลังพาไปที่ร้านใน {countdown} วินาที...</p>
                </>
              ) : (
                <p className="mt-6 text-sm text-slate-500">
                  เข้าร้านได้ที่ <span className="font-mono font-bold">{order.slug}.localhost</span> ด้วยอีเมล {order.email}
                </p>
              )}
            </div>
          )}

          {phase === "failed" && (
            <div className="py-6 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
                <AlertTriangle className="h-8 w-8 text-rose-600" />
              </div>
              <h2 className="mt-4 text-2xl font-extrabold">ชำระเงินไม่สำเร็จ</h2>
              <p className="mt-1 text-slate-500">{failure}</p>
              <button
                onClick={() => {
                  setPhase("form");
                  setBusy(false);
                  setFailure(null);
                  if (config.testMode) setCard(TEST_OK_CARD);
                }}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 font-bold text-white hover:bg-slate-800"
              >
                <RotateCcw className="h-4 w-4" /> ลองอีกครั้ง
              </button>
            </div>
          )}
        </div>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <p className="text-sm font-bold text-slate-500">สรุปคำสั่งซื้อ</p>
          <p className="mt-3 text-lg font-extrabold">{order.shopName}</p>
          <p className="font-mono text-sm text-emerald-700">{order.slug}.localhost</p>
          <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm">
            <div className="flex justify-between"><span className="text-slate-500">แพ็กเกจ</span><span className="font-bold">{order.planName}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">รอบบิล</span><span className="font-bold">{order.billingCycle === "yearly" ? "รายปี" : "รายเดือน"}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">อีเมล</span><span className="truncate pl-4 font-bold">{order.email}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">เลขที่คำสั่งซื้อ</span><span className="font-mono text-xs">{order.id}</span></div>
          </div>
          <div className="mt-4 flex items-end justify-between border-t border-slate-100 pt-4">
            <span className="text-sm text-slate-500">ยอดชำระ (รวม VAT)</span>
            <span className="text-2xl font-extrabold">{formatBaht(order.amount)}</span>
          </div>
        </div>
      </aside>
    </div>
  );
}
