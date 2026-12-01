"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type {
  BootstrapData,
  Branch,
  CartItem,
  Category,
  DailyCashDrawer,
  Employee,
  EmployeeInput,
  HeldOrder,
  PaymentMethod,
  Product,
  RolePermissions,
  SaleOrder,
  ShopInfo,
  StockLog,
  StoreSettings,
} from "@/types/pos";
import { bangkokDateKey } from "@/lib/shared/money";
export { ROLE_LABELS } from "@/lib/shared/permissions";

/**
 * สถานะของหน้าจอ POS: ข้อมูลจริงอยู่ที่ server (/api/pos/*) หน้าจอเก็บแค่ตะกร้าและบิลที่พักไว้ในเครื่อง
 * ทุกคำสั่งที่เปลี่ยนข้อมูลส่งไป server แล้วอัปเดตหน้าจอตามผลที่ server ตอบ (server ตรวจสิทธิ์และลิมิตแพ็กเกจเอง)
 */

export function getTodayDateKey(): string {
  return bangkokDateKey();
}

export interface Result {
  ok: boolean;
  message?: string;
  code?: string;
  manageUrl?: string;
}

export type ProductInput = Omit<Product, "id" | "stock"> & { id?: string; stock?: number };
export interface BranchInput {
  id?: string;
  name: string;
  address: string;
  phone: string;
  isActive: boolean;
}

interface CheckoutPayload {
  paymentMethod: PaymentMethod;
  discount: number;
  cashReceived?: number;
  customerPhone?: string;
}

interface Toast {
  id: number;
  message: string;
  tone: "error" | "success" | "info";
  manageUrl?: string;
}

interface POSContextType {
  isHydrated: boolean;
  shop: ShopInfo;
  branch: Branch;
  branches: Branch[];
  products: Product[];
  categories: Category[];
  sales: SaleOrder[];
  salesFrom: string;
  stockLogs: StockLog[];
  heldOrders: HeldOrder[];
  settings: StoreSettings;
  cashDrawers: Record<string, DailyCashDrawer>;
  employees: Employee[];
  currentEmployee: Employee;
  loginEmployeeId: string;
  permissions: RolePermissions;
  cart: CartItem[];
  discount: number;
  setDiscount: (amount: number) => void;
  toasts: Toast[];
  notify: (message: string, tone?: Toast["tone"], manageUrl?: string) => void;
  dismissToast: (id: number) => void;
  refresh: () => Promise<void>;
  /** เพิ่มได้อีกไหมตามแพ็กเกจ */
  canAdd: (kind: "branches" | "employees" | "products") => boolean;

  isSwitchEmployeeModalOpen: boolean;
  openSwitchEmployeeModal: () => void;
  closeSwitchEmployeeModal: () => void;
  switchEmployee: (employeeId: string, pin?: string, bypassPin?: boolean) => Promise<Result>;
  verifyManagerOrOwnerPin: (pin: string) => Promise<Result & { approver?: { id: string; name: string } }>;
  saveEmployee: (input: EmployeeInput) => Promise<Result>;
  changeMyPin: (pin: string) => Promise<Result>;
  deleteEmployee: (employeeId: string) => Promise<Result>;

  selectBranch: (branchId: string) => Promise<Result>;
  saveBranch: (input: BranchInput) => Promise<Result>;
  logout: () => Promise<void>;

  getCashDrawerForDate: (dateKey: string) => DailyCashDrawer;
  setOpeningCash: (dateKey: string, amount: number, note?: string) => Promise<Result>;
  addDrawerMovement: (dateKey: string, type: "in" | "out", amount: number, note: string) => Promise<Result>;
  deleteDrawerMovement: (dateKey: string, movementId: string) => Promise<Result>;
  closeCashDrawerShift: (dateKey: string, actualClosingCash: number, note?: string) => Promise<Result>;
  reopenCashDrawerShift: (dateKey: string) => Promise<Result>;
  isCashDrawerModalOpen: boolean;
  cashDrawerModalDateKey: string;
  openCashDrawerModal: (dateKey?: string) => void;
  closeCashDrawerModal: () => void;

  addToCart: (product: Product, qty?: number) => { ok: boolean; message?: string };
  addByBarcode: (barcode: string) => { ok: boolean; product?: Product; message?: string };
  updateCartQty: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;

  holdCurrentOrder: (note?: string) => void;
  resumeHeldOrder: (heldId: string) => void;
  removeHeldOrder: (heldId: string) => void;

