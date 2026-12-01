# Data migrations

ไฟล์ในโฟลเดอร์นี้แก้ "ข้อมูล" ที่มีอยู่แล้วในฐานข้อมูล (โครงสร้างและ index ใช้ `npm run db:push`)

- ตั้งชื่อ `NNNN_คำอธิบาย.ts` เลขเรียงต่อจากไฟล์ล่าสุด เช่น `0001_backfill_vat_mode.ts`
- ไฟล์ที่รันกับ server แล้ว **ห้ามแก้** ให้เขียนไฟล์ใหม่แทน
- `up` ต้องรันซ้ำได้ปลอดภัย (ถ้าล้มกลางทาง จะถูกรันใหม่ทั้งไฟล์)
- รัน: `npm run db:migrate` ดูสถานะ: `npm run db:migrate -- --status`
- ก่อนรันกับ server จริง สำรองด้วย `mongodump` ทุกครั้ง

ตัวอย่าง:

```ts
import type { DataMigration } from "../../scripts/db/migrate";

const migration: DataMigration = {
  description: "เติม vatMode ให้ร้านที่ยังไม่มี",
  async up(prisma) {
    await prisma.$runCommandRaw({
      update: "Tenant",
      updates: [{ q: { "profile.vatMode": { $exists: false } }, u: { $set: { "profile.vatMode": "included" } }, multi: true }],
    });
  },
};

export default migration;
```

ตรวจสถานะ migration ทั้งหมดได้ใน collection `_migrations`
