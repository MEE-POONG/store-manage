"use client";

import { useState } from "react";

/** ปุ่ม POST แล้วไปหน้าอื่น (ใช้กับ logout) */
export default function PostButton({
  endpoint,
  redirectTo,
  className,
  children,
}: {
  endpoint: string;
  redirectTo: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      disabled={busy}
      className={className}
      onClick={async () => {
        setBusy(true);
        await fetch(endpoint, { method: "POST" }).catch(() => null);
        window.location.href = redirectTo;
      }}
    >
      {children}
    </button>
  );
}
