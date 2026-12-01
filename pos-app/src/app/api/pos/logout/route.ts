import { COOKIE, destroySession } from "@/lib/server/session";
import { assertSameOrigin } from "@/lib/server/shop";
import { handle } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function POST() {
  const res = await handle(async () => {
    await assertSameOrigin();
    await destroySession();
    return { ok: true };
  });
  res.cookies.set(COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
