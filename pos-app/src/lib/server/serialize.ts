import type { Branch as DbBranch, CashDrawer, Category as DbCategory, Employee as DbEmployee, Product as DbProduct, Sale, Shop, StockLog as DbStockLog } from "@sabaipos/pos-db";
import type { Branch, Category, DailyCashDrawer, Employee, PaymentMethod, Product, SaleOrder, StockLog, StoreSettings } from "@/types/pos";
import { roleFromDb } from "@/lib/shared/permissions";

export const toEmployee = (e: DbEmployee): Employee => ({
  id: e.id,
  code: e.code,
  name: e.name,
  role: roleFromDb(e.role),
  hasPin: !!e.pinHash,
  phone: e.phone,
  avatarColor: e.avatarColor,
  isActive: e.isActive,
  isAccountOwner: e.isAccountOwner,
  branchIds: e.branchIds,
  createdAt: e.createdAt.toISOString(),
});

export const toBranch = (b: DbBranch): Branch => ({
  id: b.id,
  no: b.no,
  code: b.code,
  name: b.name,
  address: b.address,
  phone: b.phone,
  isActive: b.isActive,
});

export const branchLabel = (b: { no: number; name: string }) => `สาขาที่ ${b.no} · ${b.name}`;

export const toCategory = (c: DbCategory): Category => ({ id: c.id, name: c.name, color: c.color });

export const toProduct = (p: DbProduct, stock: number, showCost: boolean): Product => ({
  id: p.id,
  sku: p.sku,
  barcode: p.barcode,
  name: p.name,
  categoryId: p.categoryId ?? "",
  price: p.price,
  cost: showCost ? p.cost : 0,
  stock,
  minStock: p.minStock,
  unit: p.unit,
  imageUrl: p.imageUrl,
  emoji: p.emoji ?? undefined,
  isActive: p.isActive,
});

export const toSale = (s: Sale, showCost: boolean): SaleOrder => ({
  id: s.id,
  receiptNo: s.receiptNo,
  branchId: s.branchId,
  items: s.items.map((i) => ({ ...i, cost: showCost ? i.cost : 0 })),
  subtotal: s.subtotal,
  discount: s.discount,
  vatRate: s.vatRate,
  vatIncluded: s.vatIncluded,
  vatAmount: s.vatAmount,
  total: s.total,
  totalCost: showCost ? s.totalCost : 0,
  profit: showCost ? s.profit : 0,
  paymentMethod: s.paymentMethod as PaymentMethod,
  cashReceived: s.cashReceived ?? undefined,
  changeAmount: s.changeAmount ?? undefined,
  customerPhone: s.customerPhone ?? undefined,
  cashierId: s.cashierId ?? undefined,
  cashierName: s.cashierName,
  voidedBy: s.voidedBy ?? undefined,
  status: s.status === "voided" ? "voided" : "completed",
  createdAt: s.createdAt.toISOString(),
});

export const toStockLog = (l: DbStockLog): StockLog => ({
  id: l.id,
  productId: l.productId,
  productName: l.productName,
  barcode: l.barcode,
  type: l.type as StockLog["type"],
  quantityChange: l.quantityChange,
  previousStock: l.previousStock,
  newStock: l.newStock,
  note: l.note,
  performedBy: l.performedBy ?? undefined,
  createdAt: l.createdAt.toISOString(),
});

export const toDrawer = (d: CashDrawer): DailyCashDrawer => ({
  dateKey: d.dateKey,
  openingCash: d.openingCash,
  movements: [...d.movements]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((m) => ({ ...m, type: m.type === "out" ? "out" : "in", performedBy: m.performedBy ?? undefined, createdAt: m.createdAt.toISOString() })),
  actualClosingCash: d.actualClosingCash ?? undefined,
  status: d.status === "closed" ? "closed" : "open",
  openedAt: d.openedAt.toISOString(),
  closedAt: d.closedAt?.toISOString(),
  closedBy: d.closedBy ?? undefined,
  note: d.note ?? undefined,
  saved: true,
});

export function addressOf(shop: Shop) {
  const s = shop.store;
  return [s.addressLine, s.subdistrict, s.district, s.province, s.postcode].filter(Boolean).join(" ");
}

export const toSettings = (shop: Shop, branch: DbBranch, cashierName: string): StoreSettings => ({
  storeName: shop.name,
  branchName: branch.name,
  branchNo: branch.no,
  branchCode: branch.code,
  branchAddress: branch.address,
  taxId: shop.store.taxId,
  taxpayerName: shop.store.taxpayerName,
  vatRegistered: shop.store.vatRegistered,
  rdBranchCode: shop.store.rdBranchCode,
  // ข้อมูลร้าน (ฟอร์มตั้งค่าแก้ค่านี้) แยกจากของสาขา: ใบเสร็จใช้ของสาขาก่อนถ้ามี
  phone: shop.store.phone,
  address: addressOf(shop),
  branchPhone: branch.phone,
  promptPayId: shop.store.promptPayId,
  vatRate: shop.store.vatRate,
  vatIncluded: shop.store.vatIncluded,
  receiptFooter: shop.store.receiptFooter,
  cashierName,
  defaultOpeningCash: shop.store.defaultOpeningCash,
});
