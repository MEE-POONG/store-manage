/**
 * pm2 สำหรับ server จริง: รันเว็บ + ตัวตั้งเวลา และเปิดใหม่เองเมื่อพังหรือรีบูต (ดู docs/deploy.md)
 *   ติดตั้ง pm2:  npm install -g pm2
 *   เริ่ม:        pm2 start ecosystem.config.cjs
 *   ให้เริ่มเองตอนเปิดเครื่อง:  pm2 save  แล้ว  pm2 startup (ทำตามคำสั่งที่พิมพ์ออกมา)
 *   อัปเดตเวอร์ชัน: pm2 reload ecosystem.config.cjs   ดู log: pm2 logs
 * เว็บเช่าแพลนฟัง 127.0.0.1:3000 และแอป POS ฟัง 127.0.0.1:3001 ให้ Caddy เป็นตัวรับจากภายนอก
 * (ถ้าเปลี่ยนพอร์ต แก้ APP_INTERNAL_URL, POS_API_URL, PLAN_RENTAL_URL และ ops/Caddyfile ด้วย)
 * แยกแอป POS ไปอีกเครื่องได้: ลบ "sabaipos-pos" ออกจากไฟล์นี้แล้วรันเฉพาะตัวนั้นบนเครื่อง POS
 * ค่าตั้งอื่นอ่านจาก .env.local ในโฟลเดอร์นี้
 */
const env = { NODE_ENV: "production", TZ: "Asia/Bangkok" };

module.exports = {
  apps: [
    {
      name: "plan-rental-web",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: "start -H 127.0.0.1 -p 3000",
      env,
      max_memory_restart: "1G",
      kill_timeout: 10000,
      time: true,
    },
    {
      // แอป POS ของร้าน (pos-app/) ค่าตั้งอ่านจาก pos-app/.env.local · build ด้วย npm run pos:build
      name: "sabaipos-pos",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: "start pos-app -H 127.0.0.1 -p 3001",
      env,
      max_memory_restart: "1G",
      kill_timeout: 10000,
      time: true,
    },
    {
      name: "plan-rental-scheduler",
      cwd: __dirname,
      script: "tools/scheduler.mjs",
      env,
      restart_delay: 5000,
      time: true,
    },
  ],
};
