import { activeProvider, reusableCustomer } from "./providers";
import type { PayConfig } from "@/components/saas/PayClient";

export function payConfig(): PayConfig {
  const p = activeProvider();
  return {
    provider: p.name === "OMISE" ? "omise" : "mock",
    publicKey: p.name === "OMISE" ? process.env.OMISE_PUBLIC_KEY || null : null,
    testMode: p.isTestMode,
  };
}

export const hasSavedCard = (customerId: string | null | undefined) => Boolean(reusableCustomer(activeProvider(), customerId));
