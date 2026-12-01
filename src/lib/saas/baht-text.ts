// แปลงจำนวนเงินเป็นตัวอักษรภาษาไทย เช่น 299.50 -> "สองร้อยเก้าสิบเก้าบาทห้าสิบสตางค์"
const DIGIT = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const UNIT = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];

function under1M(n: number): string {
  const s = String(n);
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i]);
    const pos = s.length - i - 1;
    if (d === 0) continue;
    if (pos === 1 && d === 1) out += "สิบ";
    else if (pos === 1 && d === 2) out += "ยี่สิบ";
    else if (pos === 0 && d === 1 && s.length > 1) out += "เอ็ด";
    else out += DIGIT[d] + UNIT[pos];
  }
  return out;
}

function intText(n: number): string {
  if (n === 0) return "ศูนย์";
  let out = "";
  const millions = Math.floor(n / 1_000_000);
  const rest = n % 1_000_000;
  if (millions > 0) out += intText(millions) + "ล้าน";
  if (rest > 0) out += under1M(rest);
  return out;
}

/** satang: จำนวนสตางค์ (Int) */
export function bahtText(satang: number): string {
  const b = Math.floor(satang / 100);
  const st = satang % 100;
  return `${intText(b)}บาท${st === 0 ? "ถ้วน" : intText(st) + "สตางค์"}`;
}
