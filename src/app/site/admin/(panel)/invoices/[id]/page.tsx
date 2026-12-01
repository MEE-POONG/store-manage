import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { requireAdminPage } from "@/lib/server/admin";
import InvoiceDocument from "@/components/saas/InvoiceDocument";
import PrintButton from "@/components/saas/PrintButton";

export const dynamic = "force-dynamic";

export default async function AdminInvoicePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  await requireAdminPage();
  if (!/^[a-f0-9]{24}$/.test(params.id)) notFound();
  const invoice = await prisma.invoice.findUnique({ where: { id: params.id }, include: { payment: true } });
  if (!invoice) notFound();
  return (
    <main className="py-8 print:py-0">
      <div className="mx-auto mb-4 flex max-w-[800px] items-center justify-between px-4 print:hidden">
        <Link href={`/admin/tenants/${invoice.tenantId}`} className="text-sm font-bold text-slate-500 hover:text-slate-800">← กลับไปหน้าร้าน</Link>
        <PrintButton />
      </div>
      <InvoiceDocument invoice={invoice} paidMethod={invoice.payment.method === "CARD" ? "บัตรเครดิต/เดบิต" : "พร้อมเพย์"} />
    </main>
  );
}
