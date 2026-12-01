/** @type {import('next').NextConfig} */

// header ความปลอดภัยพื้นฐาน (ทุกหน้า + API)
// - ห้ามฝังเว็บเราใน iframe (กัน clickjacking หน้าจ่ายเงิน/หลังบ้าน)
// - HSTS ส่งเฉพาะ production (เว็บต้องเป็น https อยู่แล้ว) ไม่ใส่ includeSubDomains เพราะโดเมนร้านเป็นของแอป POS
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
    : []),
];

const nextConfig = {
  // รัน dev คู่กับ production build บนเครื่องเดียวกันได้ (NEXT_DIST_DIR=.next-dev) ไม่ให้เขียนทับ .next
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  // ให้ middleware ได้ req.url ตรงตามที่ Next ใช้ภายใน (ไม่แปลง 127.0.0.1 เป็น localhost)
  // ถ้าไม่ตั้ง: ตอนรัน next start -H 127.0.0.1 (หลัง Caddy) rewrite ไป /site จะถูกมองเป็นเว็บภายนอก แล้วทุกหน้าขึ้น 404
  skipMiddlewareUrlNormalize: true,
  // ไม่ใช้ next/image: ปิดตัวย่อรูปของ Next (ลดช่องโจมตีของ /_next/image)
  images: { unoptimized: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