  completeSale: (payload: CheckoutPayload) => Promise<{ sale: SaleOrder | null; message?: string }>;
  voidSale: (saleId: string, approverPin?: string) => Promise<Result>;

  saveProduct: (productData: ProductInput) => Promise<Result>;
  deleteProduct: (productId: string) => Promise<Result>;
  adjustStock: (productId: string, type: "in" | "out" | "adjust", quantity: number, note: string) => Promise<Result>;
  addCategory: (name: string, color: string) => Promise<Result>;
  deleteCategory: (categoryId: string) => Promise<Result>;

  updateSettings: (newSettings: StoreSettings) => Promise<Result>;
}

const POSContext = createContext<POSContextType | undefined>(undefined);

class RpcError extends Error {
  constructor(message: string, public code?: string, public manageUrl?: string) {
    super(message);
  }
}

function newRef() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function POSProvider({ children, initial }: { children: React.ReactNode; initial: BootstrapData }) {
  const [data, setData] = useState<BootstrapData>(initial);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discount, setDiscount] = useState<number>(0);
  const [heldOrders, setHeldOrders] = useState<HeldOrder[]>([]);
  const [heldLoaded, setHeldLoaded] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [isCashDrawerModalOpen, setIsCashDrawerModalOpen] = useState(false);
  const [cashDrawerModalDateKey, setCashDrawerModalDateKey] = useState<string>(() => getTodayDateKey());
  const [isSwitchEmployeeModalOpen, setIsSwitchEmployeeModalOpen] = useState(false);
  const saleRef = useRef<string | null>(null);

  const heldKey = `sabaipos_held_${data.shop.id}_${data.branch.id}`;

  // บิลที่พักไว้เก็บในเครื่องนี้ แยกตามร้าน+สาขา
  useEffect(() => {
    try {
      const raw = localStorage.getItem(heldKey);
      setHeldOrders(raw ? JSON.parse(raw) : []);
    } catch {
      setHeldOrders([]);
    }
    setHeldLoaded(true);
  }, [heldKey]);
  useEffect(() => {
    if (heldLoaded) localStorage.setItem(heldKey, JSON.stringify(heldOrders));
  }, [heldOrders, heldKey, heldLoaded]);

  const notify = useCallback((message: string, tone: Toast["tone"] = "error", manageUrl?: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, message, tone, manageUrl }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 7000 : 3500);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const applyData = useCallback((d: BootstrapData) => {
    setData(d);
    // อัปเดตสินค้าในตะกร้าให้เป็นข้อมูลล่าสุด (ราคา/สต็อก) และเอาสินค้าที่ถูกลบออก
    setCart((c) =>
      c.flatMap((i) => {
        const p = d.products.find((x) => x.id === i.product.id);
        return p ? [{ ...i, product: p }] : [];
      })
    );
  }, []);

  const handleAuthFailure = (status: number, body: { code?: string }) => {
    if (status === 401) window.location.href = "/login";
    else if (status === 403 && body.code === "no_branch") window.location.href = "/auth/signout?reason=branch";
    else if (status === 403 && body.code === "suspended") window.location.reload();
  };

  const rpc = useCallback(async <T,>(op: string, args: Record<string, unknown> = {}): Promise<T> => {
    let res: Response;
    try {
      res = await fetch("/api/pos/rpc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op, args }),
        cache: "no-store",
      });
    } catch {
      throw new RpcError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      handleAuthFailure(res.status, body);
      throw new RpcError(body.error || `เกิดข้อผิดพลาด (${res.status})`, body.code, body.manageUrl);
    }
    if (body.data) applyData(body.data as BootstrapData);
    return body as T;
  }, [applyData]);

  /** เรียกคำสั่งแล้วแปลงผลเป็น Result (แสดงข้อความแจ้งเตือนเมื่อพลาด) */
  const run = useCallback(
    async <T,>(op: string, args: Record<string, unknown>, onOk?: (r: T) => void, okMessage?: string): Promise<Result> => {
      try {
        const r = await rpc<T & { message?: string }>(op, args);
        onOk?.(r);
        const msg = okMessage ?? r.message;
        if (msg) notify(msg, "success");
        return { ok: true, message: msg };
      } catch (e) {
        const err = e instanceof RpcError ? e : new RpcError("เกิดข้อผิดพลาด");
        notify(err.message, "error", err.code === "limit" ? err.manageUrl : undefined);
        return { ok: false, message: err.message, code: err.code, manageUrl: err.manageUrl };
      }
    },
    [rpc, notify]
  );

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/pos/bootstrap", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return handleAuthFailure(res.status, body);
      applyData(body as BootstrapData);
    } catch {
      /* ออฟไลน์ชั่วคราว: ใช้ข้อมูลเดิมไปก่อน */
    }
  }, [applyData]);

  // ซิงก์กับเครื่องอื่นในร้าน: โหลดใหม่ทุก 90 วินาที และเมื่อกลับมาที่แท็บนี้
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), 90_000);
    const onVis = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [refresh]);

  const { products, permissions } = data;
  const currentEmployee = data.me;

  const canAdd = useCallback(
    (kind: "branches" | "employees" | "products") => {
      const limit = data.shop.limits[kind];
      return limit == null || data.shop.usage[kind] < limit;
    },
    [data.shop]
  );

  // ---------- พนักงาน ----------
  const switchEmployee = (employeeId: string, pin = "", bypassPin = false) =>
    run("user.switch", { employeeId, pin, bypassPin }, () => {
      setCart([]);
      setDiscount(0);
    });

  const verifyManagerOrOwnerPin = async (pin: string) => {
    try {
      const r = await rpc<{ approver: { id: string; name: string } }>("approver.verify", { pin });
      return { ok: true, approver: r.approver };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : "PIN ไม่ถูกต้อง" };
    }
  };

  const saveEmployee = (input: EmployeeInput) =>
    run("employee.save", { ...input }, undefined, input.id ? "บันทึกข้อมูลพนักงานแล้ว" : "เพิ่มพนักงานแล้ว");
  const changeMyPin = (pin: string) => run("employee.save", { id: data.me.id, pin }, undefined, "เปลี่ยน PIN แล้ว");
  const deleteEmployee = (employeeId: string) => run("employee.delete", { id: employeeId }, undefined, "ลบพนักงานแล้ว");

  // ---------- สาขา ----------
  const selectBranch = (branchId: string) =>
    run("branch.select", { branchId }, () => {
      setCart([]);
      setDiscount(0);
    });
  const saveBranch = (input: BranchInput) => run("branch.save", { ...input }, undefined, input.id ? "บันทึกสาขาแล้ว" : "เพิ่มสาขาแล้ว");

  const logout = async () => {
    await fetch("/api/pos/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  };

  // ---------- ลิ้นชักเงินสด ----------
  const getCashDrawerForDate = (dateKey: string): DailyCashDrawer =>
    data.cashDrawers[dateKey] ?? {
      dateKey,
      openingCash: data.settings.defaultOpeningCash ?? 1000,
      movements: [],
      status: "open",
      openedAt: new Date().toISOString(),
      saved: false,
    };

  const putDrawer = (r: { drawer: DailyCashDrawer }) =>
    setData((d) => ({ ...d, cashDrawers: { ...d.cashDrawers, [r.drawer.dateKey]: r.drawer } }));

  const setOpeningCash = (dateKey: string, amount: number, note?: string) =>
    run("drawer.setOpening", { dateKey, amount, note }, putDrawer);
  const addDrawerMovement = (dateKey: string, type: "in" | "out", amount: number, note: string) =>
    run("drawer.addMovement", { dateKey, type, amount, note }, putDrawer);
  const deleteDrawerMovement = (dateKey: string, movementId: string) => run("drawer.deleteMovement", { dateKey, movementId }, putDrawer);
  const closeCashDrawerShift = (dateKey: string, actualClosingCash: number, note?: string) =>
    run("drawer.close", { dateKey, actualClosingCash, note }, putDrawer, "ปิดกะเรียบร้อย");
  const reopenCashDrawerShift = (dateKey: string) => run("drawer.reopen", { dateKey }, putDrawer, "เปิดกะอีกครั้งแล้ว");

  const openCashDrawerModal = (dateKey?: string) => {
    setCashDrawerModalDateKey(dateKey || getTodayDateKey());
    setIsCashDrawerModalOpen(true);
  };

  // ---------- ตะกร้า (ในเครื่อง) ----------
  const addToCart = (product: Product, qty = 1): { ok: boolean; message?: string } => {
    const latest = products.find((p) => p.id === product.id) || product;
    const inCart = cart.find((i) => i.product.id === product.id)?.quantity ?? 0;
    if (!latest.isActive) return { ok: false, message: `สินค้า "${latest.name}" ปิดการขายอยู่` };
    if (latest.stock <= 0) return { ok: false, message: `สินค้า "${latest.name}" หมดสต็อก` };
    if (inCart + qty > latest.stock) return { ok: false, message: `สต็อก "${latest.name}" เหลือเพียง ${latest.stock} ${latest.unit}` };
    setCart((prev) => {
      const found = prev.find((i) => i.product.id === latest.id);
      if (found) return prev.map((i) => (i.product.id === latest.id ? { ...i, product: latest, quantity: i.quantity + qty } : i));
      return [...prev, { product: latest, quantity: qty }];
    });
    return { ok: true };
  };

  const addByBarcode = (code: string): { ok: boolean; product?: Product; message?: string } => {
    const clean = code.trim();
    if (!clean) return { ok: false };
    const matched = products.find((p) => p.isActive && (p.barcode === clean || p.sku.toLowerCase() === clean.toLowerCase()));
    if (!matched) return { ok: false, message: `ไม่พบสินค้ารหัสบาร์โค้ด / SKU: "${clean}"` };
    return { ...addToCart(matched, 1), product: matched };
  };

  const removeFromCart = (productId: string) => setCart((prev) => prev.filter((i) => i.product.id !== productId));

  const updateCartQty = (productId: string, quantity: number) => {
    if (quantity <= 0) return removeFromCart(productId);
    const max = products.find((p) => p.id === productId)?.stock ?? 9999;
    setCart((prev) => prev.map((i) => (i.product.id === productId ? { ...i, quantity: Math.min(quantity, max) } : i)));
  };

  const clearCart = () => {
    setCart([]);
    setDiscount(0);
    saleRef.current = null;
  };

  const holdCurrentOrder = (note?: string) => {
    if (!cart.length) return;
    setHeldOrders((prev) => [
      {
        id: `hold-${Date.now()}`,
        note: note?.trim() || `พักบิล (${cart.reduce((s, i) => s + i.quantity, 0)} รายการ)`,
        items: cart,
        discount,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    clearCart();
  };

  const resumeHeldOrder = (heldId: string) => {
    const t = heldOrders.find((h) => h.id === heldId);
    if (!t) return;
    // ใช้ข้อมูลสินค้าล่าสุด สินค้าที่ถูกลบไปแล้วตัดออก
    setCart(t.items.flatMap((i) => {
      const p = products.find((x) => x.id === i.product.id);
      return p ? [{ product: p, quantity: Math.min(i.quantity, Math.max(1, p.stock)) }] : [];
    }));
    setDiscount(t.discount);
    setHeldOrders((prev) => prev.filter((h) => h.id !== heldId));
  };

  const removeHeldOrder = (heldId: string) => setHeldOrders((prev) => prev.filter((h) => h.id !== heldId));

  // ---------- ขาย ----------
  const mergeStock = (stock: Record<string, number>, logs: StockLog[], sale?: SaleOrder) =>
    setData((d) => {
      const seen = new Set(d.stockLogs.map((l) => l.id));
      return {
        ...d,
        products: d.products.map((p) => (p.id in stock ? { ...p, stock: stock[p.id] } : p)),
        stockLogs: [...logs.filter((l) => !seen.has(l.id)), ...d.stockLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        sales: sale ? [sale, ...d.sales.filter((s) => s.id !== sale.id)] : d.sales,
      };
    });

  const completeSale = async (payload: CheckoutPayload): Promise<{ sale: SaleOrder | null; message?: string }> => {
    if (!cart.length) return { sale: null };
    // ใช้ ref เดิมถ้ากดซ้ำ/ส่งใหม่หลังเน็ตหลุด: server จะไม่สร้างบิลซ้ำ
    saleRef.current ??= newRef();
    try {
      const r = await rpc<{ sale: SaleOrder; stock: Record<string, number>; logs: StockLog[] }>("sale.create", {
        clientRef: saleRef.current,
        items: cart.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
        discount: payload.discount,
        paymentMethod: payload.paymentMethod,
        cashReceived: payload.cashReceived,
        customerPhone: payload.customerPhone,
      });
      mergeStock(r.stock, r.logs, r.sale);
      clearCart();
      return { sale: r.sale };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "บันทึกการขายไม่สำเร็จ";
      // ข้อมูลไม่ผ่าน (สต็อกไม่พอ ฯลฯ) = บิลนี้ไม่ถูกบันทึก ใช้ ref ใหม่ได้; เน็ตหลุด = เก็บ ref เดิมไว้ส่งซ้ำ
      if (e instanceof RpcError && e.code) saleRef.current = null;
      if (e instanceof RpcError && e.code === "conflict") void refresh();
      notify(msg);
      return { sale: null, message: msg };
    }
  };

  const voidSale = (saleId: string, approverPin?: string) =>
    run<{ sale: SaleOrder; stock: Record<string, number>; logs: StockLog[] }>(
      "sale.void",
      { saleId, approverPin },
      (r) => mergeStock(r.stock, r.logs, r.sale),
      "ยกเลิกบิลและคืนสต็อกแล้ว"
    );

  // ---------- สินค้า ----------
  const saveProduct = (p: ProductInput) =>
    run<{ product: Product; log?: StockLog | null }>(
      "product.save",
      { ...p },
      (r) =>
        setData((d) => {
          const exists = d.products.some((x) => x.id === r.product.id);
          return {
            ...d,
            products: exists ? d.products.map((x) => (x.id === r.product.id ? r.product : x)) : [r.product, ...d.products],
            stockLogs: r.log ? [r.log, ...d.stockLogs] : d.stockLogs,
            shop: exists ? d.shop : { ...d.shop, usage: { ...d.shop.usage, products: d.shop.usage.products + 1 } },
          };
        }),
      p.id ? "บันทึกสินค้าแล้ว" : "เพิ่มสินค้าแล้ว"
    );

  const deleteProduct = (productId: string) =>
    run<{ id: string }>(
      "product.delete",
      { id: productId },
      (r) => {
        setData((d) => ({
          ...d,
          products: d.products.filter((x) => x.id !== r.id),
          shop: { ...d.shop, usage: { ...d.shop.usage, products: Math.max(0, d.shop.usage.products - 1) } },
        }));
        setCart((c) => c.filter((i) => i.product.id !== r.id));
      },
      "ลบสินค้าแล้ว"
    );

  const adjustStock = (productId: string, type: "in" | "out" | "adjust", quantity: number, note: string) =>
    run<{ productId: string; stock: number; log: StockLog }>("stock.adjust", { productId, type, quantity, note }, (r) =>
      mergeStock({ [r.productId]: r.stock }, [r.log])
    );

  const addCategory = (name: string, color: string) =>
    run<{ category: Category }>("category.add", { name, color }, (r) => setData((d) => ({ ...d, categories: [...d.categories, r.category] })));

  const deleteCategory = (categoryId: string) =>
    run<{ id: string }>("category.delete", { id: categoryId }, (r) =>
      setData((d) => ({
        ...d,
        categories: d.categories.filter((c) => c.id !== r.id),
        products: d.products.map((p) => (p.categoryId === r.id ? { ...p, categoryId: "" } : p)),
      }))
    );

  const updateSettings = (s: StoreSettings) => run("settings.update", { ...s }, undefined, "บันทึกการตั้งค่าแล้ว");

  const value: POSContextType = {
    isHydrated: heldLoaded,
    shop: data.shop,
    branch: data.branch,
    branches: data.branches,
    products,
    categories: data.categories,
    sales: data.sales,
    salesFrom: data.salesFrom,
    stockLogs: data.stockLogs,
    heldOrders,
    settings: data.settings,
    cashDrawers: data.cashDrawers,
    employees: data.employees,
    currentEmployee,
    loginEmployeeId: data.loginEmployeeId,
    permissions,
    cart,
    discount,
    setDiscount,
    toasts,
    notify,
    dismissToast,
    refresh,
    canAdd,
    isSwitchEmployeeModalOpen,
    openSwitchEmployeeModal: () => setIsSwitchEmployeeModalOpen(true),
    closeSwitchEmployeeModal: () => setIsSwitchEmployeeModalOpen(false),
    switchEmployee,
    verifyManagerOrOwnerPin,
    saveEmployee,
    changeMyPin,
    deleteEmployee,
    selectBranch,
    saveBranch,
    logout,
    getCashDrawerForDate,
    setOpeningCash,
    addDrawerMovement,
    deleteDrawerMovement,
    closeCashDrawerShift,
    reopenCashDrawerShift,
    isCashDrawerModalOpen,
    cashDrawerModalDateKey,
    openCashDrawerModal,
    closeCashDrawerModal: () => setIsCashDrawerModalOpen(false),
    addToCart,
    addByBarcode,
    updateCartQty,
    removeFromCart,
    clearCart,
    holdCurrentOrder,
    resumeHeldOrder,
    removeHeldOrder,
    completeSale,
    voidSale,
    saveProduct,
    deleteProduct,
    adjustStock,
    addCategory,
    deleteCategory,
    updateSettings,
  };

  return <POSContext.Provider value={value}>{children}</POSContext.Provider>;
}

export function usePOS() {
  const ctx = useContext(POSContext);
  if (!ctx) throw new Error("usePOS must be used within a POSProvider");
  return ctx;
}
