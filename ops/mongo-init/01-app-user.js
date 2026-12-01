// docker-entrypoint ของ mongo รันไฟล์นี้ครั้งเดียวตอนสร้างฐานข้อมูลครั้งแรก (volume ว่าง) ในฐานะ root
// สร้างผู้ใช้ของแต่ละแอปที่อ่าน/เขียนได้เฉพาะฐานข้อมูลของตัวเอง (ไม่ใช้ root กับแอป)
//   - เว็บเช่าแพลน: MONGO_APP_USER  -> readWrite บน MONGO_APP_DB (plan_rental)
//   - แอป POS:     MONGO_POS_USER  -> readWrite บน MONGO_POS_DB (sabaipos_pos)  (ไม่ตั้ง = ไม่สร้าง)
// ภายหลังถ้าจะเปลี่ยนรหัสผ่าน: docker exec -it <container> mongosh -u root -p --authenticationDatabase admin
//   แล้ว db.getSiblingDB("admin").changeUserPassword("<user>", passwordPrompt())
// server ที่สร้างฐานข้อมูลไปแล้วก่อนมีแอป POS: สร้างผู้ใช้ POS เองด้วยคำสั่งใน docs/deploy.md หัวข้อ "ฐานข้อมูลแอป POS"
const admin = db.getSiblingDB("admin");

function ensureUser(user, pwd, dbName) {
  if (admin.getUser(user)) {
    print(`ผู้ใช้ ${user} มีอยู่แล้ว`);
    return;
  }
  admin.createUser({ user, pwd, roles: [{ role: "readWrite", db: dbName }] });
  print(`สร้างผู้ใช้ ${user} (readWrite บน ${dbName})`);
}

const user = process.env.MONGO_APP_USER;
const pwd = process.env.MONGO_APP_PASSWORD;
if (!user || !pwd) throw new Error("ต้องตั้ง MONGO_APP_USER และ MONGO_APP_PASSWORD");
ensureUser(user, pwd, process.env.MONGO_APP_DB || "plan_rental");

if (process.env.MONGO_POS_USER && process.env.MONGO_POS_PASSWORD)
  ensureUser(process.env.MONGO_POS_USER, process.env.MONGO_POS_PASSWORD, process.env.MONGO_POS_DB || "sabaipos_pos");
