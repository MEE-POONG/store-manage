import type { Invoice } from "@prisma/client";
import { bahtText } from "@/lib/saas/baht-text";
import type { BuyerInfo, CreditNoteInfo, InvoiceLine, SellerInfo } from "@/lib/server/invoices";

const money = (satang: number) =>
  (satang / 100).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thaiDate = (d: Date | string) =>
  new Date(d).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" });

const TITLE: Record<string, string> = {
  tax_invoice: "ใบเสร็จรับเงิน / ใบกำกับภาษี",
  abbreviated: "ใบเสร็จรับเงิน / ใบกำกับภาษีอย่างย่อ",
  credit_note: "ใบลดหนี้",
};

/** เอกสารพิมพ์ได้ (A4) ใช้ทั้งหน้าเจ้าของร้านและหลังบ้าน */
export default function InvoiceDocument({ invoice, paidMethod }: { invoice: Invoice; paidMethod: string }) {
  const seller = invoice.seller as unknown as SellerInfo & { vatRate: number };
  const buyer = invoice.buyer as unknown as BuyerInfo & { lines: InvoiceLine[]; creditNote?: CreditNoteInfo };
  const cn = invoice.kind === "credit_note" ? buyer.creditNote : undefined;
  const full = invoice.kind === "tax_invoice" || Boolean(cn && buyer.taxId);
  return (
    <article className="mx-auto max-w-[800px] bg-white p-10 text-[13px] leading-relaxed text-slate-900 shadow-sm ring-1 ring-slate-200 print:shadow-none print:ring-0">
      <header className="flex items-start justify-between gap-6 border-b border-slate-300 pb-4">
        <div>
          <p className="text-base font-extrabold">{seller.name}</p>
          <p>{seller.address}</p>
          <p>
            เลขประจำตัวผู้เสียภาษี {seller.taxId} · {seller.branch === "00000" ? "สำนักงานใหญ่" : `สาขา ${seller.branch}`}
          </p>
          {seller.phone && <p>โทร {seller.phone}</p>}
        </div>
        <div className="text-right">
          <p className="text-lg font-extrabold">{TITLE[invoice.kind] ?? invoice.kind}</p>
          <p className="text-xs text-slate-500">ต้นฉบับ</p>
          <p className="mt-2">
            เลขที่ <b className="font-mono">{invoice.number}</b>
          </p>
          <p>วันที่ {thaiDate(invoice.issuedAt)}</p>
          {invoice.status === "voided" && <p className="mt-1 font-extrabold text-rose-600">ยกเลิกแล้ว</p>}
        </div>
      </header>

      <section className="mt-4 rounded-lg border border-slate-200 p-3">
        <p className="text-xs font-bold text-slate-500">ลูกค้า</p>
        <p className="font-bold">{buyer.name}</p>
        <p>{buyer.address}</p>
        {full && (
          <p>
            เลขประจำตัวผู้เสียภาษี {buyer.taxId} · {buyer.branch === "00000" ? "สำนักงานใหญ่" : `สาขา ${buyer.branch}`}
          </p>
        )}
        <p className="text-slate-500">
          ร้าน {buyer.shopName} · {buyer.email}
        </p>
      </section>

      {cn && (
        <section className="mt-4 rounded-lg border border-slate-200 p-3">
          <p className="text-xs font-bold text-slate-500">อ้างอิงใบกำกับภาษีเดิม</p>
          <p>
            เลขที่ <b className="font-mono">{cn.originalNumber}</b> ลงวันที่ {thaiDate(cn.originalDate)}
          </p>
          <dl className="mt-1 grid gap-x-6 sm:grid-cols-3">
            <div><dt className="text-xs text-slate-500">มูลค่าตามใบกำกับเดิม</dt><dd>{money(cn.originalTotal)}</dd></div>
            <div><dt className="text-xs text-slate-500">มูลค่าที่ถูกต้อง</dt><dd>{money(cn.correctTotal)}</dd></div>
            <div><dt className="text-xs text-slate-500">ผลต่าง (ลดหนี้)</dt><dd className="font-bold">{money(invoice.total)}</dd></div>
          </dl>
          <p className="mt-1">เหตุผล: {cn.reason}</p>
        </section>
      )}

      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="border-y border-slate-300 text-left text-xs">
            <th className="py-2">รายการ</th>
            <th className="py-2">รอบบริการ</th>
            <th className="py-2 text-right">จำนวนเงิน (บาท)</th>
          </tr>
        </thead>
        <tbody>
          {buyer.lines.map((l, i) => (
            <tr key={i} className="border-b border-slate-100 align-top">
              <td className="py-2 pr-4">{l.description}</td>
              <td className="whitespace-nowrap py-2 pr-4">
                {thaiDate(l.periodStart)} – {thaiDate(l.periodEnd)}
              </td>
              <td className="py-2 text-right">{money(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 flex justify-between gap-6">
        <p className="self-end rounded bg-slate-100 px-3 py-1.5 font-semibold">({bahtText(invoice.total)})</p>
        <dl className="w-64 space-y-1">
          <div className="flex justify-between"><dt>มูลค่าก่อนภาษี</dt><dd>{money(invoice.subtotal)}</dd></div>
          <div className="flex justify-between"><dt>ภาษีมูลค่าเพิ่ม {seller.vatRate}%</dt><dd>{money(invoice.vat)}</dd></div>
          <div className="flex justify-between border-t border-slate-300 pt-1 font-extrabold"><dt>รวมทั้งสิ้น</dt><dd>{money(invoice.total)}</dd></div>
        </dl>
      </div>

      <footer className="mt-8 flex justify-between text-xs text-slate-500">
        <p>{cn ? `คืนเงินผ่าน ${paidMethod}` : `ชำระโดย ${paidMethod}`} · ราคารวมภาษีมูลค่าเพิ่มแล้ว</p>
        <p>เอกสารนี้ออกโดยระบบคอมพิวเตอร์</p>
      </footer>
      {!seller.configured && (
        <p className="mt-4 rounded bg-amber-50 p-2 text-xs font-semibold text-amber-800 print:hidden">
          ยังไม่ได้ตั้งค่าข้อมูลบริษัทผู้ขาย (SELLER_* ใน .env) เอกสารนี้ใช้ทดสอบเท่านั้น
        </p>
      )}
    </article>
  );
}
