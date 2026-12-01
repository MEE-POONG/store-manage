// คำนวณเงินแบบสตางค์ (จำนวนเต็ม) แล้วค่อยแปลงเป็นบาท 2 ตำแหน่ง ใช้ทั้งหน้าขายและ server ให้ตัวเลขตรงกัน

export const toSatang = (baht: number) => Math.round((Number(baht) || 0) * 100);
export const toBaht = (satang: number) => Math.round(satang) / 100;
export const round2 = (n: number) => toBaht(toSatang(n));

export interface TotalsInput {
  lines: { price: number; quantity: number }[];
  discount: number;
  vatRate: number;
  vatIncluded: boolean;
}

export interface Totals {
  subtotal: number; // รวมราคาสินค้า
  discount: number; // ส่วนลดที่ใช้จริง (ไม่เกินยอด)
  net: number; // หลังหักส่วนลด
  vatAmount: number;
  total: number; // ยอดที่ลูกค้าต้องจ่าย
}

/**
 * VAT รวมใน: ยอดจ่าย = net, VAT = net * r / (100 + r)
 * VAT แยกนอก: ยอดจ่าย = net + VAT, VAT = net * r / 100
 */
export function computeTotals({ lines, discount, vatRate, vatIncluded }: TotalsInput): Totals {
  const sub = lines.reduce((s, l) => s + toSatang(l.price) * Math.max(0, Math.floor(l.quantity)), 0);
  const disc = Math.min(Math.max(0, toSatang(discount)), sub);
  const net = sub - disc;
  const rate = Math.max(0, Number(vatRate) || 0);
  const vat = vatIncluded ? Math.round((net * rate) / (100 + rate)) : Math.round((net * rate) / 100);
  const total = vatIncluded ? net : net + vat;
  return { subtotal: toBaht(sub), discount: toBaht(disc), net: toBaht(net), vatAmount: toBaht(vat), total: toBaht(total) };
}

export function formatMoney(n: number, digits = 2) {
  return (Number(n) || 0).toLocaleString("th-TH", { minimumFractionDigits: digits, maximumFractionDigits: 2 });
}

/** วันที่ YYYY-MM-DD ตามเวลาไทย (ใช้เป็น key ลิ้นชักเงินสดรายวัน) */
export function bangkokDateKey(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
