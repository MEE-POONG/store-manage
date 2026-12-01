"use client";

import { useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";

export default function EnterShopButton({ tenantId, label }: { tenantId: string; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="text-right">
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await fetch("/api/auth/handoff", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ tenantId }),
          }).catch(() => null);
          const data = res ? await res.json().catch(() => ({})) : {};
          if (res?.ok && data.redirectUrl) {
            window.location.href = data.redirectUrl;
            return;
          }
          setError(data.error || "เข้าร้านไม่สำเร็จ");
          setBusy(false);
        }}
        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {label} <ArrowRight className="h-4 w-4" />
      </button>
      {error && <p className="mt-1 text-xs font-semibold text-rose-600">{error}</p>}
    </div>
  );
}
