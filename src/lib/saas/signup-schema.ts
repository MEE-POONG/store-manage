// ตรวจข้อมูลฟอร์มสมัคร 3 ขั้น (ใช้ทั้งฝั่ง browser และ server)
import { validateSlugFormat } from "./slug";
import type { BillingCycle, PlanId } from "./plans";

export const SHOP_TYPES = [
  { id: "minimart", label: "มินิมาร์ท / ร้านขายของชำ" },
  { id: "retail", label: "ร้านค้าปลีกอื่น ๆ" },
  { id: "cafe", label: "คาเฟ่ / ร้านเครื่องดื่ม" },
  { id: "other", label: "อื่น ๆ" },
] as const;
export type ShopType = (typeof SHOP_TYPES)[number]["id"];

export interface SignupInput {
  // ขั้น 1 บัญชีและแพลน
  plan: PlanId;
  billingCycle: BillingCycle;
  slug: string;
  ownerName: string;
  email: string;
  ownerPhone: string;
  password: string;
  // ขั้น 2 ข้อมูลร้าน
  shopName: string;
  shopType: ShopType;
  firstBranchName: string;
  shopPhone: string;
  addressLine1: string;
  subdistrict: string;
  district: string;
  province: string;
  postcode: string;
  promptPayId: string;
  // ขั้น 3 ภาษีและใบเสร็จ (ข้ามได้)
  vatRegistered: boolean;
  wantsTaxInvoice: boolean;
  taxpayerType: "individual" | "company";
  taxpayerName: string;
  taxId: string;
  rdBranchCode: string;
  vatRate: number;
  vatMode: "included" | "excluded";
  receiptFooter: string;
  acceptTerms: boolean; // ยอมรับเงื่อนไขการใช้บริการ + รับทราบนโยบายความเป็นส่วนตัว
}

export const EMPTY_SIGNUP: SignupInput = {
  plan: "pro",
  billingCycle: "monthly",
  slug: "",
  ownerName: "",
  email: "",
  ownerPhone: "",
  password: "",
  shopName: "",
  shopType: "minimart",
  firstBranchName: "สาขาหลัก",
  shopPhone: "",
  addressLine1: "",
  subdistrict: "",
  district: "",
  province: "",
  postcode: "",
  promptPayId: "",
  vatRegistered: false,
  wantsTaxInvoice: false,
  taxpayerType: "individual",
  taxpayerName: "",
  taxId: "",
  rdBranchCode: "00000",
  vatRate: 7,
  vatMode: "included",
  receiptFooter: "ขอบคุณที่ใช้บริการ",
  acceptTerms: false,
};

export type SignupErrors = Partial<Record<keyof SignupInput | "form", string>>;

const digits = (s: string) => s.replace(/\D/g, "");

/** เลขประจำตัวผู้เสียภาษี / บัตรประชาชน 13 หลัก ตรวจ checksum */
export function isValidThaiTaxId(id: string): boolean {
  const d = digits(id);
  if (d.length !== 13) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(d[12]);
}

export function isValidThaiPhone(p: string): boolean {
  return /^0\d{8,9}$/.test(digits(p));
}

/** พร้อมเพย์: เบอร์มือถือ 10 หลัก หรือเลขประจำตัว 13 หลัก */
export function isValidPromptPayId(p: string): boolean {
  const d = digits(p);
  return (d.length === 10 && d.startsWith("0")) || (d.length === 13 && isValidThaiTaxId(d));
}

function str(v: unknown, max = 200): string {
  return String(v ?? "").trim().slice(0, max);
}

/** แปลงค่าจาก request ให้อยู่ในรูปแบบที่ถูกต้อง (ไม่ตรวจความถูกต้อง) */
export function coerceSignup(body: Record<string, unknown>): SignupInput {
  const plan = (/^[a-z0-9-]{1,30}$/.test(String(body.plan)) ? String(body.plan) : "pro") as PlanId;
  const vatRate = Number(body.vatRate);
  return {
    plan,
    billingCycle: body.billingCycle === "yearly" ? "yearly" : "monthly",
    slug: str(body.slug, 60).toLowerCase(), // ตรวจรูปแบบใน validateStep1 (ไม่แก้ค่าที่ผู้ใช้ยืนยันแล้ว)
    ownerName: str(body.ownerName, 100),
    email: str(body.email, 200).toLowerCase(),
    ownerPhone: digits(str(body.ownerPhone, 30)),
    password: String(body.password ?? "").slice(0, 200),
    shopName: str(body.shopName, 100),
    shopType: (SHOP_TYPES.some((t) => t.id === body.shopType) ? body.shopType : "other") as ShopType,
    firstBranchName: str(body.firstBranchName, 60) || "สาขาหลัก",
    shopPhone: digits(str(body.shopPhone, 30)),
    addressLine1: str(body.addressLine1, 200),
    subdistrict: str(body.subdistrict, 100),
    district: str(body.district, 100),
    province: str(body.province, 100),
    postcode: digits(str(body.postcode, 10)),
    promptPayId: digits(str(body.promptPayId, 30)),
    vatRegistered: body.vatRegistered === true,
    wantsTaxInvoice: body.wantsTaxInvoice === true,
    taxpayerType: body.taxpayerType === "company" ? "company" : "individual",
    taxpayerName: str(body.taxpayerName, 200),
    taxId: digits(str(body.taxId, 30)),
    rdBranchCode: digits(str(body.rdBranchCode, 10)) || "00000",
    vatRate: Number.isFinite(vatRate) && vatRate >= 0 && vatRate <= 30 ? vatRate : 7,
    vatMode: body.vatMode === "excluded" ? "excluded" : "included",
    receiptFooter: str(body.receiptFooter, 300),
    acceptTerms: body.acceptTerms === true,
  };
}

