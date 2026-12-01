import { notFound } from "next/navigation";
import { getCheckout } from "@/lib/server/checkout";
import { hasCheckoutAccess } from "@/lib/server/checkout-token";
import { refreshPending } from "@/lib/server/charge";
import { baht } from "@/lib/server/billing";
import { activeProvider } from "@/lib/server/providers";
import CheckoutClient, { type PaymentConfig } from "@/components/saas/CheckoutClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "ชำระเงิน | SabaiPOS" };

export default async function CheckoutPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ return?: string }>;
}) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
  // เปิดได้เฉพาะ browser ที่สมัคร หรือเจ้าของที่กด "ชำระเงินต่อ" จากหน้าบัญชี (cookie)
  if (!(await hasCheckoutAccess(params.id))) notFound();
  let c = await getCheckout(params.id);
  if (!c) notFound();
  if (c.status === "processing" && c.last) {
    await refreshPending(c.last.id, true);
    c = (await getCheckout(params.id)) ?? c;
  }
  const provider = activeProvider();
  const pendingQr =
    c.status === "processing" && c.last?.method === "PROMPTPAY"
      ? { method: "promptpay" as const, qrImageUrl: c.last.qrImageUrl, expiresAt: c.last.expiresAt?.toISOString() ?? null }
      : c.status === "processing"
      ? { method: "card" as const, qrImageUrl: null, expiresAt: null }
      : null;
  const config: PaymentConfig = {
    provider: provider.name === "OMISE" ? "omise" : "mock",
    publicKey: provider.name === "OMISE" ? process.env.OMISE_PUBLIC_KEY || null : null,
    testMode: provider.isTestMode,
    pending: pendingQr,
    returned: searchParams.return === "1",
  };
  return (
    <main className="bg-slate-50 py-12">
      <CheckoutClient
        config={config}
        order={{
          id: c.sub.id,
          planName: c.plan.name,
          billingCycle: c.cycle,
          amount: baht(c.amount),
          shopName: c.tenant.name,
          slug: c.tenant.slug,
          email: c.owner.email,
          status: c.status,
        }}
      />
    </main>
  );
}
