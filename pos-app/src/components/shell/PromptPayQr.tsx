"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { normalizePromptPayId, promptPayPayload } from "@/lib/shared/promptpay";

/** QR พร้อมเพย์จริงของร้าน (ยอดตามบิล) ไม่มีหมายเลขพร้อมเพย์ = บอกให้ไปตั้งค่า */
export default function PromptPayQr({ promptPayId, amount }: { promptPayId: string; amount: number }) {
  const id = normalizePromptPayId(promptPayId);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return setSrc(null);
    let alive = true;
    QRCode.toDataURL(promptPayPayload(id, amount), { margin: 1, width: 280, errorCorrectionLevel: "M" })
      .then((u) => alive && setSrc(u))
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
    };
  }, [id, amount]);

  if (!id)
    return (
      <div className="my-2 flex h-40 w-56 items-center justify-center rounded-2xl border-2 border-dashed border-amber-300 bg-white p-3 text-xs font-semibold text-amber-700">
        ยังไม่ได้ตั้งหมายเลขพร้อมเพย์ของร้าน (เจ้าของร้านตั้งได้ที่ ตั้งค่าร้าน)
      </div>
    );
  return (
    <div className="my-2 flex flex-col items-center rounded-2xl border border-indigo-200 bg-white p-2 shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="QR พร้อมเพย์" className="h-48 w-48" data-testid="promptpay-qr" /> : <div className="h-48 w-48" />}
      <span className="font-mono text-[10px] text-slate-500">พร้อมเพย์: {id.length === 10 ? `${id.slice(0, 3)}-xxx-${id.slice(6)}` : `${id.slice(0, 4)}…${id.slice(-3)}`}</span>
    </div>
  );
}