export function validateStep1(v: SignupInput): SignupErrors {
  const e: SignupErrors = {};
  const slugErr = validateSlugFormat(v.slug);
  if (slugErr) e.slug = slugErr;
  if (!v.ownerName) e.ownerName = "กรุณากรอกชื่อเจ้าของร้าน";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) e.email = "อีเมลไม่ถูกต้อง";
  if (!isValidThaiPhone(v.ownerPhone)) e.ownerPhone = "เบอร์มือถือไม่ถูกต้อง (เช่น 0812345678)";
  if (v.password.length < 8) e.password = "รหัสผ่านอย่างน้อย 8 ตัวอักษร";
  return e;
}

export function validateStep2(v: SignupInput): SignupErrors {
  const e: SignupErrors = {};
  if (!v.shopName) e.shopName = "กรุณากรอกชื่อร้าน";
  if (!isValidThaiPhone(v.shopPhone)) e.shopPhone = "เบอร์โทรร้านไม่ถูกต้อง";
  if (!v.addressLine1) e.addressLine1 = "กรุณากรอกบ้านเลขที่ / ถนน";
  if (!v.subdistrict) e.subdistrict = "กรุณากรอกแขวง / ตำบล";
  if (!v.district) e.district = "กรุณากรอกเขต / อำเภอ";
  if (!v.province) e.province = "กรุณากรอกจังหวัด";
  if (!/^\d{5}$/.test(v.postcode)) e.postcode = "รหัสไปรษณีย์ 5 หลัก";
  if (v.promptPayId && !isValidPromptPayId(v.promptPayId))
    e.promptPayId = "ใช้เบอร์มือถือ 10 หลัก หรือเลขประจำตัว 13 หลัก";
  return e;
}

export function validateStep3(v: SignupInput): SignupErrors {
  const e: SignupErrors = {};
  const needTax = v.vatRegistered || v.wantsTaxInvoice;
  if (needTax) {
    if (!v.taxpayerName) e.taxpayerName = "กรุณากรอกชื่อผู้เสียภาษี";
    if (!isValidThaiTaxId(v.taxId)) e.taxId = "เลขประจำตัวผู้เสียภาษีไม่ถูกต้อง";
    if (!/^\d{5}$/.test(v.rdBranchCode)) e.rdBranchCode = "เลขสาขา 5 หลัก (สำนักงานใหญ่ = 00000)";
  } else if (v.taxId && !isValidThaiTaxId(v.taxId)) {
    e.taxId = "เลขประจำตัวผู้เสียภาษีไม่ถูกต้อง";
  }
  if (!v.acceptTerms) e.acceptTerms = "กรุณายอมรับเงื่อนไขการใช้บริการก่อนชำระเงิน";
  return e;
}

export function validateSignup(v: SignupInput): SignupErrors {
  return { ...validateStep1(v), ...validateStep2(v), ...validateStep3(v) };
}

/** แปลงเป็น ShopProfile สำหรับบันทึกใน Tenant.profile */
export function toShopProfile(v: SignupInput) {
  const needTax = v.vatRegistered || v.wantsTaxInvoice;
  return {
    shopType: v.shopType,
    phone: v.shopPhone,
    address: {
      line1: v.addressLine1,
      subdistrict: v.subdistrict,
      district: v.district,
      province: v.province,
      postcode: v.postcode,
    },
    firstBranchName: v.firstBranchName,
    promptPayId: v.promptPayId || null,
    vatRegistered: v.vatRegistered,
    wantsTaxInvoice: v.wantsTaxInvoice,
    taxpayerType: needTax || v.taxId ? v.taxpayerType : null,
    taxpayerName: needTax ? v.taxpayerName : v.taxpayerName || null,
    taxId: v.taxId || null,
    rdBranchCode: needTax || v.taxId ? v.rdBranchCode : null,
    vatRate: v.vatRate,
    vatMode: v.vatMode,
    receiptFooter: v.receiptFooter || null,
  };
}
