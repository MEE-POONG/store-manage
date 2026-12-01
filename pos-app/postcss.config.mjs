import path from "node:path";
import { fileURLToPath } from "node:url";

// ชี้ tailwind.config ของ pos-app ตรง ๆ (next build pos-app รันจากโฟลเดอร์แม่ ถ้าไม่ระบุจะไปใช้ config ของเว็บเช่าแพลน)
const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    tailwindcss: { config: path.join(here, "tailwind.config.ts") },
    autoprefixer: {},
  },
};

export default config;
