#!/usr/bin/env node
/**
 * Mock POS: แอป POS จำลองสำหรับทดสอบบนเครื่อง ทำตามสัญญา v1 (docs/pos-contract.yaml)
 * ไม่ใช่ POS จริง (POS จริงอยู่ที่ pos-app/: npm run pos:dev) ใช้ทดสอบเว็บเช่าแพลนโดยไม่ต้องรันแอป POS
 *
 *   npm run mock-pos            (พอร์ต 3001, เก็บข้อมูลใน tools/mock-pos/data.json)
 *
 * ทำอะไรบ้าง
 *   - API ภายใน /internal/v1/... ที่เว็บเช่าแพลนเรียก (ตรวจ HMAC ทุกคำขอ)
 *   - หน้าร้าน http://<slug>.localhost:3001/ : รับ handoff token ที่ /auth/callback แล้วแสดงร้านเปล่า
 *     (ถามสิทธิ์ร้านจาก /api/internal/v1/tenants/<slug>/entitlement ของเว็บเช่าแพลน cache 5 นาที)
 *
 * env: MOCK_POS_PORT (3001), PLAN_RENTAL_URL (http://127.0.0.1:3000), POS_API_SECRET, POS_SIGNING_SECRET,
 *      MOCK_POS_FAIL=create,suspend (ตอบ 503 ให้คำสั่งนั้น ไว้ทดสอบ retry), MOCK_POS_ENTITLEMENT_TTL (วินาที, 300)
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadEnv, posApiSecret, posSigningSecret, computeSignature, signHeaders } from "../lib-env.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.resolve(here, "../.."));

const PORT = Number(process.env.MOCK_POS_PORT || 3001);
const PLAN_RENTAL_URL = (process.env.PLAN_RENTAL_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const DATA_FILE = process.env.MOCK_POS_DATA || path.join(here, "data.json");
const ENT_TTL_MS = Number(process.env.MOCK_POS_ENTITLEMENT_TTL || 300) * 1000;
const MAX_SKEW = 300;
const fails = () => new Set((process.env.MOCK_POS_FAIL || "").split(",").map((s) => s.trim()).filter(Boolean));

// ---------- store ----------
function load() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return { tenants: {}, usedJti: {}, sessions: {}, requests: {} };
  }
}
let db = load();
db.requests ??= {};
function save() {
  const now = Date.now() / 1000;
  for (const [k, exp] of Object.entries(db.usedJti)) if (exp < now - 3600) delete db.usedJti[k];
  for (const [k, s] of Object.entries(db.sessions)) if (s.exp < now) delete db.sessions[k];
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
const entCache = new Map(); // slug -> { at, data }

// ---------- helpers ----------
const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 1e6) {
        reject(new Error("body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
const cookies = (req) =>
  Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));

function verify(req, pathWithQuery, body) {
  const ts = String(req.headers["x-pos-timestamp"] || "");
  const sig = String(req.headers["x-pos-signature"] || "");
  if (!/^\d{9,11}$/.test(ts) || !/^[a-f0-9]{64}$/.test(sig)) return "missing signature";
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > MAX_SKEW) return "timestamp out of range";
  const want = Buffer.from(computeSignature(posApiSecret(), ts, req.method, pathWithQuery, body), "hex");
  const got = Buffer.from(sig, "hex");
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return "bad signature";
  return null;
}

function slugFromHost(req) {
  const host = String(req.headers.host || "").split(":")[0].toLowerCase();
  const m = host.match(/^([a-z0-9-]{1,63})\.localhost$/);
  return m ? m[1] : null;
}

// ---------- internal API (ฝั่งเว็บเช่าแพลนเรียก) ----------
async function internal(req, res, url) {
  const body = await readBody(req);
  const bad = verify(req, url.pathname + url.search, body);
  if (bad) return json(res, 401, { error: bad });
  let input = {};
  if (body) {
    try {
      input = JSON.parse(body);
    } catch {
      return json(res, 400, { error: "invalid json" });
    }
  }
  const rid = String(req.headers["x-request-id"] || "");
  const parts = url.pathname.split("/").filter(Boolean); // internal v1 tenants [id] [action]
  const [, , , id, action] = parts;
  const act = req.method === "POST" && !id ? "create" : action === "plan" ? "update_plan" : action;
  if (act && fails().has(act)) return json(res, 503, { error: `mock failure for ${act} (MOCK_POS_FAIL)` });

  if (req.method === "POST" && parts.length === 3) {
    // สร้างร้าน: idempotent ตาม tenantId
    const need = ["tenantId", "slug", "name", "plan", "owner", "store", "firstBranch"];
    const missing = need.filter((k) => input[k] == null);
    if (missing.length) return json(res, 422, { error: `missing: ${missing.join(",")}` });
    if (!/^[a-z0-9-]{1,63}$/.test(input.slug)) return json(res, 422, { error: "invalid slug" });
    const existing = db.tenants[input.tenantId];
    if (existing) return json(res, 200, { posTenantRef: existing.posTenantRef, created: false });
    const clash = Object.values(db.tenants).find((t) => t.slug === input.slug);
    if (clash) return json(res, 422, { error: "slug already used by another tenant" });
    const t = {
      tenantId: input.tenantId,
      posTenantRef: "pos_" + crypto.randomBytes(6).toString("hex"),
      slug: input.slug,
      name: input.name,
      status: "active",
      plan: input.plan,
      currentPeriodEnd: input.currentPeriodEnd ?? null,
      store: input.store,
      branches: [{ no: 1, code: input.firstBranch.code || "B01", name: input.firstBranch.name, active: true }],
      users: [{ email: input.owner.email, name: input.owner.name, phone: input.owner.phone, role: "owner", branches: "all" }],
      products: [],
      createdAt: new Date().toISOString(),
      history: [{ at: new Date().toISOString(), action: "create", requestId: rid }],
    };
    db.tenants[t.tenantId] = t;
    save();
    return json(res, 201, { posTenantRef: t.posTenantRef, created: true });
  }

  const t = id && db.tenants[decodeURIComponent(id)];
  if (!t) return json(res, 404, { error: "tenant not found" });
  const done = (extra = {}) => {
    entCache.delete(t.slug); // สถานะเปลี่ยน: ถามสิทธิ์ร้านใหม่ครั้งหน้า
    t.history.push({ at: new Date().toISOString(), action: act, requestId: rid });
    save();
    return json(res, 200, { ok: true, status: t.status, ...extra });
  };
  if (req.method === "PATCH" && action === "plan") {
    if (!input.plan?.code) return json(res, 422, { error: "missing plan" });
    t.plan = input.plan;
    t.currentPeriodEnd = input.currentPeriodEnd ?? t.currentPeriodEnd;
    return done();
  }
  if (req.method === "POST" && action === "suspend") {
    if (t.status !== "canceled") t.status = "suspended";
    t.suspendReason = input.reason ?? null;
    return done();
  }
  if (req.method === "POST" && action === "resume") {
    if (t.status === "canceled") return json(res, 422, { error: "tenant canceled" });
    t.status = "active";
    t.currentPeriodEnd = input.currentPeriodEnd ?? t.currentPeriodEnd;
    return done();
  }
  if (req.method === "POST" && action === "cancel") {
    t.status = "canceled";
    return done();
  }
  if (req.method === "GET" && action === "usage") {
    return json(res, 200, {
      activeBranches: t.branches.filter((b) => b.active).length,
      employees: t.users.length,
      products: t.products.length,
    });
  }
  return json(res, 404, { error: "unknown endpoint" });
}

// ---------- handoff (เจ้าของร้านมาจากเว็บเช่าแพลน) ----------
function verifyHandoff(token, slug) {
  const [h, b, s] = String(token || "").split(".");
  if (!h || !b || !s) return "malformed";
  const want = Buffer.from(crypto.createHmac("sha256", posSigningSecret()).update(`${h}.${b}`).digest("base64url"));
  const got = Buffer.from(s);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return "bad signature";
  let c;
  try {
    c = JSON.parse(Buffer.from(b, "base64url").toString("utf8"));
  } catch {
    return "bad payload";
  }
  const now = Math.floor(Date.now() / 1000);
  if (c.aud !== "pos") return "wrong audience";
  if (c.slug !== slug) return "wrong shop";
  if (typeof c.exp !== "number" || c.exp < now) return "expired";
  if (!c.jti || db.usedJti[c.jti]) return "already used";
  db.usedJti[c.jti] = c.exp;
  return c;
}

async function entitlement(slug, force = false) {
  const hit = entCache.get(slug);
  if (!force && hit && Date.now() - hit.at < ENT_TTL_MS) return hit.data;
  const p = `/api/internal/v1/tenants/${encodeURIComponent(slug)}/entitlement`;
  try {
    const r = await fetch(PLAN_RENTAL_URL + p, { headers: signHeaders(posApiSecret(), "GET", p, ""), signal: AbortSignal.timeout(5000) });
    const data = r.ok ? await r.json() : r.status === 404 ? { notFound: true } : { error: `HTTP ${r.status}` };
    if (r.ok || r.status === 404) entCache.set(slug, { at: Date.now(), data });
    return data;
  } catch (e) {
    // เว็บเช่าแพลนล่ม: ใช้ค่าเดิมที่ cache ไว้ (ถ้ามี) ร้านยังขายต่อได้
    return hit?.data ?? { error: String(e.message || e) };
  }
}

function page(title, inner) {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{font-family:system-ui,'Noto Sans Thai',sans-serif;background:#f1f5f9;margin:0;color:#0f172a}
main{max-width:720px;margin:40px auto;padding:0 16px}.card{background:#fff;border-radius:20px;padding:24px;box-shadow:0 1px 3px #0001;margin-bottom:16px}
.tag{display:inline-block;background:#fef3c7;color:#92400e;border-radius:8px;padding:2px 8px;font-size:12px;font-weight:700}
.ok{background:#d1fae5;color:#065f46}.bad{background:#ffe4e6;color:#9f1239}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.stat{background:#f8fafc;border-radius:14px;padding:14px;text-align:center}
.stat b{display:block;font-size:24px}a.btn{display:inline-block;background:#059669;color:#fff;border-radius:12px;padding:10px 16px;font-weight:700;text-decoration:none}
small{color:#64748b}</style></head><body><main>
<p class="tag">MOCK POS · แอปจำลองสำหรับทดสอบ ไม่ใช่ POS จริง</p>${inner}</main></body></html>`;
}
const html = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(body);
};

async function shop(req, res, url, slug) {
  if (url.pathname === "/auth/callback") {
    const c = verifyHandoff(url.searchParams.get("token"), slug);
    if (typeof c === "string") {
      save();
      return html(res, 401, page("เข้าร้านไม่สำเร็จ", `<div class="card"><h1>ลิงก์เข้าร้านใช้ไม่ได้</h1><p>${esc(c)}</p><small>กลับไปกด “เข้าร้าน” ที่เว็บเช่าแพลนอีกครั้ง</small></div>`));
    }
    const sid = crypto.randomBytes(24).toString("base64url");
    db.sessions[sid] = { slug, email: c.email, name: c.name, tenantId: c.tenantId, exp: Math.floor(Date.now() / 1000) + 12 * 3600 };
    save();
    res.writeHead(302, { location: "/", "set-cookie": `mp_session=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200` });
    return res.end();
  }
  if (url.pathname === "/logout") {
    const sid = cookies(req).mp_session;
    if (sid) delete db.sessions[sid];
    save();
    res.writeHead(302, { location: "/", "set-cookie": "mp_session=; Path=/; Max-Age=0" });
    return res.end();
  }
  if (url.pathname !== "/") return html(res, 404, page("ไม่พบหน้า", `<div class="card">ไม่พบหน้า</div>`));

  const ent = await entitlement(slug, url.searchParams.has("refresh"));
  const t = Object.values(db.tenants).find((x) => x.slug === slug);
  if (ent.notFound || !t)
    return html(res, 404, page("ไม่พบร้าน", `<div class="card"><h1>ไม่พบร้าน “${esc(slug)}”</h1><small>ร้านยังไม่ถูกสร้างในระบบ POS</small></div>`));
  const sess = db.sessions[cookies(req).mp_session];
  const loggedIn = sess && sess.slug === slug && sess.exp > Date.now() / 1000;
  const manage = ent.manageUrl || `${PLAN_RENTAL_URL}/account`;
  if (!loggedIn)
    return html(res, 401, page(t.name, `<div class="card"><h1>${esc(t.name)}</h1><p>กรุณาเข้าร้านจากเว็บเช่าแพลน (หน้า “ร้านของฉัน”)</p><a class="btn" href="${esc(manage)}">ไปหน้าร้านของฉัน</a></div>`));
  const active = ent.error ? t.status === "active" : ent.active && t.status === "active";
  if (!active)
    return html(res, 403, page(t.name, `<div class="card"><span class="tag bad">ร้านถูกระงับ</span><h1>${esc(t.name)}</h1>
<p>ร้านนี้ใช้งานไม่ได้ชั่วคราว (สถานะ ${esc(ent.status || t.status)})</p><a class="btn" href="${esc(manage)}">จัดการแพ็กเกจ</a></div>`));
  const b = t.branches[0];
  return html(res, 200, page(t.name, `<div class="card"><span class="tag ok">ใช้งานได้</span>
<h1 style="margin:8px 0 0">${esc(t.name)}</h1><p style="margin:4px 0 0">สาขาที่ ${b.no} · ${esc(b.name)}</p>
<small>แพ็กเกจ ${esc(ent.planName || t.plan.name)} · ใช้ได้ถึง ${esc(ent.currentPeriodEnd ? new Date(ent.currentPeriodEnd).toLocaleDateString("th-TH") : "-")} · ผู้ใช้: ${esc(sess.name)} (${esc(sess.email)})</small>
${ent.status === "past_due" ? '<p class="tag">ค้างชำระ กรุณาต่ออายุ</p>' : ""}${ent.error ? `<p class="tag">ติดต่อเว็บเช่าแพลนไม่ได้ ใช้ข้อมูลล่าสุดที่จำไว้ (${esc(ent.error)})</p>` : ""}</div>
<div class="card grid"><div class="stat"><b>${t.branches.length}</b>สาขา</div><div class="stat"><b>${t.products.length}</b>สินค้า</div><div class="stat"><b>${t.users.length}</b>ผู้ใช้</div></div>
<div class="card"><p>ร้านเปล่า พร้อมเริ่มเพิ่มสินค้า (ในแอป POS จริง)</p><a href="${esc(manage)}">จัดการแพ็กเกจ</a> · <a href="/logout">ออกจากระบบ</a></div>`));
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname.startsWith("/internal/v1/")) return await internal(req, res, url);
    if (url.pathname === "/__mock/state") {
      // ดูข้อมูลทั้งหมด (ใช้ตอนทดสอบเท่านั้น เปิดให้เฉพาะจากเครื่องตัวเอง)
      const ip = req.socket.remoteAddress || "";
      if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)) return json(res, 403, { error: "local only" });
      return json(res, 200, { tenants: db.tenants });
    }
    const slug = slugFromHost(req);
    if (slug) return await shop(req, res, url, slug);
    return html(res, 200, page("Mock POS", `<div class="card"><h1>Mock POS</h1><p>เปิดร้านที่ http://&lt;slug&gt;.localhost:${PORT}/</p><p>ร้านในระบบ: ${Object.keys(db.tenants).length}</p></div>`));
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: "internal error" });
  }
});

server.listen(PORT, () => {
  console.log(`Mock POS พร้อมที่ http://127.0.0.1:${PORT}  (หน้าร้าน: http://<slug>.localhost:${PORT})`);
  console.log(`ถามสิทธิ์ร้านจาก ${PLAN_RENTAL_URL} · ข้อมูลเก็บที่ ${DATA_FILE}`);
});
