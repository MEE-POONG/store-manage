/**
 * QR พร้อมเพย์ตามมาตรฐาน Thai QR Payment (EMVCo) ให้ลูกค้าสแกนจ่ายเข้าบัญชีพร้อมเพย์ของร้านโดยตรง
 * รองรับ: เบอร์มือถือ 10 หลัก, เลขบัตรประชาชน/เลขผู้เสียภาษี 13 หลัก, e-Wallet 15 หลัก
 * ร้านได้เงินตรงจากธนาคาร ระบบไม่ได้ตรวจว่าโอนเข้าแล้ว: แคชเชียร์ต้องดูสลิป/แจ้งเตือนธนาคารก่อนกดยืนยัน
 */

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) ตามที่ Thai QR กำหนด */
export function crc16(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** หมายเลขพร้อมเพย์ที่ใช้ได้ (คืนตัวเลขล้วน) ไม่ได้ = null */
export function normalizePromptPayId(raw: string | null | undefined): string | null {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 10 && d.startsWith("0")) return d;
  if (d.length === 13 || d.length === 15) return d;
  return null;
}

/** ข้อความที่อยู่ใน QR (ใส่ยอดเงินเมื่อ amount > 0) */
export function promptPayPayload(id: string, amount?: number): string {
  const target = normalizePromptPayId(id);
  if (!target) throw new Error("หมายเลขพร้อมเพย์ไม่ถูกต้อง");
  const account =
    target.length === 10
      ? field("01", `0066${target.slice(1)}`.padStart(13, "0"))
      : target.length === 13
      ? field("02", target)
      : field("03", target);
  const hasAmount = amount != null && amount > 0;
  const body =
    field("00", "01") +
    field("01", hasAmount ? "12" : "11") +
    field("29", field("00", "A000000677010111") + account) +
    field("53", "764") +
    (hasAmount ? field("54", (Math.round(amount! * 100) / 100).toFixed(2)) : "") +
    field("58", "TH") +
    "6304";
  return body + crc16(body);
}
