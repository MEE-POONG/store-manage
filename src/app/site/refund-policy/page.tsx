import LegalPage from "@/components/saas/LegalPage";
import { TERMS_VERSION } from "@/lib/saas/legal";
import { companyInfo, legalDraft, refundWindowDays } from "@/lib/server/site-mode";

export const dynamic = "force-dynamic";
export const metadata = { title: "นโยบายการยกเลิกและคืนเงิน | SabaiPOS" };

const thDate = (iso: string) => new Date(iso).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" });

export default function RefundPolicyPage() {
  const c = companyInfo();
  const days = refundWindowDays();
  return (
    <LegalPage title="นโยบายการยกเลิกและคืนเงิน" updated={thDate(TERMS_VERSION)} draft={legalDraft()}>
      <h2>การยกเลิก</h2>
      <p>
        ยกเลิกได้ทุกเมื่อจากหน้า “ร้านของฉัน” ไม่มีค่าปรับ การยกเลิกมีผลเมื่อสิ้นรอบที่ชำระแล้ว
        และระบบจะไม่ตัดเงินรอบถัดไป
      </p>

      <h2>การคืนเงิน</h2>
      <ul>
        {days > 0 && (
          <li>ชำระครั้งแรกของร้านแล้วไม่พอใจ แจ้งขอยกเลิกภายใน {days} วันนับจากวันชำระ คืนเงินเต็มจำนวน</li>
        )}
        <li>
          {days > 0 ? "หลังจากนั้น" : "เมื่อชำระแล้ว"} ไม่คืนเงินสำหรับเวลาที่เหลือของรอบ แต่ยังใช้งานได้จนสิ้นรอบ
        </li>
        <li>ถูกตัดเงินซ้ำ หรือระบบขัดข้องจากฝั่งผู้ให้บริการจนใช้งานไม่ได้ คืนเงินส่วนที่เกี่ยวข้อง</li>
        <li>ส่วนต่างค่าอัปเกรดแพ็กเกจคิดตามสัดส่วนเวลาที่เหลือ และใช้หลักเดียวกันข้างต้น</li>
      </ul>

      <h2>วิธีขอคืนเงิน</h2>
      <p>
        ส่งอีเมลมาที่ {c.email} พร้อมชื่อร้าน ที่อยู่ร้าน และเลขที่ใบกำกับภาษี
        บริษัทจะคืนเงินผ่านช่องทางเดิมที่ชำระ หากช่องทางเดิมคืนเงินไม่ได้ (เช่น บางรายการพร้อมเพย์) จะโอนเข้าบัญชีธนาคารที่ลูกค้าแจ้ง
        และออกใบลดหนี้ให้ทุกครั้ง เงินคืนผ่านบัตรจะเข้าบัญชีภายในประมาณ 7-14 วันทำการ ขึ้นกับธนาคารผู้ออกบัตร
      </p>

      <h2>ติดต่อ</h2>
      <p>
        {c.name}
        {c.phone && ` · โทร ${c.phone}`} · อีเมล {c.email}
      </p>
    </LegalPage>
  );
}
