"use client";

import React, { useMemo, useState } from "react";
import { getTodayDateKey, ROLE_LABELS, usePOS } from "@/context/POSContext";
import PosTerminalView from "@/components/PosTerminalView";
import InventoryView from "@/components/InventoryView";
import SalesHistoryView from "@/components/SalesHistoryView";
import DashboardView from "@/components/DashboardView";
import EmployeesView from "@/components/EmployeesView";
import SettingsView from "@/components/SettingsView";
import CashDrawerModal from "@/components/CashDrawerModal";
import SwitchEmployeeModal from "@/components/SwitchEmployeeModal";
import Toasts from "@/components/shell/Toasts";
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  ChevronDown,
  CloudOff,
  Lock,
  LogOut,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
  Users,
  Wallet,
} from "lucide-react";

type ActiveTab = "pos" | "inventory" | "sales" | "dashboard" | "employees" | "settings";

function toDateKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

export default function PosApp() {
  const {
    shop,
    branch,
    branches,
    settings,
    products,
    cart,
    sales,
    currentEmployee,
    permissions,
    getCashDrawerForDate,
    openCashDrawerModal,
    openSwitchEmployeeModal,
    selectBranch,
    logout,
  } = usePOS();
  const [activeTab, setActiveTab] = useState<ActiveTab>("pos");
  const [branchMenu, setBranchMenu] = useState(false);

  const lowStockCount = products.filter((p) => p.isActive && p.stock <= p.minStock).length;
  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);
  const todayKey = getTodayDateKey();
  const todayDrawer = getCashDrawerForDate(todayKey);
  const activeBranches = branches.filter((b) => b.isActive);

  const todayExpectedCash = useMemo(() => {
    const cashSales = sales
      .filter((s) => s.status === "completed" && s.paymentMethod === "cash" && toDateKey(s.createdAt) === todayKey)
      .reduce((acc, s) => acc + s.total, 0);
    const cashIn = todayDrawer.movements.filter((m) => m.type === "in").reduce((a, m) => a + m.amount, 0);
    const cashOut = todayDrawer.movements.filter((m) => m.type === "out").reduce((a, m) => a + m.amount, 0);
    return Number((todayDrawer.openingCash + cashSales + cashIn - cashOut).toFixed(2));
  }, [sales, todayDrawer, todayKey]);

  const navItems: { id: ActiveTab; label: string; shortLabel: string; icon: React.ElementType; badge?: number; badgeStyle?: string; hidden?: boolean }[] = [
    { id: "pos", label: "ขายหน้าร้าน (POS)", shortLabel: "ขายสินค้า", icon: ShoppingCart, badge: cartCount || undefined, badgeStyle: "bg-emerald-500 text-white" },
    { id: "inventory", label: "สินค้า & สต็อก", shortLabel: "สต็อก", icon: Boxes, badge: lowStockCount || undefined, badgeStyle: "bg-amber-500 text-slate-950" },
    { id: "sales", label: "ประวัติบิลขาย", shortLabel: "บิลขาย", icon: Receipt },
    { id: "dashboard", label: "แดชบอร์ดสรุปยอด", shortLabel: "สรุปยอด", icon: BarChart3 },
    { id: "employees", label: "พนักงาน & สิทธิ์", shortLabel: "พนักงาน", icon: Users },
    { id: "settings", label: "ตั้งค่าร้าน", shortLabel: "ตั้งค่า", icon: Settings },
  ];
  const roleBadge = ROLE_LABELS[currentEmployee.role];
  const daysLeft = shop.currentPeriodEnd ? Math.ceil((new Date(shop.currentPeriodEnd).getTime() - Date.now()) / 864e5) : null;

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-3 shadow-sm print:hidden sm:h-16 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm shadow-emerald-600/30 sm:h-10 sm:w-10">
            <Store className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-extrabold tracking-tight text-slate-900 sm:text-base">{settings.storeName}</span>
              <a
                href={shop.manageUrl}
                className="hidden whitespace-nowrap rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 xl:inline-block"
                title="จัดการแพ็กเกจบนเว็บ SabaiPOS"
              >
                {shop.planName}
              </a>
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => activeBranches.length > 1 && setBranchMenu((v) => !v)}
                className={`flex max-w-[180px] items-center gap-0.5 truncate text-[10px] text-slate-500 sm:max-w-none sm:text-[11px] ${activeBranches.length > 1 ? "hover:text-emerald-700" : "cursor-default"}`}
                title={activeBranches.length > 1 ? "เปลี่ยนสาขา" : undefined}
              >
                <span className="truncate">
                  สาขาที่ {branch.no} · {branch.name}
                </span>
                {activeBranches.length > 1 && <ChevronDown className="h-3 w-3 shrink-0" />}
              </button>
              {branchMenu && (
                <div className="absolute left-0 top-5 z-50 w-60 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                  {activeBranches.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={async () => {
                        setBranchMenu(false);
                        if (b.id !== branch.id) await selectBranch(b.id);
                      }}
                      className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold ${b.id === branch.id ? "bg-emerald-50 text-emerald-800" : "text-slate-700 hover:bg-slate-50"}`}
                    >
                      สาขาที่ {b.no} · {b.name} <span className="text-slate-400">({b.code})</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <nav className="hidden items-center gap-1 overflow-x-auto py-1 lg:flex">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition ${
                  isActive ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className={`h-4 w-4 ${isActive ? "text-emerald-400" : "text-slate-400"}`} />
                <span className="whitespace-nowrap">{item.label}</span>
                {item.badge !== undefined && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${item.badgeStyle}`}>{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => openCashDrawerModal(todayKey)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition sm:px-3 ${
              todayDrawer.status === "open"
                ? "border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100"
                : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
            }`}
            title="จัดการเงินทอนตั้งต้น & นับเงินสดในลิ้นชัก (เปิด-ปิดกะ)"
          >
            {todayDrawer.status === "open" ? (
              <Wallet className="h-3.5 w-3.5 text-emerald-600 sm:h-4 sm:w-4" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-amber-600 sm:h-4 sm:w-4" />
            )}
            <span className="hidden md:inline">ลิ้นชัก:</span>
            <span className="font-extrabold">
              ฿{todayExpectedCash.toLocaleString("th-TH", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
            </span>
          </button>

          <button
            type="button"
            onClick={openSwitchEmployeeModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs transition hover:border-emerald-400 hover:bg-emerald-50/40 sm:px-3"
            title="สลับผู้ใช้งาน / กดรหัส PIN"
          >
            <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold text-white ${currentEmployee.avatarColor}`}>
              {currentEmployee.name.slice(0, 2)}
            </div>
            <div className="flex items-center gap-1 text-left">
              <span className="max-w-[72px] truncate text-[11px] font-bold text-slate-900 sm:max-w-[130px] sm:text-xs">
                {currentEmployee.name.split(" ")[0]}
              </span>
              <span className={`hidden rounded border px-1.5 py-0.5 text-[9px] font-bold sm:inline-block ${roleBadge.badgeStyle}`}>{roleBadge.short}</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              if (cart.length && !window.confirm("มีสินค้าในตะกร้า ต้องการออกจากระบบใช่ไหม")) return;
              void logout();
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
            title="ออกจากระบบเครื่องนี้"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {shop.status === "past_due" && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 print:hidden sm:text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>ค่าบริการค้างชำระ ร้านยังใช้งานได้ชั่วคราว กรุณาต่ออายุเพื่อไม่ให้ร้านถูกระงับ</span>
          {permissions.canManageSettings && (
            <a href={shop.manageUrl} className="whitespace-nowrap rounded-lg bg-amber-500 px-2.5 py-1 font-bold text-white hover:bg-amber-600">
              ชำระเงิน
            </a>
          )}
        </div>
      )}
      {shop.status === "active" && daysLeft != null && daysLeft <= 3 && daysLeft >= 0 && permissions.canManageSettings && (
        <div className="flex items-center justify-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 print:hidden">
          แพ็กเกจจะครบรอบใน {daysLeft} วัน
          <a href={shop.manageUrl} className="font-bold underline">
            ดูรายละเอียด
          </a>
        </div>
      )}
      {shop.entitlementStale && (
        <div className="flex items-center justify-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500 print:hidden">
          <CloudOff className="h-3.5 w-3.5" /> ติดต่อระบบสมาชิกไม่ได้ชั่วคราว ใช้สิทธิ์แพ็กเกจล่าสุดที่บันทึกไว้ (ขายต่อได้ตามปกติ)
        </div>
      )}

      <main className="pb-20 lg:pb-0">
        {activeTab === "pos" && <PosTerminalView onGoto={(t) => setActiveTab(t)} />}
        {activeTab === "inventory" && <InventoryView />}
        {activeTab === "sales" && <SalesHistoryView />}
        {activeTab === "dashboard" && <DashboardView />}
        {activeTab === "employees" && <EmployeesView />}
        {activeTab === "settings" && <SettingsView />}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 flex h-16 items-center justify-around border-t border-slate-200 bg-white/95 px-1 backdrop-blur-md print:hidden lg:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-bold transition ${isActive ? "text-emerald-600" : "text-slate-500"}`}
            >
              <div className={`relative flex h-7 w-11 items-center justify-center rounded-xl transition ${isActive ? "bg-emerald-50 text-emerald-600" : ""}`}>
                <Icon className="h-4 w-4" />
                {item.badge !== undefined && (
                  <span className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-extrabold shadow ${item.badgeStyle}`}>
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      <CashDrawerModal />
      <SwitchEmployeeModal />
      <Toasts />
    </div>
  );
}
