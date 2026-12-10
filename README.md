# SabaiPOS — ระบบ POS ให้เช่าสำหรับร้านค้าไทย

โปรเจกต์นี้มี 2 แอป (Next.js 15 + TypeScript + Tailwind) ใช้ MongoDB/Prisma คนละฐานข้อมูล คุยกันผ่านสัญญา v1 ([docs/pos-contract.yaml](docs/pos-contract.yaml)) ตั้งให้ใช้ฐานเดียวกันก็ได้ เพราะ collection ของเว็บเช่าแพลนขึ้นต้นด้วย `saas_` (ดู [docs/deploy.md](docs/deploy.md))

| แอป | โฟลเดอร์ | ที่อยู่ (บนเครื่อง) | ฐานข้อมูล |
| --- | --- | --- | --- |
| เว็บเช่าแพ็กเกจ: ราคา สมัคร ชำระเงิน ใบกำกับภาษี ต่ออายุ หลังบ้าน | โฟลเดอร์หลัก (`src/`) | `http://store-management.localhost:3000` | `plan_rental` |
| แอป POS ของแต่ละร้าน: ขาย สต็อก บิล ลิ้นชัก พนักงาน สาขา | [`pos-app/`](pos-app/README.md) | `http://<slug>.localhost:3001` | `sabaipos_pos` |

ลำดับการใช้งานจริง: ลูกค้าเลือกแพ็กเกจ -> สมัคร + ตั้งชื่อร้าน -> จ่ายเงิน -> ระบบออกใบกำกับภาษีและสร้างร้านในแอป POS -> พาเข้าร้านทันที
-> เจ้าของเพิ่มสินค้า/พนักงาน/สาขาได้ตามลิมิตของแพ็กเกจ (อัปเกรดแล้วลิมิตใหม่มีผลทันที ค้างชำระเกินกำหนดร้านถูกระงับ ข้อมูลไม่หาย)

## เริ่มบนเครื่อง

```bash
npm install
npm run db:up                                  # MongoDB ใน Docker
cp .env.example .env.local                     # แล้วแก้ตามต้องการ
cp pos-app/.env.example pos-app/.env.local     # POS_API_SECRET / POS_SIGNING_SECRET ต้องตรงกับ .env.local
npm run db:setup && npm run pos:db:setup
npm run dev          # เทอร์มินัล 1: เว็บเช่าแพ็กเกจ :3000
npm run pos:dev      # เทอร์มินัล 2: แอป POS :3001
```

เปิด `http://store-management.localhost:3000` (Chrome/Edge/Firefox รู้จัก `*.localhost` ไม่ต้องแก้ไฟล์ hosts)
เลือกแพ็กเกจ -> สมัคร -> จ่ายด้วยบัตรทดสอบ `4242 4242 4242 4242` (ผ่าน) / `4000 0000 0000 0002` (ถูกปฏิเสธ) หรือพร้อมเพย์จำลอง -> เข้าร้านอัตโนมัติ

## ทดสอบ

```bash
npm test                    # เทสต์หน่วย
npm run pos:typecheck       # type ของแอป POS
POS_API_URL=http://127.0.0.1:3001 npm run pos:contract-test   # แอป POS ตรงตามสัญญา
npm run test:e2e            # ครบวงจรสองแอป (อ่านวิธีตั้งที่หัวไฟล์ tools/e2e-pos.mjs ใช้ฐานข้อมูลทดสอบเท่านั้น)
```

## รายละเอียดเว็บเช่าแพ็กเกจ

แยกเว็บตาม hostname ใน `src/middleware.ts`: `store-management.<โดเมน>` = เว็บนี้, `<slug>.<โดเมน>` = ส่งต่อไปแอป POS ตาม `POS_APP_URL_TEMPLATE`

| URL | หน้าที่ |
| --- | --- |
| `/` `/signup` `/checkout/...` | ราคา -> สมัคร + ตั้งชื่อร้าน (slug เช็คซ้ำทันที) -> ชำระเงิน (บัตร/พร้อมเพย์) |
| `/account` | ร้านของฉัน: เข้าร้าน, จ่ายบิล, อัปเกรด/ดาวน์เกรด, ใบกำกับภาษี |
| `/admin` | หลังบ้านทีมงาน: ร้าน การชำระเงิน คืนเงิน แพ็กเกจ webhook สถานะระบบ (บังคับ 2FA บน production) |

เอกสาร
- ค่าตั้งบนเครื่อง: `.env.example` · ฐานข้อมูล MongoDB บน Docker: `npm run db:up` แล้ว `npm run db:setup`
- ชำระเงิน Omise / mock: [docs/payments-omise.md](docs/payments-omise.md) · ต่ออายุและตามหนี้: [docs/billing.md](docs/billing.md)
- หลังบ้าน: [docs/admin.md](docs/admin.md) · สัญญากับแอป POS: [docs/pos-contract.yaml](docs/pos-contract.yaml), [docs/pos-requirements.md](docs/pos-requirements.md)
- ขึ้นระบบจริง: [docs/deploy.md](docs/deploy.md) และ [docs/go-live-checklist.md](docs/go-live-checklist.md) (ตรวจความพร้อม: `npm run check:prod`)
- แอป POS: [pos-app/README.md](pos-app/README.md)
