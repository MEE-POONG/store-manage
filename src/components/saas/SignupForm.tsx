"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { PLANS, formatBaht, priceFor, type BillingCycle, type Plan, type PlanId } from "@/lib/saas/plans";
import { normalizeSlug, slugInput } from "@/lib/saas/slug";
import {
  EMPTY_SIGNUP,
  SHOP_TYPES,
  validateStep1,
  validateStep2,
  validateStep3,
  type SignupErrors,
  type SignupInput,
} from "@/lib/saas/signup-schema";

const ROOT = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost";

type SlugState =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "ok"; slug: string }
  | { state: "bad"; reason: string };

const STEPS = ["บัญชีและแพ็กเกจ", "ข้อมูลร้าน", "ภาษีและใบเสร็จ"] as const;
const STEP_FIELDS: (keyof SignupInput)[][] = [
  ["plan", "billingCycle", "slug", "ownerName", "email", "ownerPhone", "password"],
  ["shopName", "shopType", "firstBranchName", "shopPhone", "addressLine1", "subdistrict", "district", "province", "postcode", "promptPayId"],
  ["vatRegistered", "wantsTaxInvoice", "taxpayerType", "taxpayerName", "taxId", "rdBranchCode", "vatRate", "vatMode", "receiptFooter", "acceptTerms"],
];
const VALIDATORS = [validateStep1, validateStep2, validateStep3];

const inputCls =
  "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20";
const labelCls = "block text-xs font-bold text-slate-600";
const cardCls = "rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200";

