# คู่มือขึ้นระบบจริง (production) เว็บเช่าแพ็กเกจ + แอป POS

คู่มือนี้พาตั้ง server ใหม่ทีละขั้นจนเปิดรับเงินจริงได้ ใช้คู่กับ [go-live-checklist.md](go-live-checklist.md)
ระบบมี 2 แอปในโปรเจกต์เดียว ใช้ฐานข้อมูลแยกกัน คุยกันผ่านสัญญา v1 (`docs/pos-contract.yaml`) จึงแยกไปคนละเครื่องภายหลังได้

**ใช้ฐานข้อมูลเดียวร่วมกันก็ได้ (ตั้งแต่ 2026-12-10):** collection ของเว็บเช่าแพลนทุกตัวขึ้นต้นด้วย `saas_` (ตั้งด้วย `@@map` ใน `prisma/schema.prisma` รวม `saas_migrations`) ส่วนของแอป POS ไม่มี prefix ชื่อจึงไม่ชนกัน ทั้งสองแอปไม่ใช้ collection ร่วมกันเลย ตั้ง `DATABASE_URL` และ `POS_DATABASE_URL` ชี้ฐานเดียวกันได้ (server ปัจจุบันใช้ฐาน `store-manage` บน DigitalOcean) ข้อควรรู้: `npm run db:backup` กับ `--pos` จะสำรองทั้งฐานเหมือนกัน
- เว็บเช่าแพ็กเกจ (โฟลเดอร์หลัก) ค่าตั้ง `.env.local` (ตัวอย่าง `ops/env-production.example`)
- แอป POS ของร้าน (`pos-app/`) ค่าตั้ง `pos-app/.env.local` (ตัวอย่าง `ops/env-pos-production.example`)

## ภาพรวม

```
                       store-management.tech.com
ผู้ใช้ ──https──> Caddy ───────────────────────────> เว็บเช่าแพ็กเกจ 127.0.0.1:3000 ──> MongoDB: plan_rental
                   │                                   ▲   │ สัญญา v1 (HMAC)
                   │  <ร้าน>.tech.com                   │   ▼
                   └──────────────────────────────> แอป POS 127.0.0.1:3001 ─────────> MongoDB: sabaipos_pos
ตัวตั้งเวลา (pm2) ──> /api/cron/* ของเว็บเช่าแพ็กเกจ
Omise ──webhook──> https://store-management.tech.com/api/webhooks/omise
```

- เครื่องเดียวพอสำหรับช่วงแรก: Ubuntu 22.04/24.04, 2 vCPU, RAM 4 GB (ขั้นต่ำ 2 GB), ดิสก์ 40 GB ขึ้นไป
- โปรแกรม: Node.js 22 LTS, git, Docker (ถ้า Mongo อยู่เครื่องเดียวกัน), Caddy, pm2
- เปิดพอร์ตจากภายนอกแค่ 22 (SSH), 80, 443 เท่านั้น ห้ามเปิด 3000, 3001 และ 27017

## 1. เตรียม server

```bash
sudo apt update && sudo apt upgrade -y
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable

# Node.js 22 LTS (ตามคู่มือของ NodeSource หรือใช้ nvm) แล้วตรวจ
node -v          # ต้องเป็น v22.x (ขั้นต่ำ 18.18)
sudo npm install -g pm2

# Docker (ตามคู่มือ docs.docker.com/engine/install/ubuntu) และ Caddy (caddyserver.com/docs/install)
```

สร้างผู้ใช้สำหรับรันแอป (ไม่ใช้ root) แล้วดึงโค้ด:

```bash
sudo adduser --disabled-password planrental
sudo usermod -aG docker planrental
sudo mkdir -p /srv/plan-rental /var/backups/plan-rental && sudo chown planrental: /srv/plan-rental /var/backups/plan-rental
sudo -iu planrental
git clone <repo-url> /srv/plan-rental && cd /srv/plan-rental
git checkout <branch หรือ tag ที่จะขึ้น>
```

## 2. ฐานข้อมูล

เลือกแบบใดแบบหนึ่ง

### แบบ A: Mongo ใน Docker บนเครื่องเดียวกัน (ไฟล์ `docker-compose.prod.yml`)

