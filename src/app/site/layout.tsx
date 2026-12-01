import Link from "next/link";
import Logo from "@/components/saas/Logo";
import { LEGAL_LINKS } from "@/lib/saas/legal";
import { companyInfo, showDevLinks, siteMode } from "@/lib/server/site-mode";

// แถบโหมด/ข้อมูลบริษัทอ่านจาก env ตอนรัน: ห้าม prerender ตอน build (ไม่งั้นเปลี่ยน key/ข้อมูลบริษัทแล้วบางหน้าไม่เปลี่ยน)
export const dynamic = "force-dynamic";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  const mode = siteMode();
  const company = companyInfo();
  return (
    <div className="min-h-screen bg-white text-slate-900 print:min-h-0">
      {mode === "demo" && (
        <div className="bg-amber-400 px-4 py-1.5 print:hidden text-center text-xs font-bold text-amber-950">
          โหมดเดโม · ระบบชำระเงินเป็นการจำลอง ไม่มีการตัดเงินจริง
        </div>
      )}
      {mode === "test" && (
        <div className="bg-sky-500 px-4 py-1.5 print:hidden text-center text-xs font-bold text-white">
          โหมดทดสอบ · ใช้บัตร/พร้อมเพย์ทดสอบของ Omise เท่านั้น ไม่มีการตัดเงินจริง
        </div>
      )}
      <header className="sticky top-0 z-30 print:hidden border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/">
            <Logo />
          </Link>
          <nav className="flex items-center gap-1 text-sm font-semibold text-slate-600 sm:gap-4">
            <Link href="/#features" className="hidden rounded-lg px-3 py-2 hover:text-slate-900 sm:inline">
              ฟีเจอร์
            </Link>
            <Link href="/#pricing" className="rounded-lg px-3 py-2 hover:text-slate-900">
              ราคา
            </Link>
            {showDevLinks() && (
              <Link href="/admin" className="hidden rounded-lg px-3 py-2 hover:text-slate-900 sm:inline">
                หลังบ้าน
              </Link>
            )}
            <Link href="/account" className="rounded-lg px-3 py-2 hover:text-slate-900">
              ร้านของฉัน
            </Link>
            <Link
              href="/signup?plan=pro"
              className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white shadow-sm shadow-emerald-600/30 hover:bg-emerald-700"
            >
              เปิดร้านเลย
            </Link>
          </nav>
        </div>
      </header>
      {children}
      <footer className="border-t border-slate-100 bg-slate-50 print:hidden">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm text-slate-500 sm:grid-cols-[1fr_auto]">
          <div>
            <Logo />
            <p className="mt-3">© {new Date().getFullYear()} SabaiPOS · ระบบ POS ให้เช่าสำหรับร้านค้าไทย</p>
            <p className="mt-1 text-xs">
              ให้บริการโดย {company.name} · {company.address}
              {company.phone && ` · โทร ${company.phone}`} · {company.email}
            </p>
          </div>
          <nav className="flex flex-col gap-1 sm:items-end">
            {LEGAL_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="hover:text-slate-800 hover:underline">
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
