/**
 * Muhasaba's small backend on Cloudflare: Google sign-in and syncing your days between devices.
 * Everything else (the app itself) is static files served from ./out.
 *
 * Sign-in uses Google Identity Services: the browser gets a signed ID token from Google and sends it here;
 * we check Google's signature, then keep a session (a random token in an HttpOnly cookie, stored hashed).
 * No client secret and no access to anything in your Google account: only your name, email and picture.
 */

interface D1Result<T> { results: T[] }
interface D1Stmt { bind(...v: unknown[]): D1Stmt; first<T = Record<string, unknown>>(): Promise<T | null>; all<T = Record<string, unknown>>(): Promise<D1Result<T>>; run(): Promise<unknown> }
interface D1 { prepare(sql: string): D1Stmt; batch(s: D1Stmt[]): Promise<unknown[]>; exec(sql: string): Promise<unknown> }
interface Env { ASSETS: { fetch(r: Request): Promise<Response> }; DB: D1; GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET?: string }

import { DRIVE_SCOPE, driveStatus, exchangeCode, GS_SCHEMA, handleGs, seal } from "./gs";

const COOKIE = "mh_s";
const YEAR = 365 * 24 * 3600;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT, name TEXT, picture TEXT, created INTEGER, seen INTEGER);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user TEXT NOT NULL, created INTEGER, expires INTEGER);
CREATE TABLE IF NOT EXISTS days (user TEXT NOT NULL, k TEXT NOT NULL, json TEXT NOT NULL, u INTEGER NOT NULL, size INTEGER NOT NULL, srv INTEGER NOT NULL, dev TEXT, PRIMARY KEY (user, k));
CREATE INDEX IF NOT EXISTS days_srv ON days (user, srv);
CREATE TABLE IF NOT EXISTS meta (user TEXT NOT NULL, key TEXT NOT NULL, json TEXT NOT NULL, u INTEGER NOT NULL, size INTEGER NOT NULL, srv INTEGER NOT NULL, dev TEXT, PRIMARY KEY (user, key));
`;
let ready: Promise<unknown> | null = null;
const ensure = (env: Env) => (ready ??= env.DB.exec((SCHEMA + GS_SCHEMA).trim().split("\n").filter(Boolean).join("\n")).catch((e) => { ready = null; throw e; }));

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

/** Google's public keys (cached for an hour). */
async function googleKeys(): Promise<{ keys: (JsonWebKey & { kid: string })[] }> {
  const url = "https://www.googleapis.com/oauth2/v3/certs";
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(url);
  if (hit) return hit.json();
  const r = await fetch(url);
  const body = await r.text();
  await cache.put(url, new Response(body, { headers: { "cache-control": "max-age=3600", "content-type": "application/json" } }));
  return JSON.parse(body);
}

interface GoogleClaims { iss: string; aud: string; sub: string; exp: number; email?: string; email_verified?: boolean; name?: string; picture?: string }

/** Checks an ID token from Google: signature, issuer, audience (our app) and expiry. */
async function verifyIdToken(token: string, clientId: string): Promise<GoogleClaims> {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) throw new Error("bad token");
  const header = JSON.parse(new TextDecoder().decode(b64url(h)));
  const { keys } = await googleKeys();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk || header.alg !== "RS256") throw new Error("unknown key");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error("bad signature");
  const c = JSON.parse(new TextDecoder().decode(b64url(p))) as GoogleClaims;
  if (c.iss !== "accounts.google.com" && c.iss !== "https://accounts.google.com") throw new Error("bad issuer");
  if (c.aud !== clientId) throw new Error("bad audience");
  if (c.exp * 1000 < Date.now()) throw new Error("expired");
  if (!c.sub || c.email_verified === false) throw new Error("unverified");
  return c;
}

function cookieOf(req: Request) {
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
  return m ? m[1] : null;
}

async function userOf(req: Request, env: Env) {
  const t = cookieOf(req);
  if (!t) return null;
  const row = await env.DB.prepare("SELECT u.id, u.email, u.name, u.picture, s.expires FROM sessions s JOIN users u ON u.id = s.user WHERE s.hash = ?")
    .bind(await sha256(t)).first<{ id: string; email: string; name: string; picture: string; expires: number }>();
  if (!row || row.expires < Date.now()) return null;
  return row;
}

const pub = (u: { id: string; email: string; name: string; picture: string }) => ({ id: u.id, email: u.email, name: u.name, picture: u.picture });

interface SyncIn { device?: string; since?: number; days?: Record<string, { json: string; u: number }>; meta?: Record<string, { json: string; u: number }> }

async function sync(env: Env, user: string, body: SyncIn) {
  const now = Date.now();
  const dev = String(body.device || "").slice(0, 40);
  const since = Number(body.since) || 0;
  const days = body.days ?? {}, meta = body.meta ?? {};
  const keys = Object.keys(days).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).slice(0, 2000);
  const mkeys = Object.keys(meta).filter((k) => /^[a-z]{1,20}$/.test(k)).slice(0, 10);
  // Which incoming copies are newer than what we have (or, with the same time, richer)?
  const stored = new Map<string, { u: number; size: number }>();
  for (let i = 0; i < keys.length; i += 90) {
    const part = keys.slice(i, i + 90);
    const rows = await env.DB.prepare(`SELECT k, u, size FROM days WHERE user = ? AND k IN (${part.map(() => "?").join(",")})`).bind(user, ...part).all<{ k: string; u: number; size: number }>();
    for (const r of rows.results) stored.set(r.k, r);
  }
  const writes: D1Stmt[] = [];
  const accepted: string[] = [];
  for (const k of keys) {
    const d = days[k];
    if (typeof d?.json !== "string" || d.json.length > 400_000) continue;
    const u = Number(d.u) || 0, size = d.json.length, s = stored.get(k);
    if (s && !(u > s.u || (u === s.u && size > s.size))) continue;
    accepted.push(k);
    writes.push(env.DB.prepare("INSERT OR REPLACE INTO days (user, k, json, u, size, srv, dev) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(user, k, d.json, u, size, now, dev));
  }
  for (const k of mkeys) {
    const m = meta[k];
    if (typeof m?.json !== "string" || m.json.length > 200_000) continue;
    const u = Number(m.u) || 0, size = m.json.length;
    const s = await env.DB.prepare("SELECT u, size FROM meta WHERE user = ? AND key = ?").bind(user, k).first<{ u: number; size: number }>();
    if (s && !(u > s.u || (u === s.u && size > s.size))) continue;
    writes.push(env.DB.prepare("INSERT OR REPLACE INTO meta (user, key, json, u, size, srv, dev) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(user, k, m.json, u, size, now, dev));
  }
  for (let i = 0; i < writes.length; i += 50) await env.DB.batch(writes.slice(i, i + 50));
  // Everything changed since this device last asked (by another device, or that we just refused because ours was newer).
  const rejected = keys.filter((k) => !accepted.includes(k) && days[k]);
  const outDays = await env.DB.prepare("SELECT k, json, u FROM days WHERE user = ? AND srv > ? AND (dev IS NULL OR dev != ?)").bind(user, since, dev).all<{ k: string; json: string; u: number }>();
  const extra = rejected.length
    ? (await env.DB.prepare(`SELECT k, json, u FROM days WHERE user = ? AND k IN (${rejected.slice(0, 90).map(() => "?").join(",")})`).bind(user, ...rejected.slice(0, 90)).all<{ k: string; json: string; u: number }>()).results
    : [];
  const outMeta = await env.DB.prepare("SELECT key, json, u FROM meta WHERE user = ? AND (srv > ? AND (dev IS NULL OR dev != ?))").bind(user, since, dev).all<{ key: string; json: string; u: number }>();
  const dd: Record<string, { json: string; u: number }> = {};
  for (const r of [...outDays.results, ...extra]) dd[r.k] = { json: r.json, u: r.u };
  const mm: Record<string, { json: string; u: number }> = {};
  for (const r of outMeta.results) mm[r.key] = { json: r.json, u: r.u };
  // A refused meta copy (ours was older) must come back too.
  for (const k of mkeys) if (!mm[k]) {
    const r = await env.DB.prepare("SELECT json, u, dev FROM meta WHERE user = ? AND key = ?").bind(user, k).first<{ json: string; u: number; dev: string }>();
    if (r && r.json !== meta[k].json) mm[k] = { json: r.json, u: r.u };
  }
  return { ok: true, now, accepted: accepted.length, days: dd, meta: mm };
}

async function api(req: Request, env: Env, path: string): Promise<Response> {
  await ensure(env);
  const method = req.method;
  // Writes need our own header: a form or image on another site can't send it. /api/gs takes the Apps Script
  // style plain-text request instead; the session cookie is SameSite=Lax, so other sites can't send it there either.
  if (method !== "GET" && path !== "/api/gs" && req.headers.get("x-muhasaba") !== "1") return json({ ok: false, error: "forbidden" }, 403);

  if (path === "/api/config") return json({ ok: true, clientId: env.GOOGLE_CLIENT_ID || "", driveReady: !!env.GOOGLE_CLIENT_SECRET });

  if (path === "/api/auth/google" && method === "POST") {
    const { credential } = (await req.json().catch(() => ({}))) as { credential?: string };
    if (!credential) return json({ ok: false, error: "missing credential" }, 400);
    let c: GoogleClaims;
    try { c = await verifyIdToken(credential, env.GOOGLE_CLIENT_ID); } catch (e) { return json({ ok: false, error: `Google sign-in failed (${(e as Error).message})` }, 401); }
    const now = Date.now();
    await env.DB.prepare("INSERT INTO users (id, email, name, picture, created, seen) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture, seen = excluded.seen")
      .bind(c.sub, c.email ?? "", c.name ?? "", c.picture ?? "", now, now).run();
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    const token = hex(raw.buffer);
    await env.DB.prepare("INSERT INTO sessions (hash, user, created, expires) VALUES (?, ?, ?, ?)").bind(await sha256(token), c.sub, now, now + YEAR * 1000).run();
    return json({ ok: true, user: { id: c.sub, email: c.email, name: c.name, picture: c.picture } }, 200,
      { "set-cookie": `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${YEAR}` });
  }

  const user = await userOf(req, env);
  if (path === "/api/me") return user ? json({ ok: true, user: pub(user) }) : json({ ok: false, user: null }, 401);
  if (path === "/api/auth/logout" && method === "POST") {
    const t = cookieOf(req);
    if (t) await env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(await sha256(t)).run();
    return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
  }
  if (!user) return json({ ok: false, error: "signed out" }, 401);

  const origin = new URL(req.url).origin;
  const redirect = `${origin}/api/auth/drive/callback`;
  if (path === "/api/auth/drive/start") {
    if (!env.GOOGLE_CLIENT_SECRET) return Response.redirect(`${origin}/?drive=error&why=setup`, 302);
    const raw = new Uint8Array(24);
    crypto.getRandomValues(raw);
    const state = hex(raw.buffer);
    await env.DB.prepare("INSERT INTO oauth_states (state, user, created) VALUES (?, ?, ?)").bind(state, user.id, Date.now()).run();
    const q = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: "code", scope: `openid email ${DRIVE_SCOPE}`,
      access_type: "offline", prompt: "consent", include_granted_scopes: "true", state, login_hint: user.email || "" });
    return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`, 302);
  }
  if (path === "/api/auth/drive/callback") {
    const u = new URL(req.url);
    const st = await env.DB.prepare("SELECT user, created FROM oauth_states WHERE state = ?").bind(u.searchParams.get("state") || "").first<{ user: string; created: number }>();
    await env.DB.prepare("DELETE FROM oauth_states WHERE state = ? OR created < ?").bind(u.searchParams.get("state") || "", Date.now() - 3600_000).run();
    if (!st || st.user !== user.id) return Response.redirect(`${origin}/?drive=error&why=state`, 302);
    const code = u.searchParams.get("code");
    if (!code) return Response.redirect(`${origin}/?drive=error&why=${encodeURIComponent(u.searchParams.get("error") || "denied")}`, 302);
    try {
      const t = await exchangeCode(env, code, redirect);
      if (!(t.scope || "").includes(DRIVE_SCOPE)) return Response.redirect(`${origin}/?drive=error&why=scope`, 302);
      if (!t.refresh_token) return Response.redirect(`${origin}/?drive=error&why=refresh`, 302);
      await env.DB.prepare("INSERT INTO google (user, refresh, access, access_exp, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user) DO UPDATE SET refresh = excluded.refresh, access = excluded.access, access_exp = excluded.access_exp")
        .bind(user.id, await seal(env, t.refresh_token), t.access_token, Date.now() + (t.expires_in ?? 3600) * 1000, Date.now()).run();
    } catch (e) {
      return Response.redirect(`${origin}/?drive=error&why=${encodeURIComponent((e as Error).message.slice(0, 80))}`, 302);
    }
    return Response.redirect(`${origin}/?drive=ok`, 302);
  }
  if (path === "/api/drive/status") return json({ ok: true, ...(await driveStatus(env, user.id)) });
  if (path === "/api/drive" && method === "DELETE") {
    await env.DB.prepare("DELETE FROM google WHERE user = ?").bind(user.id).run();
    return json({ ok: true });
  }
  if (path === "/api/gs" && method === "POST") {
    let body: Record<string, unknown>;
    try { body = JSON.parse(await req.text()); } catch { return json({ ok: false, error: "Bad request" }); }
    try { return json(await handleGs(env, user.id, body)); } catch (e) { return json({ ok: false, error: String((e as Error).message || e) }); }
  }
  if (path === "/api/sync" && method === "POST") {
    const body = (await req.json().catch(() => null)) as SyncIn | null;
    if (!body) return json({ ok: false, error: "bad request" }, 400);
    return json(await sync(env, user.id, body));
  }
  if (path === "/api/account" && method === "DELETE") {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM days WHERE user = ?").bind(user.id),
      env.DB.prepare("DELETE FROM meta WHERE user = ?").bind(user.id),
      env.DB.prepare("DELETE FROM sessions WHERE user = ?").bind(user.id),
      env.DB.prepare("DELETE FROM google WHERE user = ?").bind(user.id),
      env.DB.prepare("DELETE FROM gdocs WHERE user = ?").bind(user.id),
      env.DB.prepare("DELETE FROM gmonths WHERE user = ?").bind(user.id),
      env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id),
    ]);
    return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
  }
  return json({ ok: false, error: "not found" }, 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.hostname === "www.muhaasaba.app") { url.hostname = "muhaasaba.app"; return Response.redirect(url.toString(), 301); }
    if (url.pathname.startsWith("/api/")) {
      try { return await api(req, env, url.pathname); } catch (e) { return json({ ok: false, error: String((e as Error).message || e) }, 500); }
    }
    return env.ASSETS.fetch(req);
  },
};
