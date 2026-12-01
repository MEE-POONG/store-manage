import { sellerInfo } from "./invoices";

/**
 * โหมดของเว็บ ดูจากผู้ให้บริการชำระเงิน
 *   demo = mock (ไม่มีการตัดเงินจริง) | test = Omise test key | live = Omise live key
 */
export type SiteMode = "demo" | "test" | "live";

export function siteMode(): SiteMode {
  const p = (process.env.PAYMENT_PROVIDER || "mock").toLowerCase();
  if (p !== "omise") return "demo";
  return (process.env.OMISE_SECRET_KEY || "").startsWith("skey_test_") ? "test" : "live";
}

/** ลิงก์/ปุ่มสำหรับนักพัฒนา (เช่น ลิงก์หลังบ้านบนเมนูหน้าเว็บ) ซ่อนบน production */
export const showDevLinks = () => process.env.NODE_ENV !== "production";

export const supportEmail = () => process.env.SUPPORT_EMAIL || "";

/** ข้อมูลบริษัทผู้ให้บริการสำหรับหน้าเว็บ/หน้ากฎหมาย (มาจาก SELLER_* ชุดเดียวกับใบกำกับภาษี) */
export function companyInfo() {
  const s = sellerInfo();
  return {
    name: s.configured ? s.name : "[ชื่อบริษัทผู้ให้บริการ]",
    address: s.configured ? s.address : "[ที่อยู่บริษัท]",
    taxId: s.configured ? s.taxId : "[เลขประจำตัวผู้เสียภาษี]",
    phone: s.phone || "",
    email: supportEmail() || "[อีเมลติดต่อ]",
    configured: s.configured && Boolean(supportEmail()),
  };
}

/** ร่างหน้ากฎหมายยังไม่ผ่านการตรวจ (ตั้ง LEGAL_PAGES_REVIEWED=1 หลังฝ่ายกฎหมายตรวจแล้ว) */
export const legalDraft = () => process.env.LEGAL_PAGES_REVIEWED !== "1";

export const refundWindowDays = () => {
  const n = Number(process.env.REFUND_WINDOW_DAYS ?? 7);
  return Number.isFinite(n) && n >= 0 && n <= 60 ? Math.floor(n) : 7;
};
