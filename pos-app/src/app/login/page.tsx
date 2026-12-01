import { redirect } from "next/navigation";
import { currentSlug, findShopBySlug } from "@/lib/server/shop";
import { readSession } from "@/lib/server/session";
import { accessOf, getEntitlement, manageUrlOf } from "@/lib/server/entitlement";
import { planRentalPublicUrl } from "@/lib/server/env";
import ShopMessage from "@/components/shell/ShopMessage";
import LoginForm from "@/components/shell/LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "เข้าสู่ระบบ | SabaiPOS" };

const ERRORS: Record<string, string> = {
  handoff: "ลิงก์เข้าร้านหมดอายุหรือถูกใช้ไปแล้ว กรุณากด “เข้าร้าน” จากหน้าร้านของฉันอีกครั้ง",
  owner: "ไม่พบบัญชีเจ้าของร้าน กรุณาติดต่อทีมงาน",
  branch: "บัญชีนี้ยังไม่ได้ผูกกับสาขาที่เปิดอยู่ ติดต่อเจ้าของร้าน",
};

export default async function LoginPage(props: { searchParams: Promise<{ error?: string }> }) {
  const sp = await props.searchParams;
  const shop = await findShopBySlug(await currentSlug());
  const account = `${planRentalPublicUrl()}/account`;
  if (!shop) return <ShopMessage kind="not_found" manageUrl={account} />;
  const { ent } = await getEntitlement(shop);
  const access = accessOf(shop, ent);
  if (!access.ok) return <ShopMessage kind={access.reason} name={shop.name} manageUrl={manageUrlOf(ent)} />;
  // มี error = เพิ่งถูกพามาจากหน้าร้าน ห้ามส่งกลับไปที่ / อีก (กันวนรีไดเรกต์)
  if (!sp.error && (await readSession(shop))) redirect("/");
  return <LoginForm shopName={shop.name} ownerUrl={account} error={sp.error ? ERRORS[sp.error] ?? null : null} />;
}
