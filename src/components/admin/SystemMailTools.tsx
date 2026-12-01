"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { adminCall, btnLight } from "./api";

/** ปุ่มตรวจ SMTP / ส่งอีเมลทดสอบ (หน้า สถานะระบบ) */
export default function SystemMailTools({ email, smtp }: { email: string; smtp: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"" | "verify" | "send">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (action: "verify" | "send") => {
    setBusy(action);
    setMsg(null);
    const { ok, data } = await adminCall<{ message?: string }>("/api/admin/system/test-email", "POST", { action });
    setBusy("");
    setMsg({ ok, text: String(data.message ?? data.error ?? (ok ? "เรียบร้อย" : "ไม่สำเร็จ")) });
    router.refresh();
  };
  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnLight} disabled={!smtp || Boolean(busy)} title={smtp ? undefined : "ใช้ได้เมื่อ MAIL_DRIVER=smtp"} onClick={() => run("verify")}>
          {busy === "verify" ? "กำลังตรวจ..." : "ตรวจการเชื่อมต่อ SMTP"}
        </button>
        <button type="button" className={btnLight} disabled={Boolean(busy)} onClick={() => run("send")}>
          {busy === "send" ? "กำลังส่ง..." : `ส่งอีเมลทดสอบถึง ${email}`}
        </button>
      </div>
      {msg && <p className={`mt-2 text-sm font-bold ${msg.ok ? "text-emerald-700" : "text-rose-600"}`}>{msg.text}</p>}
    </div>
  );
}
