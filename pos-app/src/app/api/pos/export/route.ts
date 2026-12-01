import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { handle } from "@/lib/server/http";
import { requireApi } from "@/lib/server/shop";
import { forbidden } from "@/lib/server/errors";
import { toBranch, toCategory, toEmployee, toProduct, toSale } from "@/lib/server/serialize";

export const dynamic = "force-dynamic";

/** เจ้าของร้านส่งออกข้อมูลทั้งร้านเป็น JSON (สินค้า สต็อกทุกสาขา บิล พนักงาน ลิ้นชัก) */
export async function GET() {
  try {
    const ctx = await requireApi();
    if (!ctx.perms.canManageSettings) throw forbidden("เฉพาะเจ้าของร้านส่งออกข้อมูลได้");
    const shopId = ctx.shop.id;
    const [branches, categories, products, levels, employees, sales, drawers, logs] = await Promise.all([
      db.branch.findMany({ where: { shopId }, orderBy: { no: "asc" } }),
      db.category.findMany({ where: { shopId, deletedAt: null } }),
      db.product.findMany({ where: { shopId, deletedAt: null } }),
      db.stockLevel.findMany({ where: { shopId } }),
      db.employee.findMany({ where: { shopId, deletedAt: null } }),
      db.sale.findMany({ where: { shopId }, orderBy: { createdAt: "asc" } }),
      db.cashDrawer.findMany({ where: { shopId }, orderBy: { dateKey: "asc" } }),
      db.stockLog.findMany({ where: { shopId }, orderBy: { createdAt: "asc" } }),
    ]);
    const data = {
      exportedAt: new Date().toISOString(),
      shop: { slug: ctx.shop.slug, name: ctx.shop.name, store: ctx.shop.store, plan: ctx.shop.plan },
      branches: branches.map(toBranch),
      categories: categories.map(toCategory),
      products: products.map((p) => ({ ...toProduct(p, 0, true), stockByBranch: Object.fromEntries(levels.filter((l) => l.productId === p.id).map((l) => [l.branchId, l.qty])) })),
      employees: employees.map(toEmployee),
      sales: sales.map((s) => toSale(s, true)),
      cashDrawers: drawers,
      stockLogs: logs,
    };
    const name = `sabaipos-${ctx.shop.slug}-${new Date().toISOString().slice(0, 10)}.json`;
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
    });
  } catch (e) {
    return handle(async () => {
      throw e;
    });
  }
}
