import { NextRequest, NextResponse } from "next/server";
import { isSlugTaken } from "@/lib/server/tenants";
import { validateSlugFormat } from "@/lib/saas/slug";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("slug") || "";
  // ตรวจตามที่ผู้ใช้พิมพ์จริง (ไม่แก้ให้เงียบ ๆ เช่น "-shop" ต้องบอกว่ารูปแบบผิด ไม่ใช่กลายเป็น "shop")
  const slug = raw.trim().toLowerCase();
  const formatError = validateSlugFormat(slug);
  if (formatError) return NextResponse.json({ slug, available: false, reason: formatError });
  const taken = await isSlugTaken(slug);
  return NextResponse.json({
    slug,
    available: !taken,
    reason: taken ? "ชื่อนี้มีร้านใช้แล้ว ลองชื่ออื่น" : null,
  });
}
