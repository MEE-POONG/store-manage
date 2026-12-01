import type { Config } from "tailwindcss";

const config: Config = {
  // relative: อ่าน path เทียบกับไฟล์นี้ (next รันจากโฟลเดอร์แม่ cwd ไม่ใช่ pos-app)
  content: { relative: true, files: ["./src/**/*.{js,ts,jsx,tsx}"] },
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
export default config;
