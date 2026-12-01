import type { EmployeeRole, RolePermissions } from "@/types/pos";

/** สิทธิ์ตามบทบาท (ใช้ทั้งหน้าจอและตรวจซ้ำที่ server) */
export function permissionsFor(role: EmployeeRole): RolePermissions {
  switch (role) {
    case "owner":
      return {
        canViewCostAndProfit: true,
        canManageProducts: true,
        canDeleteProducts: true,
        canVoidSales: true,
        canManageEmployees: true,
        canManageSettings: true,
        canManageDrawer: true,
      };
    case "manager":
      return {
        canViewCostAndProfit: false,
        canManageProducts: true,
        canDeleteProducts: false,
        canVoidSales: true,
        canManageEmployees: false,
        canManageSettings: false,
        canManageDrawer: true,
      };
    default:
      return {
        canViewCostAndProfit: false,
        canManageProducts: false,
        canDeleteProducts: false,
        canVoidSales: false,
        canManageEmployees: false,
        canManageSettings: false,
        canManageDrawer: false,
      };
  }
}

export const ROLE_LABELS: Record<EmployeeRole, { label: string; short: string; badgeStyle: string; desc: string }> = {
  owner: {
    label: "เจ้าของร้าน (Owner)",
    short: "เจ้าของร้าน",
    badgeStyle: "bg-emerald-100 text-emerald-800 border-emerald-300",
    desc: "เข้าถึงทุกเมนูและทุกสาขา ดูราคาทุน-กำไร ลบสินค้า ยกเลิกบิล จัดการพนักงาน สาขา และตั้งค่าร้าน",
  },
  manager: {
    label: "ผู้จัดการร้าน (Manager)",
    short: "ผู้จัดการ",
    badgeStyle: "bg-indigo-100 text-indigo-800 border-indigo-300",
    desc: "ขายหน้าร้าน เปิด-ปิดกะ เพิ่ม/แก้ไขสินค้า ปรับสต็อก และอนุมัติยกเลิกบิลได้ (ซ่อนราคาทุน-กำไร)",
  },
  cashier: {
    label: "พนักงานแคชเชียร์ (Cashier)",
    short: "แคชเชียร์",
    badgeStyle: "bg-sky-100 text-sky-800 border-sky-300",
    desc: "ขายหน้าร้าน เปิด-ปิดกะ และดูสต็อกคงเหลือ (ยกเลิกบิลต้องใช้ PIN ผู้จัดการ/เจ้าของร้าน)",
  },
};

export const roleFromDb = (r: "OWNER" | "MANAGER" | "CASHIER"): EmployeeRole => r.toLowerCase() as EmployeeRole;
export const roleToDb = (r: EmployeeRole) => r.toUpperCase() as "OWNER" | "MANAGER" | "CASHIER";
