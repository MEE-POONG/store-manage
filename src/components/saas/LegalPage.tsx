/** โครงหน้ากฎหมาย (เงื่อนไข/ความเป็นส่วนตัว/คืนเงิน) */
export default function LegalPage({
  title,
  updated,
  draft,
  children,
}: {
  title: string;
  updated: string;
  draft: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      {draft && (
        <p className="mb-6 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-800 ring-1 ring-amber-200">
          ฉบับร่าง: เนื้อหานี้เป็นแม่แบบ ต้องให้ผู้มีอำนาจ/ฝ่ายกฎหมายของบริษัทตรวจและแก้ไขก่อนเปิดให้บริการจริง
          (ตั้ง LEGAL_PAGES_REVIEWED=1 เมื่อตรวจแล้ว)
        </p>
      )}
      <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">ปรับปรุงล่าสุด {updated}</p>
      <div className="legal mt-8 space-y-6 text-[15px] leading-7 text-slate-700 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-extrabold [&_h2]:text-slate-900 [&_li]:ml-5 [&_li]:list-disc">
        {children}
      </div>
    </main>
  );
}
