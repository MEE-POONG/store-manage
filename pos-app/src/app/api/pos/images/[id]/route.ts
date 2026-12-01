import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { currentSlug, findShopBySlug } from "@/lib/server/shop";

export const dynamic = "force-dynamic";

/** รูปสินค้าที่อัปโหลด (เฉพาะของร้านตาม host นี้) */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!/^[a-f0-9]{24}$/.test(id)) return new NextResponse("not found", { status: 404 });
  const shop = await findShopBySlug(await currentSlug());
  const img = shop ? await db.productImage.findFirst({ where: { id, shopId: shop.id } }) : null;
  if (!img) return new NextResponse("not found", { status: 404 });
  return new NextResponse(Buffer.from(img.data), {
    headers: {
      "content-type": img.mime,
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
