import crypto from "node:crypto";
import { prisma } from "../prisma";
import type { ChargeWebhookPayload } from "../payments";
import type { CreateChargeInput, NormalizedCharge, PaymentProvider, SaveCardInput } from "./types";
import { ProviderError } from "./types";

/**
 * Mock gateway บนเครื่อง: พฤติกรรมเหมือน Omise แบบย่อ
 *  - บัตร: ตอบ pending แล้วยิง webhook (มีลายเซ็น HMAC) กลับมาที่ /api/webhooks/payment ใน 1.2 วินาที
 *  - พร้อมเพย์: ตอบ pending + QR ปลอม รอกดปุ่ม "จำลองจ่ายแล้ว" (simulate)
 *  - บัตรที่บันทึกไว้ (cust_mock_ok_... / cust_mock_fail_...): ตัดแบบไม่มีคนอยู่หน้าจอ ได้ผลทันที
 *    บัตรจำลองที่ใช้ตอนบันทึกเป็นตัวกำหนดว่ารอบต่ออายุจะผ่านหรือไม่
 */
export const MOCK_WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || "mock_whsec_dev_only";

export function signMock(body: string): string {
  return crypto.createHmac("sha256", MOCK_WEBHOOK_SECRET).update(body).digest("hex");
}

export function verifyMockSignature(body: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = Buffer.from(signMock(body));
  const got = Buffer.from(signature);
  return expected.length === got.length && crypto.timingSafeEqual(expected, got);
}

export function newMockId(prefix: string) {
  return `${prefix}_test_${crypto.randomBytes(9).toString("base64url")}`;
}

/** ข้อความเมื่อจ่ายไม่สำเร็จ แยกตามวิธีจ่าย (พร้อมเพย์ไม่ใช่บัตร ห้ามบอกว่า "บัตรถูกปฏิเสธ") */
const MOCK_FAILURE: Record<"CARD" | "PROMPTPAY", { code: string; message: string }> = {
  CARD: { code: "payment_rejected", message: "บัตรถูกปฏิเสธโดยธนาคารผู้ออกบัตร (จำลอง)" },
  PROMPTPAY: { code: "failed_processing", message: "ชำระผ่านพร้อมเพย์ไม่สำเร็จ กรุณาสร้าง QR ใหม่แล้วลองอีกครั้ง (จำลอง)" },
};

export function buildMockEvent(
  charge: { id: string; amount: number; paymentId: string },
  outcome: "success" | "fail",
  method: "CARD" | "PROMPTPAY" = "CARD"
): ChargeWebhookPayload {
  return {
    id: newMockId("evnt"),
    key: "charge.complete",
    created_at: new Date().toISOString(),
    data: {
      object: "charge",
      id: charge.id,
      amount: charge.amount,
      currency: "thb",
      status: outcome === "success" ? "successful" : "failed",
      failure_code: outcome === "fail" ? MOCK_FAILURE[method].code : undefined,
      failure_message: outcome === "fail" ? MOCK_FAILURE[method].message : undefined,
      metadata: { payment_id: charge.paymentId },
    },
  };
}

async function sendWebhook(baseUrl: string, event: ChargeWebhookPayload) {
  const raw = JSON.stringify(event);
  const res = await fetch(`${baseUrl}/api/webhooks/payment`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-mock-signature": signMock(raw) },
    body: raw,
  });
  if (!res.ok) throw new Error(`mock webhook HTTP ${res.status}`);
}

/** ยิง webhook หลังหน่วงเวลา; ถ้ายิง HTTP ไม่ได้ ประมวลผลตรงแทน */
function sendLater(baseUrl: string, event: ChargeWebhookPayload, delayMs: number) {
  setTimeout(async () => {
    try {
      await sendWebhook(baseUrl, event);
    } catch (err) {
      console.warn("[mock-gateway] ส่ง webhook ผ่าน HTTP ไม่ได้ ประมวลผลตรงแทน:", err);
      const { processMockEvent } = await import("../payments");
      await processMockEvent(event, true).catch((e) => console.error("[mock-gateway]", e));
    }
  }, delayMs);
}

/** localhost ของเครื่องที่รันแอป (ยิงเข้าตัวเอง ไม่ผ่าน *.localhost) */
function selfBase(returnUri: string): string {
  const port = new URL(returnUri).port || process.env.PORT || "3000";
  return `http://127.0.0.1:${port}`;
}

export const mockProvider: PaymentProvider = {
  name: "MOCK",
  isTestMode: true,

  async createCharge(input: CreateChargeInput): Promise<NormalizedCharge> {
    const id = newMockId("chrg");
    if (input.method === "CARD" && input.customerId && input.offSession) {
      const ok = !input.customerId.includes("_fail_");
      return {
        id,
        amount: input.amount,
        currency: "thb",
        status: ok ? "successful" : "failed",
        failureCode: ok ? null : "insufficient_fund",
        failureMessage: ok ? null : "ยอดเงินในบัตรไม่พอ (จำลอง)",
        paymentId: input.paymentId,
      };
    }
    if (input.method === "CARD") {
      const outcome = input.mockOutcome ?? (input.customerId?.includes("_fail_") ? "fail" : "success");
      const event = buildMockEvent({ id, amount: input.amount, paymentId: input.paymentId }, outcome);
      sendLater(selfBase(input.returnUri), event, 1200);
    }
    return {
      id,
      amount: input.amount,
      currency: "thb",
      status: "pending",
      paymentId: input.paymentId,
      qrImageUrl: input.method === "PROMPTPAY" ? `mock-qr:${id}` : null,
      expiresAt: input.method === "PROMPTPAY" ? new Date(Date.now() + 15 * 60 * 1000) : null,
    };
  },

  async saveCard(input: SaveCardInput) {
    return { customerId: `cust_mock_${input.mockOutcome === "fail" ? "fail" : "ok"}_${crypto.randomBytes(6).toString("hex")}` };
  },

  async retrieveCharge(chargeId: string): Promise<NormalizedCharge> {
    // mock ไม่มีที่เก็บ charge แยก: อ่านจาก Payment ของเราเอง
    const p = await prisma.payment.findUnique({ where: { providerChargeId: chargeId } });
    if (!p) throw new ProviderError("mock charge not found", "not_found");
    const map = { PENDING: "pending", SUCCESSFUL: "successful", FAILED: "failed", EXPIRED: "expired", REFUNDED: "successful" } as const;
    return {
      id: chargeId,
      amount: p.amount,
      currency: "thb",
      status: map[p.status],
      failureCode: p.failureCode,
      failureMessage: p.failureMessage,
      paymentId: p.id,
      qrImageUrl: p.qrImageUrl,
      expiresAt: p.expiresAt,
    };
  },

  async refund(chargeId: string, amount: number) {
    const p = await prisma.payment.findUnique({ where: { providerChargeId: chargeId } });
    if (!p) throw new ProviderError("mock charge not found", "not_found");
    if (amount < 1 || amount > p.amount) throw new ProviderError("mock refund amount invalid", "invalid_amount");
    return { id: newMockId("rfnd") };
  },

  async simulate(chargeId: string, outcome: "success" | "fail", ctx: { baseUrl: string }) {
    const p = await prisma.payment.findUnique({ where: { providerChargeId: chargeId } });
    if (!p) throw new ProviderError("mock charge not found", "not_found");
    const port = new URL(ctx.baseUrl).port || process.env.PORT || "3000";
    sendLater(`http://127.0.0.1:${port}`, buildMockEvent({ id: chargeId, amount: p.amount, paymentId: p.id }, outcome, p.method), 300);
  },
};