export default function SignupForm({
  initialPlan,
  initialCycle,
  initialSlug,
  plans = PLANS,
}: {
  initialPlan: PlanId;
  initialCycle: BillingCycle;
  initialSlug: string;
  plans?: Plan[];
}) {
  const router = useRouter();
  const [v, setV] = useState<SignupInput>({
    ...EMPTY_SIGNUP,
    plan: initialPlan,
    billingCycle: initialCycle,
    slug: normalizeSlug(initialSlug),
  });
  const [step, setStep] = useState(0);
  const [slugState, setSlugState] = useState<SlugState>({ state: "idle" });
  const [errors, setErrors] = useState<SignupErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [port, setPort] = useState("");
  const reqId = useRef(0);

  const set = <K extends keyof SignupInput>(k: K, val: SignupInput[K]) => {
    setV((p) => ({ ...p, [k]: val }));
    setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  };

  useEffect(() => setPort(window.location.port ? `:${window.location.port}` : ""), []);

  // เช็คชื่อว่าง (debounce)
  useEffect(() => {
    if (!v.slug) {
      setSlugState({ state: "idle" });
      return;
    }
    setSlugState({ state: "checking" });
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/slug-check?slug=${encodeURIComponent(v.slug)}`);
        const data = await res.json();
        if (id !== reqId.current) return;
        setSlugState(data.available ? { state: "ok", slug: data.slug } : { state: "bad", reason: data.reason });
      } catch {
        if (id === reqId.current) setSlugState({ state: "bad", reason: "ตรวจสอบชื่อไม่ได้ ลองใหม่อีกครั้ง" });
      }
    }, 350);
    return () => clearTimeout(t);
  }, [v.slug]);

  const selected = plans.find((p) => p.id === v.plan) ?? plans[0];
  const amount = priceFor(selected, v.billingCycle);
  const needTax = v.vatRegistered || v.wantsTaxInvoice;

  const next = () => {
    const e = VALIDATORS[step](v);
    if (step === 0 && slugState.state === "bad") e.slug = slugState.reason;
    setErrors(e);
    if (Object.keys(e).length) return;
    if (step === 0 && slugState.state !== "ok") {
      setErrors({ slug: "รอตรวจสอบชื่อร้านสักครู่" });
      return;
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < STEPS.length - 1) return next();
    const local = VALIDATORS[step](v);
    if (Object.keys(local).length) return setErrors(local);
    setSubmitting(true);
    setErrors({});
    const res = await fetch("/api/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(v),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      const errs: SignupErrors = data.errors || { form: "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง" };
      setErrors(errs);
      // ย้อนกลับไปขั้นแรกที่มี error
      const first = STEP_FIELDS.findIndex((fs) => fs.some((f) => errs[f]));
      if (first >= 0) setStep(first);
      setSubmitting(false);
      return;
    }
    router.push(`/checkout/${data.checkoutId}`);
  };

  const err = (k: keyof SignupErrors) =>
    errors[k] ? <p className="mt-1 text-xs font-semibold text-rose-600">{errors[k]}</p> : null;

  const field = (
    k: keyof SignupInput,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) => (
    <div>
      <label className={labelCls}>{label}</label>
      <input
        className={inputCls}
        value={String(v[k] ?? "")}
        onChange={(e) => set(k, e.target.value as never)}
        {...props}
      />
      {err(k)}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="mx-auto grid max-w-5xl gap-6 px-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
      <div className="space-y-6">
        <div>
          <p className="text-sm font-bold text-emerald-600">
            ขั้นตอนที่ {step + 1} จาก {STEPS.length}
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight">เปิดร้านใหม่</h1>
          <ol className="mt-4 flex flex-wrap gap-2">
            {STEPS.map((s, i) => (
              <li
                key={s}
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${
                  i === step
                    ? "bg-emerald-500 text-slate-950"
                    : i < step
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-slate-200 text-slate-500"
                }`}
              >
                {i < step ? <Check className="h-3.5 w-3.5" /> : <span>{i + 1}</span>} {s}
              </li>
            ))}
          </ol>
        </div>

        {step === 0 && (
          <>
            <section className={cardCls}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-extrabold">แพ็กเกจ</h2>
                <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                  {(["monthly", "yearly"] as const).map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => set("billingCycle", c)}
                      className={`rounded-lg px-3 py-1.5 ${v.billingCycle === c ? "bg-white shadow-sm" : "text-slate-500"}`}
                    >
                      {c === "monthly" ? "รายเดือน" : "รายปี (-2 เดือน)"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {plans.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => set("plan", p.id)}
                    className={`rounded-2xl border-2 p-4 text-left transition ${
                      v.plan === p.id ? "border-emerald-500 bg-emerald-50/50" : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <p className="font-extrabold">{p.name}</p>
                    <p className="text-lg font-extrabold text-slate-900">
                      {formatBaht(priceFor(p, v.billingCycle))}
                      <span className="text-xs font-semibold text-slate-500">
                        /{v.billingCycle === "yearly" ? "ปี" : "เดือน"}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500">{p.tagline}</p>
                  </button>
                ))}
              </div>
            </section>

            <section className={cardCls}>
              <h2 className="font-extrabold">ที่อยู่ร้าน (ลิงก์เข้าระบบ)</h2>
              <div className="mt-3 flex overflow-hidden rounded-xl border border-slate-200 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20">
                <span className="flex items-center bg-slate-50 pl-3 text-sm text-slate-400">http://</span>
                <input
                  className="min-w-0 flex-1 bg-slate-50 px-1 py-2.5 text-sm font-bold outline-none"
                  value={v.slug}
                  onChange={(e) => set("slug", slugInput(e.target.value))}
                  placeholder="somchai-mart"
                />
                <span className="hidden shrink-0 items-center bg-slate-50 pr-3 text-sm text-slate-400 sm:flex">
                  .{ROOT}
                  {port}
                </span>
              </div>
              {/* จอแคบ: ชื่อโดเมนยาวเกินช่อง แสดงลิงก์เต็มใต้ช่องแทน */}
              <p className="mt-1 break-all text-xs text-slate-500 sm:hidden">
                ลิงก์ร้าน: http://{v.slug || "ชื่อร้าน"}.{ROOT}
                {port}
              </p>
              <div className="mt-1.5 min-h-[20px] text-xs font-semibold">
                {slugState.state === "checking" && (
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> กำลังตรวจสอบ...
                  </span>
                )}
                {slugState.state === "ok" && (
                  <span className="inline-flex items-center gap-1 text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" /> ว่าง ใช้ชื่อนี้ได้
                  </span>
                )}
                {slugState.state === "bad" && (
                  <span className="inline-flex items-center gap-1 text-rose-600">
                    <XCircle className="h-3.5 w-3.5" /> {slugState.reason}
                  </span>
                )}
              </div>
              {err("slug")}
            </section>

            <section className={cardCls}>
              <h2 className="font-extrabold">บัญชีเจ้าของร้าน</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {field("ownerName", "ชื่อ-นามสกุล", { autoComplete: "name" })}
                {field("ownerPhone", "เบอร์มือถือ", { placeholder: "08x-xxx-xxxx", inputMode: "tel", autoComplete: "tel" })}
                {field("email", "อีเมล (ใช้เข้าสู่ระบบ)", { type: "email", autoComplete: "email" })}
                {field("password", "รหัสผ่าน (อย่างน้อย 8 ตัว)", { type: "password", autoComplete: "new-password" })}
              </div>
            </section>
          </>
        )}

        {step === 1 && (
          <section className={cardCls}>
            <h2 className="font-extrabold">ข้อมูลร้าน</h2>
            <p className="mt-1 text-xs text-slate-500">ใช้แสดงบนใบเสร็จและตั้งค่าร้านเริ่มต้นในระบบ POS</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {field("shopName", "ชื่อร้าน", { placeholder: "เช่น สมชายมาร์ท" })}
              <div>
                <label className={labelCls}>ประเภทร้าน</label>
                <select
                  className={inputCls}
                  value={v.shopType}
                  onChange={(e) => set("shopType", e.target.value as SignupInput["shopType"])}
                >
                  {SHOP_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              {field("firstBranchName", "ชื่อสาขาแรก", { placeholder: "สาขาหลัก" })}
              {field("shopPhone", "เบอร์โทรร้าน", { inputMode: "tel" })}
              <div className="sm:col-span-2">{field("addressLine1", "บ้านเลขที่ / หมู่ / ถนน")}</div>
              {field("subdistrict", "แขวง / ตำบล")}
              {field("district", "เขต / อำเภอ")}
              {field("province", "จังหวัด")}
              {field("postcode", "รหัสไปรษณีย์", { inputMode: "numeric", maxLength: 5 })}
              <div className="sm:col-span-2">
                {field("promptPayId", "พร้อมเพย์รับเงินหน้าร้าน (ไม่บังคับ)", {
                  placeholder: "เบอร์มือถือ หรือเลขประจำตัว 13 หลัก",
                  inputMode: "numeric",
                })}
              </div>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className={cardCls}>
            <h2 className="font-extrabold">ภาษีและใบเสร็จ</h2>
            <p className="mt-1 text-xs text-slate-500">ข้ามได้ถ้ายังไม่จดภาษีมูลค่าเพิ่ม แก้ไขภายหลังได้ในตั้งค่าร้าน</p>
            <div className="mt-4 space-y-3">
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-emerald-500"
                  checked={v.vatRegistered}
                  onChange={(e) => set("vatRegistered", e.target.checked)}
                />
                <span>
                  <b>ร้านจดทะเบียนภาษีมูลค่าเพิ่ม (VAT)</b>
                  <br />
                  <span className="text-xs text-slate-500">ใบเสร็จในร้านจะแสดง VAT และเลขผู้เสียภาษี</span>
                </span>
              </label>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-emerald-500"
                  checked={v.wantsTaxInvoice}
                  onChange={(e) => set("wantsTaxInvoice", e.target.checked)}
                />
                <span>
                  <b>ต้องการใบกำกับภาษีเต็มรูปสำหรับค่าเช่าแพ็กเกจ</b>
                  <br />
                  <span className="text-xs text-slate-500">ออกในชื่อผู้เสียภาษีด้านล่าง</span>
                </span>
              </label>
            </div>

            {needTax && (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>ประเภทผู้เสียภาษี</label>
                  <select
                    className={inputCls}
                    value={v.taxpayerType}
                    onChange={(e) => set("taxpayerType", e.target.value as SignupInput["taxpayerType"])}
                  >
                    <option value="individual">บุคคลธรรมดา</option>
                    <option value="company">นิติบุคคล</option>
                  </select>
                </div>
                {field("taxpayerName", v.taxpayerType === "company" ? "ชื่อบริษัท" : "ชื่อ-นามสกุลผู้เสียภาษี")}
                {field("taxId", "เลขประจำตัวผู้เสียภาษี 13 หลัก", { inputMode: "numeric", maxLength: 17 })}
                {field("rdBranchCode", "เลขสาขา (สำนักงานใหญ่ = 00000)", { inputMode: "numeric", maxLength: 5 })}
              </div>
            )}

            {v.vatRegistered && (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>อัตรา VAT (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step="0.01"
                    className={inputCls}
                    value={v.vatRate}
                    onChange={(e) => set("vatRate", Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className={labelCls}>ราคาสินค้าในร้าน</label>
                  <select
                    className={inputCls}
                    value={v.vatMode}
                    onChange={(e) => set("vatMode", e.target.value as SignupInput["vatMode"])}
                  >
                    <option value="included">รวม VAT แล้ว</option>
                    <option value="excluded">ยังไม่รวม VAT</option>
                  </select>
                </div>
              </div>
            )}

            <div className="mt-5">
              <label className={labelCls}>ข้อความท้ายใบเสร็จ</label>
              <textarea
                className={inputCls}
                rows={2}
                value={v.receiptFooter}
                onChange={(e) => set("receiptFooter", e.target.value)}
              />
            </div>
          </section>
        )}

        <div className="flex items-center justify-between">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-200"
            >
              <ArrowLeft className="h-4 w-4" /> ย้อนกลับ
            </button>
          ) : (
            <span />
          )}
          {step < STEPS.length - 1 && (
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
            >
              ถัดไป <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Summary */}
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-3xl bg-slate-900 p-6 text-white shadow-xl">
          <p className="text-sm font-bold text-emerald-300">สรุปคำสั่งซื้อ</p>
          <div className="mt-4 flex justify-between text-sm">
            <span>
              แพ็กเกจ {selected.name} ({v.billingCycle === "yearly" ? "รายปี" : "รายเดือน"})
            </span>
            <span className="font-bold">{formatBaht(amount)}</span>
          </div>
          <p className="mt-1 text-xs text-slate-400">ราคารวม VAT แล้ว · เริ่มใช้งานทันทีหลังชำระเงิน</p>
          <div className="mt-4 border-t border-white/10 pt-4">
            <p className="text-xs text-slate-400">ร้านของคุณจะอยู่ที่</p>
            <p className="truncate font-mono text-sm text-emerald-300">
              {v.slug || "your-shop"}.{ROOT}
              {port}
            </p>
            {v.shopName && <p className="mt-1 truncate text-sm">{v.shopName}</p>}
          </div>
          <div className="mt-4 flex items-end justify-between border-t border-white/10 pt-4">
            <span className="text-sm">ยอดชำระวันนี้</span>
            <span className="text-3xl font-extrabold">{formatBaht(amount)}</span>
          </div>
          {errors.form && <p className="mt-3 text-sm text-rose-300">{errors.form}</p>}
          {step === STEPS.length - 1 && (
            <div className="mt-5">
              <label className="flex items-start gap-2 text-xs leading-5 text-slate-300">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
                  checked={v.acceptTerms}
                  onChange={(e) => set("acceptTerms", e.target.checked)}
                />
                <span>
                  ฉันยอมรับ{" "}
                  <a href="/terms" target="_blank" className="font-bold text-emerald-300 underline">เงื่อนไขการใช้บริการ</a>{" "}
                  และ{" "}
                  <a href="/refund-policy" target="_blank" className="font-bold text-emerald-300 underline">นโยบายการคืนเงิน</a>{" "}
                  และรับทราบ{" "}
                  <a href="/privacy" target="_blank" className="font-bold text-emerald-300 underline">นโยบายความเป็นส่วนตัว</a>
                </span>
              </label>
              {errors.acceptTerms && <p className="mt-1 text-xs font-semibold text-rose-300">{errors.acceptTerms}</p>}
            </div>
          )}
          {step === STEPS.length - 1 ? (
            <button
              type="submit"
              disabled={submitting}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 font-bold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              ไปหน้าชำระเงิน <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <p className="mt-6 text-center text-xs text-slate-400">กรอกให้ครบ {STEPS.length} ขั้นเพื่อไปหน้าชำระเงิน</p>
          )}
        </div>
      </aside>
    </form>
  );
}
