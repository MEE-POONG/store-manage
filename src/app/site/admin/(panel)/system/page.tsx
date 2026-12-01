import fs from "node:fs";
import path from "node:path";
import nextPkg from "next/package.json";
import { prisma } from "@/lib/server/prisma";
import { can, requireAdminPage } from "@/lib/server/admin";
import { CRON_JOBS, CRON_NAMES, staleFrom } from "@/lib/server/cron-jobs";
import { dbChecks, envChecks, migrationIdsFrom, summarize, type Check } from "@/lib/server/readiness";
import { mailDriver } from "@/lib/server/mail";
import { siteMode } from "@/lib/server/site-mode";
import { twoFactorRequired } from "@/lib/server/admin-2fa-policy";
import SystemMailTools from "@/components/admin/SystemMailTools";

export const dynamic = "force-dynamic";
export const metadata = { title: "สถานะระบบ | หลังบ้าน SabaiPOS" };

const TZ = "Asia/Bangkok";
const fmt = (d: Date | null | undefined) => (d ? d.toLocaleString("th-TH", { timeZone: TZ, dateStyle: "short", timeStyle: "medium" }) : "-");
const LEVEL = {
  ok: { icon: "✓", cls: "text-emerald-600" },
  warn: { icon: "!", cls: "text-amber-600" },
  error: { icon: "✗", cls: "text-rose-600" },
} as const;
const MODE_LABEL = { demo: "เดโม (ชำระเงินจำลอง)", test: "ทดสอบ (Omise test key)", live: "ใช้งานจริง (Omise live)" } as const;

function buildInfo() {
  try {
    const f = path.join(process.cwd(), ".next", "BUILD_ID");
    return { id: fs.readFileSync(f, "utf8").trim(), at: fs.statSync(f).mtime };
  } catch {
    return null;
  }
}

function migrationIds() {
  try {
    return migrationIdsFrom(fs.readdirSync(path.join(process.cwd(), "prisma", "data-migrations")));
  } catch {
    return [];
  }
}

