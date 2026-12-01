import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { getOwnerSession } from "@/lib/server/session";
import InvoiceDocument from "@/components/saas/InvoiceDocument";
import PrintButton from "@/components/saas/PrintButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "ใบเสร็จ / ใบกำกับภาษี | SabaiPOS" };

export default async function OwnerInvoicePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const owner = await getOwnerSession();
  if (!owner) redirect("/login");
  if (!/^[a-f0-9]{24}$/.test(params.id)) notFound();
  const invoice = await prisma.invoice.findUnique({ where: { id: params.id }, include: { tenant: true, payment: true } });
  if (!invoice || invoice.tenant.ownerId !== owner.id) notFound();
  return (
    <main className="bg-slate-50 py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[800px] items-center justify-between px-4 print:hidden">
        <Link href="/account" className="text-sm font-bold text-slate-500 hover:text-slate-800">← ร้านของฉัน</Link>
        <PrintButton />
      </div>
      <InvoiceDocument invoice={invoice} paidMethod={invoice.payment.method === "CARD" ? "บัตรเครดิต/เดบิต" : "พร้อมเพย์"} />
    </main>
  );
}
