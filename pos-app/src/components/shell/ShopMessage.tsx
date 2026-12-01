import { Ban, Clock, SearchX, Store } from "lucide-react";

/** หน้าข้อความเต็มจอ: ไม่พบร้าน / ร้านถูกระงับ / ยกเลิก / ยังไม่พร้อม */
export default function ShopMessage({
  kind,
  name,
  manageUrl,
}: {
  kind: "not_found" | "suspended" | "canceled" | "not_ready";
  name?: string;
  manageUrl: string;
}) {
  const t = {
    not_found: { icon: SearchX, title: "ไม่พบร้านนี้", body: "ตรวจสอบชื่อร้านในที่อยู่เว็บอีกครั้ง หรือเข้าร้านจากหน้า “ร้านของฉัน” บนเว็บ SabaiPOS" },
    suspended: {
      icon: Ban,
      title: `${name ?? "ร้านนี้"} ถูกระงับการใช้งานชั่วคราว`,
      body: "ข้อมูลร้านทั้งหมดยังอยู่ครบ ชำระค่าบริการหรือติดต่อทีมงานเพื่อเปิดใช้งานอีกครั้ง",
    },
    canceled: {
      icon: Ban,
      title: `${name ?? "ร้านนี้"} ยกเลิกการใช้งานแล้ว`,
      body: "ร้านนี้หยุดให้บริการแล้ว หากต้องการข้อมูลร้านหรือกลับมาใช้งาน กรุณาติดต่อทีมงาน",
    },
    not_ready: { icon: Clock, title: `${name ?? "ร้านนี้"} ยังไม่พร้อมใช้งาน`, body: "รอการชำระเงินหรือกำลังเตรียมร้าน กรุณาตรวจสอบที่หน้าร้านของฉัน" },
  }[kind];
  const Icon = t.icon;
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 px-4 text-center">
      <div className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
          <Store className="h-5 w-5" />
        </span>
        SabaiPOS
      </div>
      <div className="max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <Icon className="mx-auto h-12 w-12 text-rose-300" />
        <h1 className="mt-4 text-xl font-extrabold text-slate-900">{t.title}</h1>
        <p className="mt-2 text-sm text-slate-500">{t.body}</p>
        <a
          href={manageUrl}
          className="mt-6 inline-flex rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
        >
          {kind === "not_found" ? "ไปหน้าร้านของฉัน" : "จัดการแพ็กเกจ / ชำระเงิน"}
        </a>
      </div>
    </div>
  );
}
