import { redirect } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { getShopSession } from "@/lib/server/session";
import { latestSubscription } from "@/lib/server/tenants";
import { getPlan } from "@/lib/saas/plans";
import { POSProvider } from "@/context/POSContext";
import PosApp from "@/components/PosApp";
import ShopNotFound from "@/components/saas/ShopNotFound";
import ShopSuspended from "@/components/saas/ShopSuspended";

export const dynamic = "force-dynamic";

// หน้าร้านเดโมในแอปนี้ (เฟส 4 ย้ายไปแอป POS ของอีกทีม)
const findShop = (slug: string) =>
  prisma.tenant.findFirst({ where: { slug, status: { not: "PENDING_PAYMENT" } } });

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const tenant = await findShop(params.slug);
  return { title: tenant ? `${tenant.name} | SabaiPOS` : "ไม่พบร้าน | SabaiPOS" };
}

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams: { welcome?: string };
}) {
  const tenant = await findShop(params.slug);
  if (!tenant) return <ShopNotFound slug={params.slug} />;
  if (tenant.status === "SUSPENDED" || tenant.status === "CANCELED")
    return <ShopSuspended name={tenant.name} canceled={tenant.status === "CANCELED"} />;

  const session = await getShopSession(params.slug);
  if (!session) redirect("/login");

  const sub = await latestSubscription(tenant.id);
  const plan = getPlan(sub?.planCode);
  return (
    <POSProvider
      tenant={{ storeName: tenant.name, phone: tenant.profile.phone, ownerName: session.owner.name }}
    >
      <PosApp
        welcome={searchParams.welcome === "1"}
        tenant={{
          name: tenant.name,
          slug: tenant.slug,
          planName: plan?.name ?? sub?.planCode ?? "-",
          ownerEmail: session.owner.email,
          periodEnd: (sub?.currentPeriodEnd ?? new Date()).toISOString(),
        }}
      />
    </POSProvider>
  );
}
