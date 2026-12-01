# ระบบชำระเงิน: Omise (test mode) และการทดสอบบนเครื่อง

ระบบเลือกผู้ให้บริการด้วย `PAYMENT_PROVIDER` ใน `.env.local` เท่านั้น โค้ดส่วนอื่นไม่ต้องแก้

| ค่า | ใช้ตอนไหน |
| --- | --- |
| `mock` (ค่าเริ่มต้น) | พัฒนาบนเครื่อง ไม่ต้องมีบัญชี ไม่ต้องต่ออินเทอร์เน็ต |
| `omise` | Omise test mode (key ขึ้นต้น `pkey_test_` / `skey_test_`) หรือ live เมื่อขึ้นจริง |

## 1. ตั้งค่า Omise test mode

1. สมัครที่ https://dashboard.omise.co (ใช้ test mode ได้ฟรี ไม่ต้องยื่นเอกสาร)
2. ไปที่ **Keys** แล้วคัดลอก Public key กับ Secret key ของ **test mode**
3. ใส่ใน `.env.local` (ไฟล์นี้ไม่ถูก commit):
   ```
   PAYMENT_PROVIDER=omise
   OMISE_PUBLIC_KEY=pkey_test_...
   OMISE_SECRET_KEY=skey_test_...
   ```
4. รัน `npm run dev` ใหม่

ห้ามใส่ key ลงในโค้ด แชต หรือไฟล์ที่ commit

## 2. วิธีจ่าย

- **บัตร**: browser ส่งข้อมูลบัตรให้ Omise.js โดยตรง ได้ token (`tokn_...`) แล้วจึงส่ง token มาที่ `POST /api/checkout/[id]/charge`
  ข้อมูลบัตรจึงไม่ผ่าน server ของเรา
  - บัตรทดสอบที่ผ่าน: `4242 4242 4242 4242` วันหมดอายุในอนาคต CVC อะไรก็ได้
  - บัตรทดสอบแบบอื่น เช่น ถูกปฏิเสธ หรือต้องยืนยัน 3-D Secure ดูที่ https://docs.opn.ooo/api-testing
  - ถ้าบัตรต้องยืนยัน 3-D Secure ระบบจะพาไปหน้าธนาคาร แล้วกลับมาที่ `/checkout/[id]?return=1`
- **พร้อมเพย์**: สร้าง charge แบบ `source[type]=promptpay` แล้วได้รูป QR กลับมา QR มีอายุตามที่ Omise กำหนด
  - test mode: กดปุ่ม **"ทดสอบ: ลูกค้าสแกนจ่ายแล้ว"** ในหน้าชำระเงิน
    (ปุ่มนี้เรียก `mark_as_paid` ของ Omise ซึ่งใช้ได้เฉพาะ test mode)
  - ถ้าปุ่มใช้ไม่ได้: เปิด charge นั้นใน Omise dashboard แล้วกด Mark as paid
  - QR หมดอายุแล้ว: หน้าชำระเงินจะแจ้ง และให้สร้าง QR ใหม่

## 3. ระบบรู้ผลการจ่ายได้ 3 ทาง (ทำซ้ำได้ ไม่เปิดร้านซ้ำ)

1. **ตอบทันที**: ตอนสร้าง charge ถ้า Omise ตอบสำเร็จ/ล้มเหลวเลย ระบบยืนยันผลทันที
2. **Webhook**: `POST /api/webhooks/omise`
   - ระบบไม่เชื่อเนื้อหาใน event แต่ใช้เป็นสัญญาณ แล้วดึง charge ตัวจริงจาก Omise API ด้วย secret key
   - กัน event ซ้ำด้วย unique (provider, eventId) ในคอลเลกชัน WebhookEvent
3. **Poll**: หน้าชำระเงินถามสถานะทุก 1.5 วินาที
   - ถ้ายังรอผล server จะถาม Omise ตรง ๆ ไม่เกินทุก 3 วินาทีต่อรายการ
   - **ทดสอบบนเครื่องจึงใช้ได้แม้ webhook ยังเข้าไม่ถึง localhost**

