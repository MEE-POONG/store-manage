import { prisma } from "./prisma";
import { PLANS, type Plan } from "@/lib/saas/plans";

/** แพลนที่เปิดขายจากฐานข้อมูล (admin แก้ราคา/รายละเอียดได้) แปลงเป็นรูปแบบที่หน้าเว็บใช้ (บาท) */
export async function publicPlans(): Promise<Plan[]> {
  try {
    const rows = await prisma.plan.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
    if (!rows.length) return PLANS;
    return rows.map((r) => {
      const q = { branches: r.limits.branches ?? null, employees: r.limits.employees ?? null, products: r.limits.products ?? null };
      return {
        id: r.code,
        name: r.name,
        tagline: r.tagline,
        monthlyPrice: r.monthlyPrice / 100,
        yearlyPrice: r.yearlyPrice / 100,
        highlight: r.highlight,
        quota: q,
        limits: {
          branches: q.branches == null ? "ไม่จำกัดสาขา" : q.branches === 1 ? "1 สาขา" : `สูงสุด ${q.branches} สาขา`,
          employees: q.employees == null ? "ไม่จำกัด" : `${q.employees} คน`,
          products: q.products == null ? "ไม่จำกัด" : `${q.products.toLocaleString("th-TH")} รายการ`,
        },
        features: r.features,
      };
    });
  } catch (e) {
    console.warn("[plans] อ่านแพลนจากฐานข้อมูลไม่ได้ ใช้ค่าตั้งต้น", e instanceof Error ? e.message : e);
    return PLANS;
  }
}