```bash
cp ops/env-mongo.example .env.mongo && chmod 600 .env.mongo
openssl rand -hex 24   # รันสามครั้ง ได้รหัสของ MONGO_ROOT_PASSWORD, MONGO_APP_PASSWORD และ MONGO_POS_PASSWORD
nano .env.mongo
docker compose -f docker-compose.prod.yml --env-file .env.mongo up -d --wait
```

- ครั้งแรกระบบสร้าง root user, ผู้ใช้ของเว็บเช่าแพ็กเกจ (อ่าน/เขียนเฉพาะ `plan_rental`), ผู้ใช้ของแอป POS (อ่าน/เขียนเฉพาะ `sabaipos_pos`) และ replica set ให้เอง
- `POS_DATABASE_URL` ใน `pos-app/.env.local`:
  `mongodb://sabaipos_pos_app:<MONGO_POS_PASSWORD>@127.0.0.1:27017/sabaipos_pos?authSource=admin&replicaSet=rs0&directConnection=true`
- server ที่สร้าง Mongo ไปแล้วก่อนมีแอป POS (ผู้ใช้ POS ยังไม่มี) สร้างเพิ่มเอง:
  ```bash
  docker exec -it plan-rental-mongo-prod mongosh -u root -p --authenticationDatabase admin --eval \
    'db.getSiblingDB("admin").createUser({user:"sabaipos_pos_app",pwd:passwordPrompt(),roles:[{role:"readWrite",db:"sabaipos_pos"}]})'
  ```
- `DATABASE_URL` ใน `.env.local` ใช้ผู้ใช้ของแอป ไม่ใช้ root:
  `mongodb://plan_rental_app:<MONGO_APP_PASSWORD>@127.0.0.1:27017/plan_rental?authSource=admin&replicaSet=rs0&directConnection=true`
- ข้อมูลอยู่ใน Docker volume `mongo-prod-data` ห้ามสั่ง `down -v` (ลบข้อมูลทั้งหมด)
- เก็บ `.env.mongo` สำเนาไว้ในที่ปลอดภัย (เช่น password manager ของทีม)

### แบบ B: MongoDB Atlas

- ใช้ cluster แบบเสียเงิน (M10 ขึ้นไป) เพื่อให้มี backup อัตโนมัติ ส่วน M0 ฟรีไม่มี backup
- Network Access: อนุญาตเฉพาะ IP ของ server
- Database Access: สร้างผู้ใช้ role `readWrite` บนฐาน `plan_rental` และอีกผู้ใช้สำหรับฐาน `sabaipos_pos` (แอป POS)
- `DATABASE_URL=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/plan_rental?retryWrites=true&w=majority`
- ไม่ต้องตั้ง `BACKUP_DOCKER_CONTAINER` (ถ้าจะใช้ `npm run db:backup` ด้วย ต้องติดตั้ง MongoDB Database Tools)

## 3. ค่าตั้ง

```bash
cp ops/env-production.example .env.local && chmod 600 .env.local
cp ops/env-pos-production.example pos-app/.env.local && chmod 600 pos-app/.env.local
for i in 1 2 3 4 5; do openssl rand -hex 32; done   # ใช้กับค่าลับ 5 ตัว ตัวละค่า ห้ามซ้ำกัน
nano .env.local
nano pos-app/.env.local    # POS_API_SECRET / POS_SIGNING_SECRET ต้องตรงกับ .env.local ทุกตัวอักษร
npm ci                     # ติดตั้งครั้งเดียวใช้ทั้งสองแอป (สร้าง Prisma client ของทั้งสองฐานข้อมูล)
npm run check:prod -- --env-only
```

- ค่าที่สองแอปต้องตรงกัน: `POS_SIGNING_SECRET`, `POS_API_SECRET` (check:prod ตรวจให้โดยไม่แสดงค่า)
  และ `POS_APP_URL_TEMPLATE=https://{slug}.<POS_ROOT_DOMAIN>`, `POS_API_URL=http://127.0.0.1:3001`
- `TOTP_ENCRYPTION_KEY` ห้ามเปลี่ยนหลังทีมงานเปิด 2FA แล้ว
- ระหว่างรอ Omise อนุมัติ ใช้ test key (`skey_test_` / `pkey_test_`) ไปก่อนได้ เว็บจะขึ้นแถบ "โหมดทดสอบ" และไม่ตัดเงินจริง
- ข้อที่ยังไม่ผ่านจะแสดง ✗ พร้อมวิธีแก้ (ไม่แสดงค่าลับ)