ทุกทางเรียก `settlePayment()` ตัวเดียวกัน
- อัปเดต Payment แบบมีเงื่อนไข จึงไม่เปิดร้านซ้ำและไม่ออกใบกำกับซ้ำ
- ร้านที่ admin ระงับไว้ จ่ายเงินแล้วก็ยังระงับอยู่
- ใบเสร็จ / ใบกำกับภาษีออกใน transaction เดียวกับการยืนยันการจ่าย

## 4. รับ webhook บนเครื่องด้วย tunnel (ไม่บังคับ)

Omise ส่ง webhook มาที่ `localhost` ไม่ได้ ถ้าอยากทดสอบ webhook จริงให้เปิด tunnel อย่างใดอย่างหนึ่ง

```bash
# Cloudflare Tunnel (ไม่ต้องสมัคร)
cloudflared tunnel --url http://localhost:3000

# หรือ ngrok
ngrok http 3000
```

1. นำ URL ที่ได้ เช่น `https://xxxx.trycloudflare.com` ไปตั้งใน Omise dashboard > **Webhooks**
   เป็น `https://xxxx.trycloudflare.com/api/webhooks/omise`
2. tunnel ส่ง request มาด้วย Host ของ tunnel ซึ่ง route `/api/webhooks/*` ไม่สนใจ host จึงใช้ได้เลย
3. หน้าเว็บยังเปิดผ่าน `store-management.localhost:3000` ตามเดิม
4. ดูผลที่หน้า `/admin` หัวข้อ Webhook log และใน terminal (`[webhook:omise] ...`)

## 5. ใบเสร็จ / ใบกำกับภาษีค่าเช่าแพลน

- ออกอัตโนมัติเมื่อจ่ายสำเร็จ เลขที่เป็น `INV-YYMM-00001` เรียงต่อเนื่องรายเดือนตามเวลาไทย และใช้คอลเลกชัน Counter
- ลูกค้าที่ติ๊ก "ต้องการใบกำกับภาษีเต็มรูป" หรือจด VAT และกรอกชื่อผู้เสียภาษีกับเลข 13 หลัก จะได้ **ใบเสร็จรับเงิน / ใบกำกับภาษี** (เต็มรูป)
- ลูกค้าอื่นได้ **ใบกำกับภาษีอย่างย่อ** ซึ่งใช้เลขชุดเดียวกัน
- ราคาแพลนรวม VAT แล้ว ฐานภาษีคำนวณเป็น `round(ยอด × 100 / 107)`
- ข้อมูลผู้ขายมาจาก `SELLER_*` ใน env และถูกบันทึกลงเอกสาร ณ วันที่ออก
  - **ต้องใส่ข้อมูลบริษัทจริงก่อนขึ้น production**
  - ถ้ายังไม่ได้ตั้ง เอกสารจะขึ้นป้าย "ใช้ทดสอบเท่านั้น"
- ดูและพิมพ์ได้ 2 ที่:
  - เจ้าของร้าน: หน้า "ร้านของฉัน" (`/account`)
  - admin: หน้ารายละเอียดร้าน
  - กด "พิมพ์ / บันทึกเป็น PDF" ได้จากทั้งสองหน้า
- ใบลดหนี้ (ตอนคืนเงิน) ทำในเฟส 6

## 6. ก่อนขึ้นจริง

ขั้นตอนเปิด live key, ตั้ง webhook โหมด live และทดสอบด้วยเงินจริง อยู่ใน [deploy.md ข้อ 8](deploy.md#8-omise-เปิดรับเงินจริง) และ [go-live-checklist.md](go-live-checklist.md)

- ยื่นเอกสารกับ Omise เพื่อเปิด live key แล้วเปลี่ยน key ใน `.env.local` ของ server
- ตั้ง webhook URL เป็นโดเมนจริงใน Omise dashboard ของโหมด live
- webhook จำลอง `/api/webhooks/payment` (mock) ปิดเองบน production และจะไม่ยืนยันรายการของ Omise แม้ส่งมาถูกรูปแบบ
- `PAYMENT_PROVIDER=mock` ใช้ใน production ไม่ได้ (ระบบจะไม่ยอมสร้างรายการจ่ายเงิน)
- route ทดสอบปิดเองนอก test mode:
  - `/api/checkout/[id]/simulate` ทำงานเฉพาะ mock หรือ `skey_test_`
  - `/api/demo/reset` ทำงานเฉพาะ mock และไม่ใช่ production
