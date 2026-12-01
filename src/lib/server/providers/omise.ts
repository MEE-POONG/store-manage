import type { CreateChargeInput, NormalizedCharge, PaymentProvider, SaveCardInput } from "./types";
import { ProviderError } from "./types";

/**
 * Omise REST API (https://docs.opn.ooo) เรียกด้วย fetch ตรง ๆ ไม่ใช้ SDK
 * - บัตร: browser ส่งข้อมูลบัตรให้ Omise.js ได้ token แล้ว server สร้าง charge ด้วย token
 * - พร้อมเพย์: สร้าง charge พร้อม source[type]=promptpay ได้รูป QR กลับมา
 * - webhook ของ Omise ไม่เชื่อเนื้อหา event: ดึง charge จาก API ใหม่ทุกครั้ง (retrieveCharge)
 */
const API = "https://api.omise.co";

function secretKey(): string {
  const k = process.env.OMISE_SECRET_KEY || "";
  if (!/^skey_(test_)?[A-Za-z0-9]+$/.test(k)) throw new ProviderError("OMISE_SECRET_KEY ไม่ได้ตั้งค่าหรือรูปแบบผิด", "config");
  return k;
}

type OmiseCharge = {
  object: "charge";
  id: string;
  amount: number;
  currency: string;
  status: "pending" | "successful" | "failed" | "expired" | "reversed";
  paid: boolean;
  failure_code: string | null;
  failure_message: string | null;
  authorize_uri: string | null;
  expires_at: string | null;
  metadata?: Record<string, string>;
  source?: { type: string; scannable_code?: { image?: { download_uri?: string } } } | null;
};

const FAILURE_TH: Record<string, string> = {
  insufficient_fund: "ยอดเงินในบัตรไม่พอ",
  stolen_or_lost_card: "บัตรถูกระงับ (แจ้งหาย/ถูกขโมย)",
  failed_processing: "ธนาคารปฏิเสธรายการ",
  payment_rejected: "ธนาคารปฏิเสธรายการ",
  invalid_security_code: "รหัส CVV ไม่ถูกต้อง",
  failed_fraud_check: "รายการไม่ผ่านการตรวจสอบความปลอดภัย",
  invalid_account_number: "หมายเลขบัตรไม่ถูกต้อง",
  confirmed_amount_mismatch: "ยอดเงินไม่ตรง",
  timeout: "หมดเวลาการชำระเงิน",
};

async function call<T>(method: "GET" | "POST" | "PATCH", path: string, form?: Record<string, string>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${secretKey()}:`).toString("base64")}`,
        ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body: form ? new URLSearchParams(form).toString() : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new ProviderError(`omise network: ${e instanceof Error ? e.message : e}`, "network", "เชื่อมต่อระบบชำระเงินไม่ได้ ลองใหม่อีกครั้ง");
  }
  const data = (await res.json().catch(() => ({}))) as { object?: string; code?: string; message?: string };
  if (!res.ok || data.object === "error") {
    throw new ProviderError(
      `omise ${res.status} ${data.code}: ${data.message}`,
      data.code || `http_${res.status}`,
      data.code === "invalid_card" ? "ข้อมูลบัตรไม่ถูกต้อง" : "ระบบชำระเงินปฏิเสธรายการ"
    );
  }
  return data as T;
}

function normalize(c: OmiseCharge): NormalizedCharge {
  const status = c.status === "reversed" ? "failed" : c.status;
  return {
    id: c.id,
    amount: c.amount,
    currency: c.currency,
    status,
    failureCode: c.failure_code,
    failureMessage:
      status === "failed"
        ? FAILURE_TH[c.failure_code || ""] || c.failure_message || "การชำระเงินไม่สำเร็จ"
        : status === "expired"
        ? "QR หมดอายุ กรุณาสร้าง QR ใหม่"
        : null,
    paymentId: c.metadata?.payment_id ?? null,
    authorizeUri: c.status === "pending" ? c.authorize_uri : null,
    qrImageUrl: c.source?.scannable_code?.image?.download_uri ?? null,
    expiresAt: c.expires_at ? new Date(c.expires_at) : null,
  };
}

export const omiseProvider: PaymentProvider = {
  name: "OMISE",
  get isTestMode() {
    return (process.env.OMISE_SECRET_KEY || "").startsWith("skey_test_");
  },

  async createCharge(input: CreateChargeInput) {
    const form: Record<string, string> = {
      amount: String(input.amount),
      currency: "thb",
      description: input.description.slice(0, 255),
      "metadata[payment_id]": input.paymentId,
      return_uri: input.returnUri,
    };
    if (input.method === "CARD") {
      if (input.customerId) {
        // ตัดบัตรหลักของ customer ที่บันทึกไว้
        if (!/^cust_[A-Za-z0-9_]+$/.test(input.customerId)) throw new ProviderError("bad customer id", "invalid_customer");
        form.customer = input.customerId;
      } else {
        if (!input.cardToken || !/^tokn_[A-Za-z0-9_]+$/.test(input.cardToken))
          throw new ProviderError("missing card token", "invalid_token", "ข้อมูลบัตรไม่ถูกต้อง");
        form.card = input.cardToken;
      }
    } else {
      form["source[type]"] = "promptpay";
    }
    return normalize(await call<OmiseCharge>("POST", "/charges", form));
  },

  async saveCard(input: SaveCardInput) {
    if (!input.cardToken || !/^tokn_[A-Za-z0-9_]+$/.test(input.cardToken))
      throw new ProviderError("missing card token", "invalid_token", "ข้อมูลบัตรไม่ถูกต้อง");
    if (input.customerId && /^cust_[A-Za-z0-9_]+$/.test(input.customerId)) {
      // เพิ่มบัตรใหม่ให้ customer เดิม Omise จะตั้งเป็นบัตรหลัก (default_card)
      const c = await call<{ id: string }>("PATCH", `/customers/${input.customerId}`, { card: input.cardToken });
      return { customerId: c.id };
    }
    const c = await call<{ id: string }>("POST", "/customers", {
      email: input.email,
      description: input.description.slice(0, 255),
      card: input.cardToken,
    });
    return { customerId: c.id };
  },

  async retrieveCharge(chargeId: string) {
    if (!/^chrg_[A-Za-z0-9_]+$/.test(chargeId)) throw new ProviderError("bad charge id", "invalid_id");
    return normalize(await call<OmiseCharge>("GET", `/charges/${chargeId}`));
  },

  async refund(chargeId: string, amount: number) {
    if (!/^chrg_[A-Za-z0-9_]+$/.test(chargeId)) throw new ProviderError("bad charge id", "invalid_id");
    const r = await call<{ id: string }>("POST", `/charges/${chargeId}/refunds`, { amount: String(amount) });
    return { id: r.id };
  },

  async simulate(chargeId: string, outcome: "success" | "fail") {
    if (!this.isTestMode) throw new ProviderError("simulate is test-mode only", "forbidden");
    // test mode: บังคับให้ charge (เช่น พร้อมเพย์) สำเร็จ/ล้มเหลวแทนการสแกนจริง
    await call("POST", `/charges/${chargeId}/${outcome === "success" ? "mark_as_paid" : "mark_as_failed"}`);
  },
};
