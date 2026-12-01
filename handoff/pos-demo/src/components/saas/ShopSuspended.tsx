import { headers } from "next/headers";
import { Ban } from "lucide-react";
import { marketingOrigin } from "@/lib/saas/hosts";
import Logo from "./Logo";

/** ร้านถูกระงับ/ยกเลิก: เข้าใช้ POS ไม่ได้ ให้ไปจัดการที่หน้าบัญชีบนเว็บเช่าแพลน */
export default function ShopSuspended({ name, canceled }: { name: string; canceled: boolean }) {
  const site = marketingOrigin(headers().get("host"), headers().get("x-forwarded-proto"));
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 px-4 text-center">
      <Logo />
      <div className="max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <Ban className="mx-auto h-12 w-12 text-rose-300" />
        <h1 className="mt-4 text-xl font-extrabold text-slate-900">
          {name} {canceled ? "ยกเลิกการใช้งานแล้ว" : "ถูกระงับการใช้งานชั่วคราว"}
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          ข้อมูลร้านยังอยู่ครบ กรุณาตรวจสอบสถานะบัญชี หรือติดต่อทีมงานเพื่อเปิดใช้งานอีกครั้ง
        </p>
        <a
          href={`${site}/account`}
          className="mt-6 inline-flex rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
        >
          ไปหน้าบัญชีของฉัน
        </a>
      </div>
    </div>
  );
}
