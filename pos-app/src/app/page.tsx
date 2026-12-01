import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentSlug, findShopBySlug, requireApi } from "@/lib/server/shop";
import { buildBootstrap } from "@/lib/server/bootstrap";
import { ApiError } from "@/lib/server/errors";
import { manageUrlOf, type Entitlement } from "@/lib/server/entitlement";
import { planRentalPublicUrl } from "@/lib/server/env";
import { POSProvider } from "@/context/POSContext";
import PosApp from "@/components/PosApp";
import ShopMessage from "@/components/shell/ShopMessage";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const shop = await findShopBySlug(await currentSlug());
  return { title: shop ? `${shop.name} | SabaiPOS` : "ไม่พบร้าน | SabaiPOS" };
}

/** หน้าร้าน: ตรวจร้าน/สิทธิ์/session ที่ server แล้วส่งข้อมูลชุดแรกให้หน้าจอ POS */
export default async function ShopHome() {
  const shop = await findShopBySlug(await currentSlug());
  if (!shop) return <ShopMessage kind="not_found" manageUrl={`${planRentalPublicUrl()}/account`} />;
  try {
    const ctx = await requireApi();
    const initial = await buildBootstrap(ctx);
    return (
      <POSProvider initial={initial}>
        <PosApp />
      </POSProvider>
    );
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.status === 401) redirect("/login");
    if (e.code === "suspended") {
      const reason = String(e.extra?.reason ?? "suspended") as "suspended" | "canceled" | "not_ready";
      return <ShopMessage kind={reason} name={shop.name} manageUrl={manageUrlOf(shop.entitlement as Entitlement | null)} />;
    }
    // ออกจากระบบก่อน (ลบ session) ไม่งั้น /login เห็น session แล้วส่งกลับมาที่ / วนไม่จบ
    if (e.code === "no_branch" || e.code === "forbidden") redirect("/auth/signout?reason=branch");
    throw e;
  }
}
