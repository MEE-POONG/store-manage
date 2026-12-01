import SignupForm from "@/components/saas/SignupForm";
import type { BillingCycle } from "@/lib/saas/plans";
import { publicPlans } from "@/lib/server/public-plans";

export const metadata = { title: "เปิดร้านใหม่ | SabaiPOS" };
export const dynamic = "force-dynamic";

export default async function SignupPage(props: {
  searchParams: Promise<{ plan?: string; cycle?: string; slug?: string }>;
}) {
  const searchParams = await props.searchParams;
  const plans = await publicPlans();
  const wanted = searchParams.plan || "";
  const plan =
    plans.find((p) => p.id === wanted)?.id ??
    plans.find((p) => p.highlight)?.id ??
    plans[0].id;
  const cycle: BillingCycle = searchParams.cycle === "yearly" ? "yearly" : "monthly";
  return (
    <main className="bg-slate-50 py-12">
      <SignupForm initialPlan={plan} initialCycle={cycle} initialSlug={searchParams.slug || ""} plans={plans} />
    </main>
  );
}
