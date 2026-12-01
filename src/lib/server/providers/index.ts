import type { Provider } from "@prisma/client";
import { mockProvider } from "./mock";
import { omiseProvider } from "./omise";
import type { PaymentProvider } from "./types";

export * from "./types";

/** provider ที่ใช้สร้าง charge ใหม่ เลือกด้วย PAYMENT_PROVIDER (mock | omise) */
export function activeProvider(): PaymentProvider {
  const p = (process.env.PAYMENT_PROVIDER || "mock").toLowerCase();
  if (p === "omise") return omiseProvider;
  if (p === "mock") {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_MOCK_PAYMENTS !== "1")
      throw new Error("PAYMENT_PROVIDER=mock ใช้ใน production ไม่ได้");
    return mockProvider;
  }
  throw new Error(`PAYMENT_PROVIDER ไม่รู้จัก: ${p}`);
}

/** provider ของ payment ที่สร้างไว้แล้ว (เผื่อสลับ provider ระหว่างทาง) */
export function providerFor(name: Provider): PaymentProvider {
  if (name === "OMISE") return omiseProvider;
  if (name === "MOCK") return mockProvider;
  throw new Error(`ยังไม่รองรับ provider ${name}`);
}

export const isMockMode = () => (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";

/** customer id ที่ใช้กับ provider นี้ได้ (กันเอา id ของ mock ไปใช้กับ Omise หลังสลับ provider) */
export function reusableCustomer(provider: PaymentProvider, cur: string | null | undefined): string | null {
  if (!cur) return null;
  const isMockId = cur.startsWith("cust_mock_");
  return provider.name === "MOCK" ? (isMockId ? cur : null) : isMockId ? null : cur;
}
