import { handle } from "@/lib/server/http";
import { requireApi } from "@/lib/server/shop";
import { buildBootstrap } from "@/lib/server/bootstrap";

export const dynamic = "force-dynamic";

/** ข้อมูลทั้งหมดของหน้าจอ POS (สาขาที่เลือกใน session) */
export async function GET() {
  return handle(async () => buildBootstrap(await requireApi()));
}
