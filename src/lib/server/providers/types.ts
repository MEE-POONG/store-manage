import type { PayMethod, Provider } from "@prisma/client";

/** สถานะ charge ที่ทุก provider แปลงมาเป็นแบบเดียวกัน */
export type ChargeStatus = "pending" | "successful" | "failed" | "expired";

export interface NormalizedCharge {
  id: string; // chrg_...
  amount: number; // สตางค์
  currency: string; // thb
  status: ChargeStatus;
  failureCode?: string | null;
  failureMessage?: string | null;
  paymentId?: string | null; // metadata.payment_id ที่เราใส่ตอนสร้าง
  authorizeUri?: string | null; // บัตรที่ต้องยืนยัน 3-D Secure
  qrImageUrl?: string | null; // พร้อมเพย์
  expiresAt?: Date | null;
}

export interface CreateChargeInput {
  paymentId: string;
  amount: number; // สตางค์
  method: PayMethod;
  cardToken?: string; // tokn_... จาก Omise.js (ข้อมูลบัตรไม่ผ่าน server เรา)
  customerId?: string; // cust_... ตัดบัตรที่บันทึกไว้ (ใช้แทน cardToken)
  /** true = ระบบตัดเองโดยลูกค้าไม่ได้อยู่หน้าจอ (ต่ออายุอัตโนมัติ) */
  offSession?: boolean;
  returnUri: string; // กลับมาหน้า checkout หลังยืนยัน 3-D Secure
  description: string;
  /** mock เท่านั้น: ผลที่ต้องการจำลองสำหรับบัตร */
  mockOutcome?: "success" | "fail";
}

export interface SaveCardInput {
  cardToken?: string; // tokn_... (omise)
  customerId?: string | null; // มีอยู่แล้ว = เพิ่มบัตรใหม่เป็นบัตรหลัก
  email: string;
  description: string;
  /** mock เท่านั้น: บัตรนี้จะตัดผ่าน/ไม่ผ่านตอนต่ออายุ */
  mockOutcome?: "success" | "fail";
}

/**
 * ห่อผู้ให้บริการชำระเงินไว้หลัง interface เดียว สลับด้วย PAYMENT_PROVIDER เท่านั้น
 * (mock = จำลองบนเครื่อง, omise = Omise test/live ตาม key)
 */
export interface PaymentProvider {
  name: Provider;
  createCharge(input: CreateChargeInput): Promise<NormalizedCharge>;
  retrieveCharge(chargeId: string): Promise<NormalizedCharge>;
  /** บันทึกบัตรไว้ตัดรอบถัดไป คืน customer id */
  saveCard(input: SaveCardInput): Promise<{ customerId: string }>;
  /** คืนเงิน (บางส่วนได้) คืน refund id */
  refund(chargeId: string, amount: number): Promise<{ id: string }>;
  /** โหมดทดสอบเท่านั้น: ทำให้ charge ที่รออยู่สำเร็จ/ล้มเหลว (แทนการสแกน QR จริง) */
  simulate?(chargeId: string, outcome: "success" | "fail", ctx: { baseUrl: string }): Promise<void>;
  isTestMode: boolean;
}

export class ProviderError extends Error {
  constructor(message: string, public code = "provider_error", public userMessage = "ระบบชำระเงินขัดข้อง ลองใหม่อีกครั้ง") {
    super(message);
  }
}
