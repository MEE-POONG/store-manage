/** @type {import('next').NextConfig} */
import path from "node:path";
import { fileURLToPath } from "node:url";

// แอป POS (SabaiPOS) แยกจากเว็บเช่าแพลน: รันที่พอร์ต 3001 หน้าร้าน = <slug>.<POS_ROOT_DOMAIN>
// ใช้ node_modules ร่วมกับโฟลเดอร์แม่ (npm install ที่ root ครั้งเดียว)
const here = path.dirname(fileURLToPath(import.meta.url));

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  // กล้องใช้สแกนบาร์โค้ด
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
];

const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  skipMiddlewareUrlNormalize: true,
  images: { unoptimized: true },
  outputFileTracingRoot: path.resolve(here, ".."),
  // client ของ Prisma (ฐานข้อมูล POS) ถูก generate ไว้ที่ pos-app/node_modules/@sabaipos/pos-db ไม่ต้อง bundle
  serverExternalPackages: ["@sabaipos/pos-db"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
