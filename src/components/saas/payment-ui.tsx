"use client";

import { useMemo } from "react";

/** ของใช้ร่วมของหน้าชำระเงิน (checkout ครั้งแรก, จ่ายบิลต่ออายุ, เปลี่ยนบัตร) */
export const MOCK_FAIL_CARD = "4000 0000 0000 0002";
export const TEST_OK_CARD = "4242 4242 4242 4242";

export type OmiseJs = {
  setPublicKey(k: string): void;
  createToken(
    type: "card",
    card: Record<string, string>,
    cb: (status: number, res: { id?: string; message?: string }) => void
  ): void;
};

let omiseLoading: Promise<OmiseJs> | null = null;
export function loadOmise(publicKey: string): Promise<OmiseJs> {
  const w = window as unknown as { Omise?: OmiseJs };
  if (w.Omise) {
    w.Omise.setPublicKey(publicKey);
    return Promise.resolve(w.Omise);
  }
  if (!omiseLoading)
    omiseLoading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdn.omise.co/omise.js";
      s.async = true;
      s.onload = () => {
        const o = (window as unknown as { Omise?: OmiseJs }).Omise;
        if (!o) return reject(new Error("omise.js โหลดไม่สำเร็จ"));
        o.setPublicKey(publicKey);
        resolve(o);
      };
      s.onerror = () => {
        omiseLoading = null;
        reject(new Error("โหลดระบบชำระเงินไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่"));
      };
      document.head.appendChild(s);
    });
  return omiseLoading;
}

/** ข้อมูลบัตรส่งตรงจาก browser ไป Omise ได้ token กลับมา (ไม่ผ่าน server เรา) */
export function tokenize(o: OmiseJs, card: { number: string; name: string; exp: string; cvc: string }): Promise<string> {
  const [mm, yy] = card.exp.split("/").map((x) => x.trim());
  return new Promise((resolve, reject) =>
    o.createToken(
      "card",
      {
        name: card.name,
        number: card.number.replace(/\s/g, ""),
        expiration_month: mm || "",
        expiration_year: yy && yy.length === 2 ? `20${yy}` : yy || "",
        security_code: card.cvc,
      },
      (status, res) => (status === 200 && res.id ? resolve(res.id) : reject(new Error(res.message || "ข้อมูลบัตรไม่ถูกต้อง")))
    )
  );
}

export function FakeQR({ seed }: { seed: string }) {
  const cells = useMemo(() => {
    let h = 0;
    for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const n = 25;
    const out: boolean[] = [];
    for (let i = 0; i < n * n; i++) {
      h = (h * 1103515245 + 12345) >>> 0;
      out.push((h >> 16) % 2 === 0);
    }
    return { n, out };
  }, [seed]);
  const finder = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      <rect x={x} y={y} width={7} height={7} fill="#0f172a" />
      <rect x={x + 1} y={y + 1} width={5} height={5} fill="#fff" />
      <rect x={x + 2} y={y + 2} width={3} height={3} fill="#0f172a" />
    </g>
  );
  const inFinder = (x: number, y: number) =>
    (x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16);
  return (
    <svg viewBox="0 0 25 25" className="h-48 w-48" shapeRendering="crispEdges">
      <rect width={25} height={25} fill="#fff" />
      {cells.out.map((on, i) => {
        const x = i % cells.n;
        const y = Math.floor(i / cells.n);
        return on && !inFinder(x, y) ? <rect key={i} x={x} y={y} width={1} height={1} fill="#0f172a" /> : null;
      })}
      {finder(0, 0)}
      {finder(18, 0)}
      {finder(0, 18)}
    </svg>
  );
}