## 4. Build และเตรียมฐานข้อมูล

```bash
npm run build
npm run pos:build
npm run db:setup      # เว็บเช่าแพ็กเกจ: index, data migration, แพ็กเกจตั้งต้น และ Super admin คนแรก
npm run pos:db:setup  # แอป POS: index, data migration, TTL ของ session (ไม่มีข้อมูลตั้งต้น ร้านถูกสร้างตอนลูกค้าจ่ายเงิน)
```

- ถ้าไม่ได้ตั้ง `ADMIN_BOOTSTRAP_PASSWORD` ระบบจะสุ่มรหัสผ่านและพิมพ์ออกหน้าจอครั้งเดียว ให้จดเก็บทันที
- ราคา/รายละเอียดแพ็กเกจแก้ต่อได้ที่ หลังบ้าน > แพ็กเกจ

## 5. เปิดแอปด้วย pm2

```bash
pm2 start ecosystem.config.cjs     # เว็บเช่าแพ็กเกจ (:3000) + แอป POS (:3001) + ตัวตั้งเวลา
pm2 save
pm2 startup                        # ทำตามคำสั่ง sudo ที่พิมพ์ออกมา ให้เปิดเองหลังรีบูต
pm2 install pm2-logrotate          # กัน log เต็มดิสก์
curl -s http://127.0.0.1:3000/api/health    # ต้องได้ {"ok":true,"db":"ok",...}
curl -s http://127.0.0.1:3001/api/health    # แอป POS: {"ok":true,"app":"sabaipos-pos","db":"ok",...}
pm2 logs plan-rental-web --lines 50          # ดูผลตรวจค่าตั้งตอนเริ่ม ([readiness])
```

pm2 ตั้ง `TZ=Asia/Bangkok` ให้แล้ว

## 6. โดเมนและ HTTPS

1. DNS: สร้าง A record `store-management.tech.com` และ wildcard `*.tech.com` (หน้าร้านแต่ละร้าน) ชี้ไปที่ IP ของ server
   - ถ้าแยกแอป POS ไปอีกเครื่อง: `*.tech.com` ชี้ไปเครื่อง POS แล้วใช้บล็อก `*.tech.com` ของ `ops/Caddyfile` ที่เครื่องนั้น
2. แก้โดเมนใน `ops/Caddyfile` ให้ตรงกับ `PUBLIC_APP_URL` และ `POS_ROOT_DOMAIN` แล้ว
   ```bash
   sudo cp ops/Caddyfile /etc/caddy/Caddyfile && sudo systemctl reload caddy
   ```
