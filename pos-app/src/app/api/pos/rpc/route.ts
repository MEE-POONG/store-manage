import { NextRequest } from "next/server";
import { handle } from "@/lib/server/http";
import { assertSameOrigin, requireApi } from "@/lib/server/shop";
import { runOp, buildBootstrap } from "@/lib/server/ops";
import { invalid } from "@/lib/server/errors";

export const dynamic = "force-dynamic";

/** คำสั่งของหน้าร้าน { op, args } ผลที่ต้องโหลดใหม่ทั้งหน้า ({ reload: true }) แนบข้อมูลใหม่กลับไปด้วย */
export async function POST(req: NextRequest) {
  return handle(async () => {
    await assertSameOrigin();
    const body = await req.json().catch(() => null);
    if (!body || typeof body.op !== "string") throw invalid("คำขอไม่ถูกต้อง");
    const ctx = await requireApi();
    const result = (await runOp(ctx, body.op, body.args && typeof body.args === "object" ? body.args : {})) as Record<string, unknown>;
    if (result && result.reload) return { ...result, data: await buildBootstrap(await requireApi()) };
    return result;
  });
}
