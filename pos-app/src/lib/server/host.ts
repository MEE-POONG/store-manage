import { rootDomain } from "./env";

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
// ชื่อที่ไม่ใช่ร้าน (ตรงกับ RESERVED_SLUGS ของเว็บเช่าแพลน)
const RESERVED = new Set(["www", "app", "api", "admin", "store-management", "mail", "static", "assets", "billing", "support", "help", "login", "signup", "dashboard", "pos"]);

/** slug ของร้านจาก Host header: <slug>.<POS_ROOT_DOMAIN>[:port] ไม่ใช่หน้าร้าน = null */
export function slugFromHost(hostHeader: string | null | undefined): string | null {
  const host = String(hostHeader || "").split(":")[0].toLowerCase().replace(/\.$/, "");
  const root = rootDomain();
  if (!host.endsWith(`.${root}`)) return null;
  const sub = host.slice(0, -(root.length + 1));
  if (!SLUG_RE.test(sub) || RESERVED.has(sub)) return null;
  return sub;
}

export const isValidSlug = (s: string) => SLUG_RE.test(s);
