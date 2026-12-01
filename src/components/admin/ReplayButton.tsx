"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { adminCall, btnLight } from "./api";

/** เล่น webhook ซ้ำ: Omise ดึงสถานะ charge จริงใหม่, mock ใช้ข้อมูล event เดิม */
export default function ReplayButton({ eventId, allowed, disabledReason }: { eventId: string; allowed: boolean; disabledReason?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const disabled = !allowed || Boolean(disabledReason) || busy;
  return (
    <div>
      <button
        type="button"
        className={`${btnLight} px-2 py-1 text-xs`}
        disabled={disabled}
        title={!allowed ? "สิทธิ์ของคุณทำรายการนี้ไม่ได้" : disabledReason}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const { ok, data } = await adminCall<{ result?: string }>(`/api/admin/webhooks/${eventId}/replay`, "POST", {});
          setBusy(false);
          setMsg({ ok, text: String(data.result ?? data.error ?? (ok ? "เรียบร้อย" : "ไม่สำเร็จ")) });
          router.refresh();
        }}
      >
        {busy ? "..." : "เล่นซ้ำ"}
      </button>
      {msg && <p className={`mt-1 max-w-[14rem] text-[11px] font-bold ${msg.ok ? "text-emerald-700" : "text-rose-600"}`}>{msg.text}</p>}
    </div>
  );
}
