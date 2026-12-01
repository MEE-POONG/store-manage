import type { DataMigration } from "../../scripts/migrate";

/**
 * ร้านที่เปิดก่อนแก้บั๊ก D-03: ตอนสร้างร้านระบบคัดลอกเบอร์ร้านไปใส่สาขาที่ 1 ด้วย
 * พอเจ้าของแก้เบอร์ร้าน ใบเสร็จ/ฟอร์มยังเป็นเบอร์เก่าของสาขา
 * ล้างเบอร์ของสาขาที่ 1 ที่ไม่มีที่อยู่ของตัวเอง (= ค่าที่ระบบคัดลอกมา) ให้กลับไปใช้เบอร์ร้าน
 * รันซ้ำได้: ครั้งต่อไปไม่มีอะไรให้แก้
 */
const migration: DataMigration = {
  description: "ล้างเบอร์ที่คัดลอกจากร้านไปใส่สาขาที่ 1 (ให้ใช้เบอร์ร้านแทน)",
  async up(prisma) {
    const r = await prisma.branch.updateMany({ where: { no: 1, address: "", phone: { not: "" } }, data: { phone: "" } });
    console.log(`    แก้ ${r.count} สาขา`);
  },
};

export default migration;
