# Data migrations ของแอป POS

แก้ "ข้อมูล" ที่มีอยู่แล้วในฐานข้อมูล POS (โครงสร้างและ index ใช้ `npm run pos:db:push`)

- ตั้งชื่อ `NNNN_คำอธิบาย.ts` เรียงต่อจากไฟล์ล่าสุด เช่น `0001_backfill_unit.ts`
- ไฟล์ที่รันกับ server แล้ว **ห้ามแก้** ให้เขียนไฟล์ใหม่แทน
- `up` ต้องรันซ้ำได้ปลอดภัย (ล้มกลางทางจะถูกรันใหม่ทั้งไฟล์)
- รัน: `npm run pos:db:migrate` · ดูสถานะ: `npm run pos:db:migrate -- --status`
- ก่อนรันกับ server จริง สำรองข้อมูลก่อนทุกครั้ง (`npm run db:backup` สำรองทั้งสองฐานข้อมูล)

```ts
import type { DataMigration } from "../../scripts/migrate";

const migration: DataMigration = {
  description: "ตั้งหน่วยนับให้สินค้าที่ยังไม่มี",
  async up(prisma) {
    await prisma.$runCommandRaw({
      update: "Product",
      updates: [{ q: { unit: { $in: [null, ""] } }, u: { $set: { unit: "ชิ้น" } }, multi: true }],
    });
  },
};

export default migration;
```