function CheckList({ checks }: { checks: Check[] }) {
  const groups = Array.from(new Set(checks.map((c) => c.group)));
  return (
    <div className="mt-3 grid gap-4 md:grid-cols-2">
      {groups.map((g) => (
        <div key={g} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <h3 className="text-sm font-extrabold text-slate-700">{g}</h3>
          <ul className="mt-2 space-y-1.5 text-sm">
            {checks
              .filter((c) => c.group === g)
              .map((c, i) => (
                <li key={i} className="flex gap-2">
                  <span className={`w-4 shrink-0 text-center font-extrabold ${LEVEL[c.level].cls}`}>{LEVEL[c.level].icon}</span>
                  <span>
                    <span className={c.level === "ok" ? "text-slate-700" : "font-bold text-slate-900"}>{c.label}</span>
                    {c.detail && <span className="block text-xs text-slate-500">{c.detail}</span>}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** หลังบ้าน > สถานะระบบ (Super admin) ตรวจค่าตั้ง ตัวตั้งเวลา อีเมล ไม่แสดงค่าลับ */
export default async function AdminSystemPage() {
  const admin = await requireAdminPage();
  if (!can(admin.role, "system.manage")) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8">
        <h1 className="text-2xl font-extrabold tracking-tight">สถานะระบบ</h1>
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-800">หน้านี้สำหรับ Super admin เท่านั้น</p>
      </main>
    );
  }
  const now = Date.now();
  const [runs, failedMails, sentMails, db] = await Promise.all([
    prisma.cronRun.findMany(),
    prisma.emailLog.findMany({
      where: { status: "failed" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, to: true, kind: true, subject: true, error: true, attempts: true, retryable: true, createdAt: true },
    }),
    prisma.emailLog.count({ where: { status: "sent", createdAt: { gte: new Date(now - 24 * 60 * 60 * 1000) } } }),
    dbChecks(prisma, migrationIds()).catch((e): Check[] => [
      { group: "ข้อมูลในระบบ", label: "ตรวจฐานข้อมูล", level: "error", detail: e instanceof Error ? e.message.slice(0, 200) : String(e) },
    ]),
  ]);
  const checks = [...envChecks(), ...db];
  const { errors, warnings } = summarize(checks);
  const stale = staleFrom(runs, now);
  const prod = process.env.NODE_ENV === "production";
  const driver = mailDriver();
  const build = buildInfo();
  const serverTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const smtpPort = Number(process.env.SMTP_PORT || 587);

  const info: [string, string][] = [
    ["โหมดเว็บ", MODE_LABEL[siteMode()]],
    ["NODE_ENV", process.env.NODE_ENV || "-"],
    ["บังคับ 2FA ทีมงาน", twoFactorRequired() ? "บังคับ" : "ไม่บังคับ"],
    ["Next.js / Node.js", `${nextPkg.version} / ${process.version}`],
    ["build", build ? `${build.id} (${fmt(build.at)})` : "โหมดพัฒนา (ยังไม่ได้ build)"],
    ["เปิดเครื่องมาแล้ว", `${Math.floor(process.uptime() / 3600)} ชม. ${Math.floor((process.uptime() % 3600) / 60)} นาที`],
    ["เขตเวลาของ server", serverTz],
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight">สถานะระบบ</h1>
      <p className="text-sm text-slate-500">ตรวจความพร้อมตามเกณฑ์ production ตัวตั้งเวลา และการส่งอีเมล (ไม่แสดงค่าลับ) · บน server ใช้คำสั่ง npm run check:prod ได้ผลเดียวกัน</p>
      {!prod && (
        <p className="mt-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-800">
          เครื่องนี้รันโหมดพัฒนา ข้อที่ไม่ผ่านด้านล่างเป็นเรื่องปกติ เพราะตรวจตามเกณฑ์ของเครื่องจริง
        </p>
      )}

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <div className={`rounded-2xl p-5 ring-1 ${errors ? "bg-rose-50 ring-rose-200" : "bg-emerald-50 ring-emerald-200"}`}>
          <p className="text-xs font-bold text-slate-500">ต้องแก้ก่อนขึ้นจริง</p>
          <p className={`mt-1 text-3xl font-extrabold ${errors ? "text-rose-700" : "text-emerald-700"}`}>{errors}</p>
        </div>
        <div className={`rounded-2xl p-5 ring-1 ${warnings ? "bg-amber-50 ring-amber-200" : "bg-white ring-slate-200"}`}>
          <p className="text-xs font-bold text-slate-500">ควรตรวจ</p>
          <p className={`mt-1 text-3xl font-extrabold ${warnings ? "text-amber-700" : "text-slate-700"}`}>{warnings}</p>
        </div>
        <div className={`rounded-2xl p-5 ring-1 ${stale.length ? "bg-amber-50 ring-amber-200" : "bg-white ring-slate-200"}`}>
          <p className="text-xs font-bold text-slate-500">งานตั้งเวลาที่ไม่ได้รันตามรอบ</p>
          <p className={`mt-1 text-3xl font-extrabold ${stale.length ? "text-amber-700" : "text-slate-700"}`}>
            {stale.length}/{CRON_NAMES.length}
          </p>
        </div>
      </div>

      <section className="mt-8">
        <h2 className="text-lg font-extrabold">งานตั้งเวลา</h2>
        <p className="text-xs text-slate-500">รันโดยตัวตั้งเวลา (npm run scheduler หรือ pm2 บน server ดู docs/deploy.md) แถวสีเหลือง = ไม่ได้รันสำเร็จตามรอบ</p>
        <div className="mt-3 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr><th className="p-3">งาน</th><th className="p-3">รอบ</th><th className="p-3">เริ่มล่าสุด</th><th className="p-3">เสร็จล่าสุด</th><th className="p-3">ผล</th><th className="p-3">ครั้ง</th><th className="p-3">รายละเอียด</th></tr>
            </thead>
            <tbody>
              {CRON_NAMES.map((n) => {
                const r = runs.find((x) => x.id === n);
                const late = stale.includes(n);
                return (
                  <tr key={n} className={`border-t border-slate-100 align-top ${late ? "bg-amber-50" : ""}`}>
                    <td className="p-3"><b>{CRON_JOBS[n].label}</b><br /><span className="font-mono text-xs text-slate-400">{n}</span></td>
                    <td className="p-3 text-xs">ทุก {CRON_JOBS[n].everyMin} นาที</td>
                    <td className="p-3 text-xs">{fmt(r?.lastStartedAt)}</td>
                    <td className="p-3 text-xs">{fmt(r?.lastFinishedAt)}</td>
                    <td className="p-3 text-xs font-bold">
                      {!r || r.lastOk == null ? <span className="text-slate-400">ยังไม่เคยรัน</span> : r.lastOk ? <span className="text-emerald-700">สำเร็จ</span> : <span className="text-rose-600">ล้มเหลว</span>}
                    </td>
                    <td className="p-3 text-xs">{r?.runCount ?? 0}</td>
                    <td className="max-w-md break-all p-3 font-mono text-[11px] text-slate-500">
                      {r?.lastOk === false ? <span className="text-rose-600">{r.lastError}</span> : r?.lastSummary ? JSON.stringify(r.lastSummary) : "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-extrabold">อีเมล</h2>
        <div className="mt-3 rounded-2xl bg-white p-5 text-sm ring-1 ring-slate-200">
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <div><dt className="text-xs font-bold text-slate-500">วิธีส่ง</dt><dd>{driver === "smtp" ? "SMTP (ส่งจริง)" : "log (บันทึกอย่างเดียว ไม่ส่งจริง)"}</dd></div>
            <div><dt className="text-xs font-bold text-slate-500">ผู้ส่ง (MAIL_FROM)</dt><dd>{process.env.MAIL_FROM || "ยังไม่ได้ตั้ง"}</dd></div>
            {driver === "smtp" && (
              <div><dt className="text-xs font-bold text-slate-500">SMTP</dt><dd className="font-mono text-xs">{process.env.SMTP_HOST || "-"}:{smtpPort} {process.env.SMTP_USER ? "(มีผู้ใช้)" : "(ไม่มีผู้ใช้)"}</dd></div>
            )}
            <div><dt className="text-xs font-bold text-slate-500">ส่งสำเร็จ 24 ชม. ล่าสุด</dt><dd>{sentMails} ฉบับ</dd></div>
          </dl>
          <SystemMailTools email={admin.email} smtp={driver === "smtp"} />
        </div>
        <h3 className="mt-5 text-sm font-extrabold text-slate-700">ส่งไม่สำเร็จล่าสุด</h3>
        <p className="text-xs text-slate-500">ระบบลองส่งซ้ำเองทุก ~10 นาที สูงสุด 5 ครั้งภายใน 3 วัน (อีเมลตั้งรหัสผ่านใหม่ไม่ส่งซ้ำ ผู้ใช้ขอใหม่เองได้)</p>
        <div className="mt-2 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr><th className="p-3">เวลา</th><th className="p-3">ถึง</th><th className="p-3">ประเภท</th><th className="p-3">ครั้ง</th><th className="p-3">ข้อผิดพลาด</th></tr>
            </thead>
            <tbody>
              {failedMails.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-400">ไม่มี</td></tr>}
              {failedMails.map((m) => (
                <tr key={m.id} className="border-t border-slate-100 align-top">
                  <td className="p-3 text-xs">{fmt(m.createdAt)}</td>
                  <td className="p-3 text-xs">{m.to}<br /><span className="text-slate-400">{m.subject}</span></td>
                  <td className="p-3 font-mono text-xs">{m.kind}</td>
                  <td className="p-3 text-xs">{m.attempts}{m.retryable ? "" : " (ไม่ส่งซ้ำ)"}</td>
                  <td className="max-w-sm break-all p-3 text-xs text-rose-600">{m.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-extrabold">ความพร้อมขึ้นระบบจริง</h2>
        <p className="text-xs text-slate-500">
          <span className="font-bold text-rose-600">✗</span> ต้องแก้ · <span className="font-bold text-amber-600">!</span> ควรตรวจ · <span className="font-bold text-emerald-600">✓</span> ผ่าน · แก้ค่าใน .env.local บน server แล้ว restart (ค่า NEXT_PUBLIC_* ต้อง build ใหม่)
        </p>
        <CheckList checks={checks} />
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-extrabold">ข้อมูลระบบ</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-3 rounded-2xl bg-white p-5 text-sm ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-3">
          {info.map(([k, v]) => (
            <div key={k}><dt className="text-xs font-bold text-slate-500">{k}</dt><dd className="break-all">{v}</dd></div>
          ))}
        </dl>
      </section>
    </main>
  );
}
