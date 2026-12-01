import { db } from "./db";
import type { ApiCtx } from "./shop";
import { allowedBranches } from "./shop";
import { usageOf } from "./limits";
import { manageUrlOf } from "./entitlement";
import { toBranch, toCategory, toDrawer, toEmployee, toProduct, toSale, toSettings, toStockLog } from "./serialize";
import type { BootstrapData } from "@/types/pos";

const SALES_DAYS = 90;
const SALES_CAP = 5000;

/** ข้อมูลทั้งหมดที่หน้าจอ POS ใช้ ของสาขาที่เลือก (ซ่อนต้นทุน/กำไรถ้าไม่มีสิทธิ์) */
export async function buildBootstrap(ctx: ApiCtx): Promise<BootstrapData> {
  const { shop, branch, employee, perms } = ctx;
  const showCost = perms.canViewCostAndProfit;
  const salesFrom = new Date(Date.now() - SALES_DAYS * 864e5);
  const drawersFrom = new Date(Date.now() - 62 * 864e5).toISOString().slice(0, 10);

  const [allBranches, allowed, categories, products, levels, employees, sales, logs, drawers, usage] = await Promise.all([
    db.branch.findMany({ where: { shopId: shop.id }, orderBy: { no: "asc" } }),
    allowedBranches(shop.id, employee),
    db.category.findMany({ where: { shopId: shop.id, deletedAt: null }, orderBy: { createdAt: "asc" } }),
    db.product.findMany({ where: { shopId: shop.id, deletedAt: null }, orderBy: { createdAt: "desc" } }),
    db.stockLevel.findMany({ where: { shopId: shop.id, branchId: branch.id } }),
    db.employee.findMany({ where: { shopId: shop.id, deletedAt: null }, orderBy: { createdAt: "asc" } }),
    db.sale.findMany({
      where: { shopId: shop.id, branchId: branch.id, createdAt: { gte: salesFrom } },
      orderBy: { createdAt: "desc" },
      take: SALES_CAP,
    }),
    db.stockLog.findMany({ where: { shopId: shop.id, branchId: branch.id }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.cashDrawer.findMany({ where: { shopId: shop.id, branchId: branch.id, dateKey: { gte: drawersFrom } } }),
    usageOf(shop.id),
  ]);
  const stock = new Map(levels.map((l) => [l.productId, l.qty]));
  const ent = ctx.ent;

  return {
    shop: {
      id: shop.id,
      slug: shop.slug,
      name: shop.name,
      planCode: shop.plan.code,
      planName: shop.plan.name,
      limits: { branches: shop.plan.branchLimit ?? null, employees: shop.plan.employeeLimit ?? null, products: shop.plan.productLimit ?? null },
      usage,
      status: ctx.pastDue ? "past_due" : "active",
      currentPeriodEnd: shop.currentPeriodEnd?.toISOString() ?? null,
      manageUrl: manageUrlOf(ent),
      entitlementStale: ctx.entStale,
    },
    branch: toBranch(branch),
    branches: (employee.role === "OWNER" ? allBranches : allowed).map(toBranch),
    me: toEmployee(employee),
    loginEmployeeId: ctx.session.loginEmployeeId,
    permissions: perms,
    settings: toSettings(shop, branch, employee.name),
    categories: categories.map(toCategory),
    products: products.map((p) => toProduct(p, stock.get(p.id) ?? 0, showCost)),
    employees: employees.map(toEmployee),
    sales: sales.map((s) => toSale(s, showCost)),
    salesFrom: salesFrom.toISOString(),
    stockLogs: logs.map(toStockLog),
    cashDrawers: Object.fromEntries(drawers.map((d) => [d.dateKey, toDrawer(d)])),
    serverTime: new Date().toISOString(),
  };
}
