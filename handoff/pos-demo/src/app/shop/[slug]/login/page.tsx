import { redirect } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { getShopSession } from "@/lib/server/session";
import ShopLoginForm from "@/components/saas/ShopLoginForm";
import ShopNotFound from "@/components/saas/ShopNotFound";
import ShopSuspended from "@/components/saas/ShopSuspended";

export const dynamic = "force-dynamic";

export default async function ShopLoginPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams: { expired?: string };
}) {
  const tenant = await prisma.tenant.findFirst({
    where: { slug: params.slug, status: { not: "PENDING_PAYMENT" } },
  });
  if (!tenant) return <ShopNotFound slug={params.slug} />;
  if (tenant.status === "SUSPENDED" || tenant.status === "CANCELED")
    return <ShopSuspended name={tenant.name} canceled={tenant.status === "CANCELED"} />;
  if (await getShopSession(params.slug)) redirect("/");
  return (
    <ShopLoginForm shopName={tenant.name} slug={tenant.slug} expired={searchParams.expired === "1"} />
  );
}
