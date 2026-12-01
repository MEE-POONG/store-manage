import type { Invoice, Payment, Prisma, Tenant } from "@prisma/client";

/**
 * ใบกำกับภาษีค่าเช่าแพลน
 * - ราคาแพลนรวม VAT แล้ว (VAT_RATE ค่าเริ่มต้น 7) แยกฐานภาษีกับ VAT ตอนออกเอกสาร
 * - เลขที่เรียงต่อเนื่องรายเดือน: INV-YYMM-00001 (YYMM ตามเวลาไทย ค.ศ.) ใช้ Counter กันเลขซ้ำ/ข้าม
 * - ลูกค้าที่ขอใบกำกับเต็มรูปและมีเลขผู้เสียภาษี -> kind "tax_invoice"
 *   ไม่ได้ขอ -> kind "abbreviated" (ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ) ใช้เลขชุดเดียวกัน
 * - ข้อมูลผู้ขาย/ผู้ซื้อ snapshot ลงเอกสาร ณ วันออก (แก้โปรไฟล์ทีหลังเอกสารเดิมไม่เปลี่ยน)
 */
export interface SellerInfo {
  name: string;
  taxId: string;
  branch: string;
  address: string;
  phone: string;
  configured: boolean;
}

export function sellerInfo(): SellerInfo {
  const name = process.env.SELLER_NAME || "";
  const taxId = process.env.SELLER_TAX_ID || "";
  return {
    name: name || "(ยังไม่ได้ตั้งค่า SELLER_NAME)",
    taxId: taxId || "-",
    branch: process.env.SELLER_BRANCH || "00000",
    address: process.env.SELLER_ADDRESS || "(ยังไม่ได้ตั้งค่า SELLER_ADDRESS)",
    phone: process.env.SELLER_PHONE || "",
    configured: Boolean(name && taxId && process.env.SELLER_ADDRESS),
  };
}

export const vatRate = () => {
  const r = Number(process.env.VAT_RATE ?? 7);
  return Number.isFinite(r) && r >= 0 && r <= 30 ? r : 7;
};

/** แยก VAT ออกจากยอดรวม (สตางค์) */
export function splitVat(total: number, rate = vatRate()) {
  const subtotal = Math.round((total * 100) / (100 + rate));
  return { subtotal, vat: total - subtotal, total };
}

export function yymmBangkok(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", year: "2-digit", month: "2-digit" }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")!.value;
  const m = parts.find((p) => p.type === "month")!.value;
  return `${y}${m}`;
}

export interface BuyerInfo {
  name: string;
  taxId: string | null;
  branch: string | null;
  address: string;
  email: string;
  phone: string;
  shopName: string;
}

export interface InvoiceLine {
  description: string;
  periodStart: string;
  periodEnd: string;
  amount: number; // สตางค์ รวม VAT
}

