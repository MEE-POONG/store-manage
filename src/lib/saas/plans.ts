// แพ็กเกจที่เปิดให้เช่า (ใช้ทั้งฝั่ง client และ server)
// รหัสแพลน (ตั้งต้น starter | pro | business; admin เพิ่มแพลนใหม่ได้)
export type PlanId = string;
export type BillingCycle = "monthly" | "yearly";

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPrice: number; // บาท/เดือน
  yearlyPrice: number; // บาท/ปี (จ่ายรายปี)
  highlight?: boolean;
  limits: { branches: string; employees: string; products: string };
  /** สิทธิ์เป็นตัวเลขสำหรับระบบ (null = ไม่จำกัด) ใช้ seed DB และส่งให้ POS */
  quota: { branches: number | null; employees: number | null; products: number | null };
  features: string[];
}

export const PLANS: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    tagline: "ร้านเล็ก เริ่มขายได้ทันที",
    monthlyPrice: 299,
    yearlyPrice: 2990,
    limits: { branches: "1 สาขา", employees: "2 คน", products: "500 รายการ" },
    quota: { branches: 1, employees: 2, products: 500 },
    features: [
      "หน้าขาย POS + สแกนบาร์โค้ด",
      "จัดการสต็อกพื้นฐาน",
      "ใบเสร็จอย่างย่อ",
      "รับชำระเงินสด / พร้อมเพย์",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "ยอดนิยมสำหรับมินิมาร์ท",
    monthlyPrice: 599,
    yearlyPrice: 5990,
    highlight: true,
    limits: { branches: "1 สาขา", employees: "10 คน", products: "ไม่จำกัด" },
    quota: { branches: 1, employees: 10, products: null },
    features: [
      "ทุกอย่างใน Starter",
      "แดชบอร์ดยอดขาย & กำไร",
      "สิทธิ์พนักงาน + PIN",
      "ลิ้นชักเงินสด เปิด-ปิดกะ",
      "พักบิล / ยกเลิกบิล",
    ],
  },
  {
    id: "business",
    name: "Business",
    tagline: "หลายสาขา ดูภาพรวมที่เดียว",
    monthlyPrice: 1290,
    yearlyPrice: 12900,
    limits: { branches: "สูงสุด 5 สาขา", employees: "ไม่จำกัด", products: "ไม่จำกัด" },
    quota: { branches: 5, employees: null, products: null },
    features: [
      "ทุกอย่างใน Pro",
      "รายงานรวมหลายสาขา",
      "ส่งออกข้อมูล / API",
      "ผู้ดูแลบัญชีส่วนตัว",
    ],
  },
];

export function getPlan(id: string | null | undefined): Plan | undefined {
  return PLANS.find((p) => p.id === id);
}

export function priceFor(plan: Plan, cycle: BillingCycle): number {
  return cycle === "yearly" ? plan.yearlyPrice : plan.monthlyPrice;
}

/** แสดงเงินบาท: จำนวนเต็มไม่มีทศนิยม (฿299) มีเศษสตางค์แสดง 2 ตำแหน่ง (฿299.93) ไม่ปัดเศษทิ้ง */
export function formatBaht(n: number): string {
  const satang = Math.round(n * 100);
  const whole = satang % 100 === 0;
  return "฿" + (satang / 100).toLocaleString("th-TH", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
}

