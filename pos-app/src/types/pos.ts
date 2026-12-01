// รูปแบบข้อมูลที่หน้าจอ POS ใช้ (ได้จาก /api/pos/bootstrap) ฐานข้อมูลจริงดู prisma/schema.prisma

export type PaymentMethod = "cash" | "promptpay" | "transfer" | "card";

export type EmployeeRole = "owner" | "manager" | "cashier";

export interface Employee {
  id: string;
  code: string;
  name: string;
  role: EmployeeRole;
  hasPin: boolean;
  phone: string;
  avatarColor: string;
  isActive: boolean;
  isAccountOwner: boolean;
  branchIds: string[];
  createdAt: string;
}

/** ข้อมูลที่ส่งไปบันทึกพนักงาน (pin เว้นว่าง = ไม่เปลี่ยน) */
export interface EmployeeInput {
  id?: string;
  name: string;
  role: EmployeeRole;
  pin?: string;
  phone: string;
  avatarColor: string;
  isActive: boolean;
  branchIds: string[];
}

export interface RolePermissions {
  canViewCostAndProfit: boolean;
  canManageProducts: boolean;
  canDeleteProducts: boolean;
  canVoidSales: boolean;
  canManageEmployees: boolean;
  canManageSettings: boolean;
  canManageDrawer: boolean;
}

export interface Category {
  id: string;
  name: string;
  color: string;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  categoryId: string;
  price: number;
  cost: number; // 0 ถ้าผู้ใช้ไม่มีสิทธิ์ดูต้นทุน
  stock: number; // คงเหลือในสาขาที่เลือก
  minStock: number;
  unit: string;
  imageUrl: string;
  emoji?: string;
  isActive: boolean;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface HeldOrder {
  id: string;
  note: string;
  items: CartItem[];
  discount: number;
  createdAt: string;
}

export interface SaleOrderItem {
  productId: string;
  sku: string;
  barcode: string;
  name: string;
  price: number;
  cost: number;
  quantity: number;
  unit: string;
  subtotal: number;
}

export interface SaleOrder {
  id: string;
  receiptNo: string;
  branchId: string;
  items: SaleOrderItem[];
  subtotal: number;
  discount: number;
  vatRate: number;
  vatIncluded: boolean;
  vatAmount: number;
  total: number;
  totalCost: number;
  profit: number;
  paymentMethod: PaymentMethod;
  cashReceived?: number;
  changeAmount?: number;
  customerPhone?: string;
  cashierId?: string;
  cashierName: string;
  voidedBy?: string;
  status: "completed" | "voided";
  createdAt: string;
}

export interface StockLog {
  id: string;
  productId: string;
  productName: string;
  barcode: string;
  type: "in" | "out" | "sale" | "void" | "adjust";
  quantityChange: number;
  previousStock: number;
  newStock: number;
  note: string;
  performedBy?: string;
  createdAt: string;
}

export interface CashDrawerMovement {
  id: string;
  type: "in" | "out";
  amount: number;
  note: string;
  performedBy?: string;
  createdAt: string;
}

export interface DailyCashDrawer {
  dateKey: string; // YYYY-MM-DD
  openingCash: number;
  movements: CashDrawerMovement[];
  actualClosingCash?: number;
  status: "open" | "closed";
  openedAt: string;
  closedAt?: string;
  closedBy?: string;
  note?: string;
  /** false = ยังไม่เคยบันทึก (ค่าเริ่มต้นจากตั้งค่าร้าน) */
  saved?: boolean;
}

export interface StoreSettings {
  storeName: string;
  branchName: string; // ชื่อสาขาที่เลือก
  branchNo: number; // แสดงเป็น "สาขาที่ N · ชื่อ"
  branchCode: string;
  branchAddress: string;
  branchPhone: string; // ว่าง = ใช้เบอร์ร้าน
  taxId: string;
  taxpayerName: string;
  vatRegistered: boolean;
  rdBranchCode: string;
  phone: string;
  address: string;
  promptPayId: string;
  vatRate: number;
  vatIncluded: boolean;
  receiptFooter: string;
  cashierName: string;
  defaultOpeningCash?: number;
}

export interface Branch {
  id: string;
  no: number;
  code: string;
  name: string;
  address: string;
  phone: string;
  isActive: boolean;
}

export interface PlanLimits {
  branches: number | null;
  employees: number | null;
  products: number | null;
}

export interface ShopInfo {
  id: string;
  slug: string;
  name: string;
  planCode: string;
  planName: string;
  limits: PlanLimits;
  usage: { branches: number; employees: number; products: number };
  status: "active" | "past_due";
  currentPeriodEnd: string | null;
  manageUrl: string;
  /** ติดต่อเว็บเช่าแพลนไม่ได้ ใช้ข้อมูลสิทธิ์ล่าสุดที่จำไว้ */
  entitlementStale: boolean;
}

export interface BootstrapData {
  shop: ShopInfo;
  branch: Branch;
  branches: Branch[];
  me: Employee;
  loginEmployeeId: string;
  permissions: RolePermissions;
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  employees: Employee[];
  sales: SaleOrder[];
  salesFrom: string;
  stockLogs: StockLog[];
  cashDrawers: Record<string, DailyCashDrawer>;
  serverTime: string;
}