/** ออกใบกำกับภาษีให้ payment ที่สำเร็จ (เรียกใน transaction เดียวกับการยืนยันการจ่าย) */
export async function issueInvoice(
  tx: Prisma.TransactionClient,
  payment: Payment,
  tenant: Tenant & { owner: { name: string; email: string; phone: string } },
  description: string,
  issuedAt = new Date()
): Promise<Invoice> {
  const existing = await tx.invoice.findFirst({ where: { paymentId: payment.id, kind: { not: "credit_note" } } });
  if (existing) return existing;

  const pr = tenant.profile;
  const full = Boolean((pr.wantsTaxInvoice || pr.vatRegistered) && pr.taxId && pr.taxpayerName);
  const a = pr.address;
  const buyer: BuyerInfo = {
    name: full ? pr.taxpayerName! : tenant.owner.name,
    taxId: full ? pr.taxId : null,
    branch: full ? pr.rdBranchCode || "00000" : null,
    address: `${a.line1} แขวง/ตำบล${a.subdistrict} เขต/อำเภอ${a.district} จังหวัด${a.province} ${a.postcode}`,
    email: tenant.owner.email,
    phone: tenant.owner.phone,
    shopName: tenant.name,
  };

  const prefix = `INV-${yymmBangkok(issuedAt)}`;
  const counter = await tx.counter.upsert({
    where: { id: prefix },
    create: { id: prefix, value: 1 },
    update: { value: { increment: 1 } },
  });
  const number = `${prefix}-${String(counter.value).padStart(5, "0")}`;
  const { subtotal, vat, total } = splitVat(payment.amount);
  const line: InvoiceLine = {
    description,
    periodStart: payment.periodStart.toISOString(),
    periodEnd: payment.periodEnd.toISOString(),
    amount: payment.amount,
  };

  return tx.invoice.create({
    data: {
      number,
      kind: full ? "tax_invoice" : "abbreviated",
      paymentId: payment.id,
      tenantId: tenant.id,
      seller: { ...sellerInfo(), vatRate: vatRate() } as unknown as Prisma.InputJsonValue,
      buyer: { ...buyer, lines: [line] } as unknown as Prisma.InputJsonValue,
      subtotal,
      vat,
      total,
      issuedAt,
    },
  });
}

/** ข้อมูลอ้างอิงที่ใบลดหนี้ต้องแสดง (ป.รัษฎากร ม.86/10) */
export interface CreditNoteInfo {
  originalId: string;
  originalNumber: string;
  originalDate: string;
  originalTotal: number; // มูลค่าตามใบกำกับเดิม (สตางค์ รวม VAT)
  correctTotal: number; // มูลค่าที่ถูกต้องหลังลดหนี้
  reason: string;
}

/**
 * ออกใบลดหนี้ CN-YYMM-00001 อ้างอิงใบกำกับเดิม (replacesId) เมื่อคืนเงิน
 * ข้อมูลผู้ขาย/ผู้ซื้อ copy จากใบเดิม ยอดลดหนี้แยก VAT ด้วยอัตราเดียวกับใบเดิม
 */
export async function issueCreditNote(
  tx: Prisma.TransactionClient,
  original: Invoice,
  amount: number,
  reason: string,
  alreadyCredited: number,
  issuedAt = new Date()
): Promise<Invoice> {
  const seller = original.seller as unknown as SellerInfo & { vatRate: number };
  const buyer = original.buyer as unknown as BuyerInfo & { lines: InvoiceLine[] };
  const rate = typeof seller.vatRate === "number" ? seller.vatRate : vatRate();
  const prefix = `CN-${yymmBangkok(issuedAt)}`;
  const counter = await tx.counter.upsert({
    where: { id: prefix },
    create: { id: prefix, value: 1 },
    update: { value: { increment: 1 } },
  });
  const number = `${prefix}-${String(counter.value).padStart(5, "0")}`;
  const { subtotal, vat, total } = splitVat(amount, rate);
  const first = buyer.lines?.[0];
  const line: InvoiceLine = {
    description: `ลดหนี้/คืนเงิน อ้างอิง ${original.number}${first ? ` (${first.description})` : ""}`,
    periodStart: first?.periodStart ?? original.issuedAt.toISOString(),
    periodEnd: first?.periodEnd ?? original.issuedAt.toISOString(),
    amount,
  };
  const creditNote: CreditNoteInfo = {
    originalId: original.id,
    originalNumber: original.number,
    originalDate: original.issuedAt.toISOString(),
    originalTotal: original.total - alreadyCredited,
    correctTotal: original.total - alreadyCredited - amount,
    reason,
  };
  return tx.invoice.create({
    data: {
      number,
      kind: "credit_note",
      paymentId: original.paymentId,
      tenantId: original.tenantId,
      seller: original.seller as Prisma.InputJsonValue,
      buyer: { ...buyer, lines: [line], creditNote } as unknown as Prisma.InputJsonValue,
      subtotal,
      vat,
      total,
      replacesId: original.id,
      issuedAt,
    },
  });
}
