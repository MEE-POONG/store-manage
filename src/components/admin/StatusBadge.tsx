const STYLE: Record<string, string> = {
  PENDING_PAYMENT: "bg-slate-100 text-slate-600",
  PENDING: "bg-slate-100 text-slate-600",
  INCOMPLETE: "bg-slate-100 text-slate-600",
  PROVISIONING: "bg-amber-100 text-amber-700",
  PAST_DUE: "bg-amber-100 text-amber-700",
  RECEIVED: "bg-amber-100 text-amber-700",
  ACTIVE: "bg-emerald-100 text-emerald-700",
  SUCCESSFUL: "bg-emerald-100 text-emerald-700",
  PROCESSED: "bg-emerald-100 text-emerald-700",
  DONE: "bg-emerald-100 text-emerald-700",
  FAILED: "bg-rose-100 text-rose-700",
  SUSPENDED: "bg-rose-100 text-rose-700",
  EXPIRED: "bg-slate-200 text-slate-600",
  CANCELED: "bg-slate-200 text-slate-600",
  REFUNDED: "bg-slate-200 text-slate-600",
  IGNORED: "bg-slate-100 text-slate-600",
};

const TENANT_LABEL: Record<string, string> = {
  PENDING_PAYMENT: "รอชำระเงิน",
  PROVISIONING: "กำลังสร้างร้าน",
  ACTIVE: "ใช้งานอยู่",
  PAST_DUE: "ค้างชำระ",
  SUSPENDED: "ถูกระงับ",
  CANCELED: "ยกเลิกแล้ว",
};

export function StatusBadge({ status }: { status: string }) {
  const s = status.toUpperCase();
  return <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STYLE[s] || "bg-slate-100"}`}>{status.toLowerCase()}</span>;
}

export function TenantStatusBadge({ status }: { status: string }) {
  return (
    <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STYLE[status] || "bg-slate-100"}`}>
      {TENANT_LABEL[status] ?? status}
    </span>
  );
}