3. เปิด `https://<โดเมน>` ต้องเห็นหน้าเว็บ และใบรับรองถูกต้อง (Caddy ขอและต่ออายุ Let's Encrypt ให้เอง)
4. หน้าร้านใช้ on-demand TLS: ใบรับรองของ `<ร้าน>.tech.com` ออกตอนมีคนเข้าร้านนั้นครั้งแรก (ช้าครั้งแรกไม่กี่วินาที)
   Caddy ถาม `http://127.0.0.1:3001/api/tls-ask` ก่อน จึงออกใบรับรองให้เฉพาะร้านที่มีอยู่จริง

ถ้าใช้ nginx แทน Caddy: ต้องตั้ง `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` และ `proxy_set_header Host $host;`
แอปใช้ค่าตัวสุดท้ายของ X-Forwarded-For เป็น IP ผู้ใช้ จึงต้องมี proxy ชั้นเดียวหน้าแอปเท่านั้น

## 7. ทีมงานและ 2FA

1. เข้า `https://<โดเมน>/admin/login` ด้วยอีเมล Super admin คนแรก
2. ระบบพาไปหน้า "บัญชีของฉัน" ให้เปิด 2FA ก่อน: สแกน QR ด้วยแอป Google Authenticator / Microsoft Authenticator / 1Password แล้วกรอกรหัส 6 หลัก
3. เก็บรหัสสำรอง 10 ชุดไว้ในที่ปลอดภัย (ใช้แทนมือถือได้ครั้งละรหัส)
4. เปลี่ยนรหัสผ่านที่สุ่มมา แล้วเพิ่มทีมงานที่หน้า ทีมงาน (แต่ละคนต้องเปิด 2FA ตอนเข้าครั้งแรก)
5. ทีมงานทำมือถือหาย: Super admin กด "รีเซ็ต 2FA" ให้ที่หน้า ทีมงาน

## 8. Omise: เปิดรับเงินจริง

1. Omise dashboard > ยืนยันตัวตนบริษัท (KYC): เตรียมหนังสือรับรองบริษัท ภ.พ.20 บัญชีธนาคารบริษัท และ URL เว็บนี้
   - Omise ตรวจหน้าเว็บ: ต้องมีหน้าเงื่อนไขการใช้ นโยบายความเป็นส่วนตัว นโยบายคืนเงิน และข้อมูลติดต่อบริษัท (ระบบมีให้แล้วที่ `/terms` `/privacy` `/refund-policy` และท้ายหน้าเว็บ ดึงจาก `SELLER_*` และ `SUPPORT_EMAIL`)
   - ให้ฝ่ายกฎหมายตรวจเนื้อหาร่างก่อน แล้วตั้ง `LEGAL_PAGES_REVIEWED=1`
2. ขอเปิดวิธีจ่ายที่ใช้: บัตรเครดิต/เดบิต และ PromptPay
   - สอบถาม Omise เรื่องการตัดบัตรอัตโนมัติรอบต่ออายุ (merchant-initiated / recurring) และการคืนเงิน PromptPay ผ่าน API
   - ถ้าคืนเงิน PromptPay ผ่าน API ไม่ได้ ให้โอนคืนเองแล้วกด "คืนเงินเองนอกระบบแล้ว" ในหลังบ้าน (ยังออกใบลดหนี้ให้)
3. ได้ live key แล้ว: ใส่ `OMISE_PUBLIC_KEY=pkey_...` และ `OMISE_SECRET_KEY=skey_...` (ไม่มีคำว่า test) ใน `.env.local`
4. Omise dashboard (โหมด live) > Webhooks: ตั้ง endpoint `https://<โดเมน>/api/webhooks/omise`
5. `pm2 reload ecosystem.config.cjs` แล้ว `npm run check:prod` ต้องเห็น "Omise live mode" ผ่าน และแถบเดโม/ทดสอบหายจากหน้าเว็บ
6. ทดสอบเงินจริงหนึ่งรอบ: สมัครร้านทดสอบด้วยแพ็กเกจถูกสุด จ่ายด้วยบัตรจริง ตรวจใบกำกับภาษี แล้วคืนเงินจากหลังบ้าน ตรวจใบลดหนี้ และยกเลิกร้านทดสอบ

## 9. อีเมล

1. เลือกผู้ให้บริการที่มี SMTP (Amazon SES, SendGrid, Mailgun, Google Workspace SMTP relay ฯลฯ) และยืนยันโดเมนผู้ส่ง
2. ตั้ง DNS ของโดเมนผู้ส่งตามที่ผู้ให้บริการกำหนด ไม่งั้นอีเมลจะเข้าสแปม:
   - SPF (TXT) เช่น `v=spf1 include:<ของผู้ให้บริการ> ~all`
   - DKIM (CNAME/TXT ตามผู้ให้บริการ)
   - DMARC (TXT ที่ `_dmarc.<โดเมน>`) เริ่มด้วย `v=DMARC1; p=none; rua=mailto:<อีเมลรับรายงาน>`
3. ใส่ `MAIL_DRIVER=smtp`, `SMTP_HOST`, `SMTP_PORT` (587 หรือ 465), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `SUPPORT_EMAIL` แล้ว `pm2 reload ecosystem.config.cjs`
4. หลังบ้าน > สถานะระบบ > "ตรวจการเชื่อมต่อ SMTP" แล้ว "ส่งอีเมลทดสอบ" (ส่งถึงอีเมลของคนที่กด)
5. อีเมลที่ส่งไม่ผ่าน ระบบลองใหม่เองทุก ~10 นาที สูงสุด 5 ครั้งใน 3 วัน ดูรายการที่หน้าเดียวกัน

## 10. แอป POS

- แอป POS อยู่ใน `pos-app/` (รายละเอียด [pos-app/README.md](../pos-app/README.md)) รันด้วย pm2 ชื่อ `sabaipos-pos` ที่ 127.0.0.1:3001
- ลำดับที่เกิดขึ้นจริง: ลูกค้าจ่ายเงิน -> เว็บเช่าแพ็กเกจส่ง `POST /internal/v1/tenants` ไปที่ `POS_API_URL` -> แอป POS สร้างร้านเปล่า (สาขา B01 + บัญชีเจ้าของ)
  -> ลูกค้าถูกพาไป `https://<ร้าน>.tech.com/auth/callback?token=...` -> เข้าร้านได้ทันที
- พนักงานเข้าเครื่องขายที่ `https://<ร้าน>.tech.com/login` ด้วยรหัสพนักงาน + PIN ที่เจ้าของร้านตั้งให้
- แอป POS ถามสิทธิ์ร้าน (แพ็กเกจ/ลิมิต/ระงับ) จาก `PLAN_RENTAL_URL` ทุก 5 นาที ถ้าเว็บเช่าแพ็กเกจล่ม ร้านยังขายต่อได้ด้วยสิทธิ์ล่าสุด
- ก่อนเปิดจริงรันชุดทดสอบสัญญา (สร้างร้านทดสอบ `contract-test-xxxxxx` แล้วยกเลิกตอนจบ ใช้กับเครื่อง staging):
  `POS_API_URL=http://127.0.0.1:3001 npm run pos:contract-test` ต้องผ่านครบ
- แก้ `POS_APP_URL_TEMPLATE` ต้อง `npm run build` ใหม่ · แก้ `POS_ROOT_DOMAIN` ต้อง `npm run pos:build` ใหม่

## 11. สำรองข้อมูลและกู้คืน

ตั้งสำรองอัตโนมัติทุกคืน และทดสอบกู้คืนทุกสัปดาห์ (`crontab -e` ของผู้ใช้ planrental):

```cron
0 3 * * *  cd /srv/plan-rental && npm run db:backup >> /var/backups/plan-rental/backup.log 2>&1
10 3 * * * cd /srv/plan-rental && npm run pos:db:backup >> /var/backups/plan-rental/backup.log 2>&1
30 3 * * 0 cd /srv/plan-rental && npm run db:backup -- --verify >> /var/backups/plan-rental/backup.log 2>&1
45 3 * * 0 cd /srv/plan-rental && npm run pos:db:backup -- --verify >> /var/backups/plan-rental/backup.log 2>&1
```

ข้อมูลขายของร้านค้า (บิล สต็อก) อยู่ในฐาน `sabaipos_pos` สำคัญที่สุด ต้องสำรองทุกคืนเหมือนกัน

- ได้ไฟล์ `/var/backups/plan-rental/plan_rental-YYYYMMDD-HHMMSS.archive.gz` และ `sabaipos_pos-...archive.gz` (เวลาไทย) เก็บล่าสุด `BACKUP_KEEP` ไฟล์ต่อฐานข้อมูล
- `--verify` กู้ไฟล์ล่าสุดลง Mongo ชั่วคราวใน container ใหม่ นับข้อมูลเทียบกับระบบ แล้วลบทิ้ง ไม่แตะฐานข้อมูลจริง
- ต้องคัดลอกไฟล์สำรองออกนอกเครื่องด้วย (เช่น object storage ของผู้ให้บริการ cloud หรือ NAS ของบริษัท) เพราะถ้าเครื่องเสีย ไฟล์ในเครื่องก็หายด้วย
- ไฟล์สำรองมีข้อมูลลูกค้าทั้งหมด เก็บแบบจำกัดสิทธิ์ (ระบบสร้างไฟล์สิทธิ์ 600)

กู้คืนทับข้อมูลจริง (ทำเมื่อจำเป็นเท่านั้น ข้อมูลหลังเวลาสำรองจะหาย):

```bash
pm2 stop plan-rental-web plan-rental-scheduler
npm run db:backup                                   # สำรองสภาพปัจจุบันไว้ก่อน เผื่อกู้ผิดไฟล์
docker cp /var/backups/plan-rental/<ไฟล์>.archive.gz plan-rental-mongo-prod:/tmp/restore.archive.gz
docker exec -it plan-rental-mongo-prod mongorestore -u root -p --authenticationDatabase admin \
  --archive=/tmp/restore.archive.gz --gzip --drop --nsInclude 'plan_rental.*'
docker exec plan-rental-mongo-prod rm /tmp/restore.archive.gz
pm2 start plan-rental-web plan-rental-scheduler
```

(`-p` ไม่ใส่ค่า = ระบบถามรหัสผ่าน root จาก `.env.mongo`) ถ้าใช้ Atlas ให้กู้จาก backup ของ Atlas
กู้ฐานข้อมูลแอป POS ทำแบบเดียวกัน แต่หยุด `sabaipos-pos` และใช้ `--nsInclude 'sabaipos_pos.*'`

## 12. อัปเดตเวอร์ชันใหม่

```bash
cd /srv/plan-rental
npm run db:backup
git fetch && git checkout <tag หรือ branch ใหม่>
npm ci
npm run pos:db:backup
npm run db:push      # ถ้าขึ้นเตือนเรื่องข้อมูลหาย (data loss) ให้หยุดแล้วถามนักพัฒนาก่อน
npm run db:migrate
npm run pos:db:setup # ฐานข้อมูลแอป POS (push + migrate ในคำสั่งเดียว ข้อเตือน data loss ให้หยุดเหมือนกัน)
npm run build
npm run pos:build
pm2 reload ecosystem.config.cjs
npm run check:prod && curl -s http://127.0.0.1:3000/api/health && curl -s http://127.0.0.1:3001/api/health
```

ย้อนกลับ: checkout เวอร์ชันก่อน แล้วทำ `npm ci`, `npm run build`, `npm run pos:build`, `pm2 reload` (ถ้าเวอร์ชันใหม่มี data migration ให้ถามนักพัฒนาก่อน)

## 13. ดูแลประจำ

- ตั้ง uptime monitor (เช่น UptimeRobot, Better Stack) เรียก `https://<โดเมน>/api/health` และ `https://<ร้านใดร้านหนึ่ง>.tech.com/api/health` ทุก 1-5 นาที ได้ 503 = ฐานข้อมูลมีปัญหา
- หลังบ้าน > ภาพรวม: แจ้งเตือนงานส่งให้ POS ล้ม webhook พัง รายการค้าง และตัวตั้งเวลาหยุด
- หลังบ้าน > สถานะระบบ: ผลตรวจค่าตั้ง เวลารันล่าสุดของแต่ละงาน อีเมลที่ส่งไม่ผ่าน
- `pm2 status` / `pm2 logs` ดูสถานะและ log, `df -h` ดูพื้นที่ดิสก์ (Docker จำกัด log ของ Mongo ไว้แล้ว)
- อัปเดตแพตช์ความปลอดภัยของ OS เดือนละครั้ง และติดตามประกาศช่องโหว่ของ Next.js

## 14. ความปลอดภัย

- SSH ด้วย key เท่านั้น ปิดการ login ด้วยรหัสผ่าน
- `.env.local`, `pos-app/.env.local` และ `.env.mongo` สิทธิ์ 600 ห้าม commit ห้ามส่งในแชท
- เปลี่ยนค่าลับ (เช่นเมื่อคนในทีมลาออก):
  - `SESSION_SECRET`: ผู้ใช้ที่ค้างหน้าชำระเงินต้องเริ่มใหม่
  - `CRON_SECRET`: แก้แล้ว `pm2 reload` (ตัวตั้งเวลาอ่านค่าใหม่พร้อมกัน)
  - `POS_SIGNING_SECRET` / `POS_API_SECRET`: แก้ทั้ง `.env.local` และ `pos-app/.env.local` พร้อมกันแล้ว `pm2 reload ecosystem.config.cjs`
  - `TOTP_ENCRYPTION_KEY`: เปลี่ยนแล้วทุกคนต้องให้ Super admin รีเซ็ต 2FA
  - รหัสผ่าน Mongo: เปลี่ยนใน Mongo ก่อน (ดู `ops/mongo-init/01-app-user.js`) แล้วแก้ `DATABASE_URL`
- (ไม่บังคับ) จำกัดหน้าหลังบ้านเฉพาะ IP ออฟฟิศ ดูตัวอย่างใน `ops/Caddyfile`
