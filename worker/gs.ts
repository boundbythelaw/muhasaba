/**
 * "Cloud sheet": for people who sign in with Google, the server does what the Apps Script does for Mohamed —
 * a Google Sheet, journal Docs and a Drive folder for photos and videos, all in *their* Drive.
 *
 * It answers the same requests the app already sends to an Apps Script (POST /api/gs with { rows }, { ping },
 * { photo }, { video }…), so the app's sync code is unchanged. Google access uses the "drive.file" permission:
 * Muhasaba can only see and edit the files it created itself.
 */

export interface D1Stmt { bind(...v: unknown[]): D1Stmt; first<T = Record<string, unknown>>(): Promise<T | null>; all<T = Record<string, unknown>>(): Promise<{ results: T[] }>; run(): Promise<unknown> }
export interface D1 { prepare(sql: string): D1Stmt; batch(s: D1Stmt[]): Promise<unknown[]>; exec(sql: string): Promise<unknown> }
export interface GEnv { DB: D1; GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET?: string }

export const GS_SCHEMA = `
CREATE TABLE IF NOT EXISTS google (user TEXT PRIMARY KEY, refresh TEXT NOT NULL, access TEXT, access_exp INTEGER, folder TEXT, sheet TEXT, sheet_gid INTEGER, photos TEXT, videos TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS oauth_states (state TEXT PRIMARY KEY, user TEXT NOT NULL, created INTEGER);
CREATE TABLE IF NOT EXISTS gdocs (user TEXT NOT NULL, date TEXT NOT NULL, doc TEXT, tab TEXT, hash TEXT, band TEXT, title TEXT, PRIMARY KEY (user, date));
CREATE TABLE IF NOT EXISTS gmonths (user TEXT NOT NULL, ym TEXT NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (user, ym));
CREATE TABLE IF NOT EXISTS gvideos (user TEXT NOT NULL, id TEXT NOT NULL, session TEXT, PRIMARY KEY (user, id));
`;

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const SCHEMA_V = 7;

/* ---------------- tokens (refresh tokens are encrypted with a key derived from the client secret) ---------------- */

async function aesKey(env: GEnv) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.GOOGLE_CLIENT_SECRET || ""), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("muhasaba-refresh"), info: new Uint8Array() }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function seal(env: GEnv, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), new TextEncoder().encode(text)));
  return `${b64(iv)}.${b64(ct)}`;
}
async function open(env: GEnv, sealed: string) {
  const [iv, ct] = sealed.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(env), unb64(ct)));
}

export async function exchangeCode(env: GEnv, code: string, redirect: string) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET || "", redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const j = (await r.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || `token ${r.status}`);
  return j;
}

interface GRow { refresh: string; access: string | null; access_exp: number | null; folder: string | null; sheet: string | null; sheet_gid: number | null; photos: string | null; videos: string | null }
export const googleOf = (env: GEnv, user: string) => env.DB.prepare("SELECT * FROM google WHERE user = ?").bind(user).first<GRow>();

async function token(env: GEnv, user: string, g: GRow): Promise<string> {
  if (g.access && (g.access_exp ?? 0) > Date.now() + 60_000) return g.access;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET || "", refresh_token: await open(env, g.refresh), grant_type: "refresh_token" }),
  });
  const j = (await r.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!j.access_token) {
    if (j.error === "invalid_grant") { await env.DB.prepare("DELETE FROM google WHERE user = ?").bind(user).run(); throw new Error("Google access was removed: reconnect your Google Drive in Record → Account."); }
    throw new Error(`Google token: ${j.error || r.status}`);
  }
  const exp = Date.now() + (j.expires_in ?? 3600) * 1000;
  await env.DB.prepare("UPDATE google SET access = ?, access_exp = ? WHERE user = ?").bind(j.access_token, exp, user).run();
  g.access = j.access_token; g.access_exp = exp;
  return j.access_token;
}

/** A Google API call with the user's token. */
async function gapi<T = Record<string, unknown>>(tok: string, url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { authorization: `Bearer ${tok}`, ...(init.headers as Record<string, string> | undefined) };
  let body = init.body;
  if (init.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(init.json); }
  const r = await fetch(url, { ...init, headers, body });
  if (!r.ok) throw new Error(`Google ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const t = await r.text();
  return (t ? JSON.parse(t) : {}) as T;
}

/* ---------------- the Log sheet ---------------- */

const COLUMNS: [string, string, number][] = [
  ["Date", "date", 110], ["Day", "day", 52], ["Score", "score", 64], ["Day type", "dayType", 124], ["Rules", "rules", 52],
  ["Salah /40", "salah", 76], ["Qur'an /30", "quran", 80], ["Productive /20", "work", 84], ["Walk /10", "walk", 70],
  ["Subh", "subh", 112], ["Dhuhr", "dhuhr", 112], ["Asr", "asr", 112], ["Maghrib", "maghrib", 112], ["Isha", "isha", 112],
  ["Why late / missed", "reasons", 220], ["Khushūʿ %", "khushu", 70], ["Khushūʿ notes", "khushuNote", 260], ["Excused", "excused", 66],
  ["Pages memorised", "pages", 84], ["Portion", "portion", 82], ["Minutes", "minutes", 70], ["Difficulty", "difficulty", 84], ["Page feel", "pageFeel", 170],
  ["Music day before", "music", 90], ["Preview", "preview", 66], ["1 juz", "juz", 56], ["Mulk (Subh)", "mulkSubh", 84], ["Mulk (Maghrib)", "mulkMaghrib", 100],
  ["Revised pages", "revised", 70], ["Revision", "revRanges", 120], ["Tathbīt", "tathbit", 130], ["Hours", "hours", 60], ["Topics", "topics", 200],
  ["What was productive", "note", 280], ["Steps", "steps", 76], ["Workout", "workout", 150], ["Slept", "slept", 62], ["Woke", "woke", 62],
  ["Sleep (h)", "sleepH", 66], ["Phone", "phone", 70], ["Energy", "energy", 62], ["Mood", "mood", 58], ["Slipped", "slip", 66], ["Tawbah", "tawbah", 66],
  ["Check-in ✓", "checkin", 76], ["Self-control", "sc", 150], ["Bonus ✦", "bonus", 70], ["Bonus deeds", "bonusList", 220], ["Ṣalawāt", "salawat", 70],
  ["Tasbīḥ", "tasbih", 70], ["Journal", "journal", 96], ["The day in a line", "summary", 300], ["Last update", "updated", 140],
];
const NCOL = COLUMNS.length;
const col = (k: string) => COLUMNS.findIndex((c) => c[1] === k);
const VERDICT: Record<string, { label: string; fill: string; ink: string; row?: string }> = {
  green: { label: "Green day", fill: "#D7F2E4", ink: "#146C4B" }, yellow: { label: "Yellow day", fill: "#FFF0C7", ink: "#8A5A00" },
  red: { label: "Red day", fill: "#FBDCD5", ink: "#A3341F" }, black: { label: "Black day", fill: "#2B2A36", ink: "#FFFFFF", row: "#DEDCE6" },
};
const bandOf = (s: unknown) => { const n = Number(s); return s === "" || s == null || isNaN(n) ? "" : n >= 90 ? "green" : n >= 70 ? "yellow" : n >= 50 ? "red" : "black"; };
const colLetter = (n: number) => { let s = ""; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const rgb = (hex: string) => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 });

async function makeFolder(tok: string, name: string, parent?: string) {
  const f = await gapi<{ id: string }>(tok, "https://www.googleapis.com/drive/v3/files?fields=id", { method: "POST", json: { name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) } });
  return f.id;
}
async function moveTo(tok: string, id: string, folder: string) {
  await gapi(tok, `https://www.googleapis.com/drive/v3/files/${id}?addParents=${folder}&fields=id`, { method: "PATCH", json: {} });
}
async function alive(tok: string, id: string | null) {
  if (!id) return false;
  try { const f = await gapi<{ trashed?: boolean }>(tok, `https://www.googleapis.com/drive/v3/files/${id}?fields=id,trashed`); return !f.trashed; } catch { return false; }
}

/** The user's Muhasaba folder and sheet (created the first time, or again if they were deleted). */
async function ensureFiles(env: GEnv, user: string, g: GRow, tok: string) {
  let changed = false;
  if (!(await alive(tok, g.folder))) { g.folder = await makeFolder(tok, "Muhasaba"); g.photos = null; g.videos = null; changed = true; }
  if (!(await alive(tok, g.sheet))) {
    const ss = await gapi<{ spreadsheetId: string; sheets: { properties: { sheetId: number } }[] }>(tok, "https://sheets.googleapis.com/v4/spreadsheets", {
      method: "POST", json: { properties: { title: "Muhasaba" }, sheets: [{ properties: { title: "Log", gridProperties: { rowCount: 2000, columnCount: NCOL, frozenRowCount: 1, frozenColumnCount: 4 } } }] },
    });
    g.sheet = ss.spreadsheetId; g.sheet_gid = ss.sheets[0].properties.sheetId;
    await moveTo(tok, g.sheet, g.folder!);
    await formatLog(tok, g.sheet, g.sheet_gid);
    changed = true;
  }
  if (changed) await env.DB.prepare("UPDATE google SET folder = ?, sheet = ?, sheet_gid = ?, photos = ?, videos = ? WHERE user = ?").bind(g.folder, g.sheet, g.sheet_gid, g.photos, g.videos, user).run();
}

async function formatLog(tok: string, id: string, gid: number) {
  const body = (k: string) => ({ sheetId: gid, startRowIndex: 1, endRowIndex: 2000, startColumnIndex: col(k), endColumnIndex: col(k) + 1 });
  const all = { sheetId: gid, startRowIndex: 1, endRowIndex: 2000, startColumnIndex: 0, endColumnIndex: NCOL };
  const prayers = { sheetId: gid, startRowIndex: 1, endRowIndex: 2000, startColumnIndex: col("subh"), endColumnIndex: col("isha") + 1 };
  const dt = `$${colLetter(col("dayType"))}2`;
  const reqs: unknown[] = [
    { updateCells: { range: { sheetId: gid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: NCOL }, fields: "userEnteredValue,userEnteredFormat",
      rows: [{ values: COLUMNS.map(([h]) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { backgroundColor: rgb("#1B1F4B"), textFormat: { bold: true, foregroundColor: rgb("#FFFFFF") }, wrapStrategy: "WRAP", verticalAlignment: "MIDDLE" } })) }] } },
    { updateDimensionProperties: { range: { sheetId: gid, dimension: "ROWS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: 40 }, fields: "pixelSize" } },
    ...COLUMNS.map(([, , w], i) => ({ updateDimensionProperties: { range: { sheetId: gid, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 }, properties: { pixelSize: w }, fields: "pixelSize" } })),
    { repeatCell: { range: all, cell: { userEnteredFormat: { verticalAlignment: "TOP" } }, fields: "userEnteredFormat.verticalAlignment" } },
    ...["score", "salah", "quran", "work", "walk", "bonus"].map((k) => ({ repeatCell: { range: body(k), cell: { userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: "0.#" }, horizontalAlignment: "CENTER", textFormat: { bold: k === "score" } } }, fields: "userEnteredFormat(numberFormat,horizontalAlignment,textFormat.bold)" } })),
    { repeatCell: { range: body("steps"), cell: { userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: "#,##0" } } }, fields: "userEnteredFormat.numberFormat" } },
    ...["note", "summary", "topics", "bonusList", "reasons", "khushuNote", "workout"].map((k) => ({ repeatCell: { range: body(k), cell: { userEnteredFormat: { wrapStrategy: "WRAP" } }, fields: "userEnteredFormat.wrapStrategy" } })),
    { repeatCell: { range: body("dayType"), cell: { userEnteredFormat: { horizontalAlignment: "CENTER", textFormat: { bold: true } } }, fields: "userEnteredFormat(horizontalAlignment,textFormat.bold)" } },
    ...Object.values(VERDICT).flatMap((v, i) => [
      { addConditionalFormatRule: { index: i * 2, rule: { ranges: [body("dayType")], booleanRule: { condition: { type: "TEXT_EQ", values: [{ userEnteredValue: v.label }] }, format: { backgroundColor: rgb(v.fill), textFormat: { foregroundColor: rgb(v.ink) } } } } } },
      { addConditionalFormatRule: { index: i * 2 + 1, rule: { ranges: [all], booleanRule: { condition: { type: "CUSTOM_FORMULA", values: [{ userEnteredValue: `=${dt}="${v.label}"` }] }, format: { backgroundColor: rgb(v.row || v.fill) } } } } },
    ]),
    ...[["Before takbīr", "#DDF3EA", "#1E8A63"], ["Mosque (late)", "#FFF1D6", "#8A5A00"], ["No mosque", "#FBE3DD", "#C2452D"], ["Excused", "#E3F0FF", "#285A9E"]].map(([t, bg, fg]) => (
      { addConditionalFormatRule: { index: 0, rule: { ranges: [prayers], booleanRule: { condition: { type: "TEXT_EQ", values: [{ userEnteredValue: t }] }, format: { backgroundColor: rgb(bg), textFormat: { foregroundColor: rgb(fg) } } } } } })),
  ];
  await gapi(tok, `https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`, { method: "POST", json: { requests: reqs } });
}

type Row = Record<string, unknown> & { date: string; journal?: { t: string; text: string }[]; shukr?: string };

function toValues(r: Row, docLink: string, summary: string) {
  const now = new Date().toISOString().slice(0, 16).replace("T", " ");
  return COLUMNS.map(([, k]) => {
    if (k === "updated") return now;
    if (k === "dayType") { const b = bandOf(r.score); return b ? VERDICT[b].label : ""; }
    if (k === "date") return `'${r.date}`; // kept as text, so it reads back the same in any locale
    if (k === "journal") return docLink;
    if (k === "summary") return summary;
    const v = r[k];
    if (typeof v === "boolean") return v ? "✓" : "";
    if (v == null) return "";
    if (typeof v === "object") return JSON.stringify(v);
    return v as string | number;
  });
}

async function upsertRows(tok: string, g: GRow, rows: Row[], links: Record<string, { url: string; summary: string }>) {
  const valid = rows.filter((r) => r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.date)));
  if (!valid.length) return 0;
  const id = g.sheet!;
  const got = await gapi<{ values?: string[][] }>(tok, `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/Log!A2:A2000?valueRenderOption=FORMATTED_VALUE`);
  const index: Record<string, number> = {};
  (got.values ?? []).forEach((v, i) => { if (v[0]) index[v[0]] = i + 2; });
  let last = (got.values ?? []).length + 1;
  const data: { range: string; values: (string | number)[][] }[] = [];
  for (const r of valid) {
    const l = links[r.date];
    const link = l?.url ?? "";
    const vals = toValues(r, link, l?.summary ?? "");
    const at = index[r.date] ?? (index[r.date] = ++last);
    data.push({ range: `Log!A${at}:${colLetter(NCOL - 1)}${at}`, values: [vals] });
  }
  await gapi(tok, `https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchUpdate`, { method: "POST", json: { valueInputOption: "USER_ENTERED", data } });
  // Dates typed as text stay text ('2026-12-07'), so sorting is plain; keep the log in date order.
  await gapi(tok, `https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`, { method: "POST", json: { requests: [{ sortRange: { range: { sheetId: g.sheet_gid, startRowIndex: 1, endRowIndex: last, startColumnIndex: 0, endColumnIndex: NCOL }, sortSpecs: [{ dimensionIndex: 0, sortOrder: "ASCENDING" }] } }] } });
  return valid.length;
}

/* ---------------- journal Docs: one Doc per month, a tab per day ---------------- */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const DOT: Record<string, string> = { green: "🟢", yellow: "🟡", red: "🔴", black: "⚫" };

async function sha(s: string) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join(""); }

async function monthDoc(env: GEnv, user: string, tok: string, g: GRow, ym: string, fr: boolean) {
  const hit = await env.DB.prepare("SELECT doc FROM gmonths WHERE user = ? AND ym = ?").bind(user, ym).first<{ doc: string }>();
  if (hit && (await alive(tok, hit.doc))) return hit.doc;
  const [y, m] = ym.split("-").map(Number);
  const title = `Muhasaba · ${(fr ? MONTHS_FR : MONTHS)[m - 1]} ${y}`;
  const d = await gapi<{ documentId: string }>(tok, "https://docs.googleapis.com/v1/documents", { method: "POST", json: { title } });
  await moveTo(tok, d.documentId, g.folder!);
  await env.DB.prepare("INSERT OR REPLACE INTO gmonths (user, ym, doc) VALUES (?, ?, ?)").bind(user, ym, d.documentId).run();
  await env.DB.prepare("DELETE FROM gdocs WHERE user = ? AND date LIKE ?").bind(user, `${ym}-%`).run();
  return d.documentId;
}

interface DocTab { tabProperties: { tabId: string; title: string; index: number }; documentTab?: { body?: { content?: { endIndex?: number }[] } }; childTabs?: DocTab[] }

/** Writes (or rewrites) the day's tab with the journal as you wrote it — no AI here unless you add your own key. */
async function writeDay(env: GEnv, user: string, tok: string, g: GRow, r: Row, fr: boolean) {
  const entries = (Array.isArray(r.journal) ? r.journal : []).filter((e) => e && String(e.text || "").trim());
  const shukr = String(r.shukr || "").trim();
  const band = bandOf(r.score);
  const old = await env.DB.prepare("SELECT doc, tab, hash FROM gdocs WHERE user = ? AND date = ?").bind(user, r.date).first<{ doc: string; tab: string; hash: string }>();
  if (!entries.length && !shukr) return old ? { url: `https://docs.google.com/document/d/${old.doc}/edit?tab=${old.tab}`, summary: "" } : null;
  const hash = await sha(JSON.stringify([entries, shukr, band, r.score]));
  const summary = entries[0] ? String(entries[0].text).split("\n")[0].slice(0, 160) : "";
  if (old && old.hash === hash && (await alive(tok, old.doc))) return { url: `https://docs.google.com/document/d/${old.doc}/edit?tab=${old.tab}`, summary };
  const doc = await monthDoc(env, user, tok, g, r.date.slice(0, 7), fr);
  const [y, m, d] = r.date.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const WD = fr ? ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const title = `${WD[wd]} ${d}${band ? ` ${DOT[band]}` : ""}${r.score != null && r.score !== "" ? ` ${Math.round(Number(r.score))}` : ""}`.slice(0, 50);
  const full = await gapi<{ tabs: DocTab[] }>(tok, `https://docs.googleapis.com/v1/documents/${doc}?includeTabsContent=true&fields=tabs(tabProperties,documentTab(body(content(endIndex))))`);
  let tabId = old?.doc === doc ? old.tab : "";
  let tab = tabId ? full.tabs.find((t) => t.tabProperties.tabId === tabId) : undefined;
  const reqs: unknown[] = [];
  if (!tab) {
    // Tabs in date order: the first tab of a new Doc is reused for the first day.
    const blank = full.tabs.length === 1 && !(await env.DB.prepare("SELECT 1 FROM gdocs WHERE user = ? AND doc = ?").bind(user, doc).first());
    if (blank) { tab = full.tabs[0]; tabId = tab.tabProperties.tabId; }
    else {
      const rows = await env.DB.prepare("SELECT date FROM gdocs WHERE user = ? AND doc = ? ORDER BY date").bind(user, doc).all<{ date: string }>();
      const index = rows.results.filter((x) => x.date < r.date).length;
      const res = await gapi<{ replies: { addDocumentTab?: { tabProperties: { tabId: string } } }[] }>(tok, `https://docs.googleapis.com/v1/documents/${doc}:batchUpdate`, { method: "POST", json: { requests: [{ addDocumentTab: { tabProperties: { title, index } } }] } });
      tabId = res.replies[0].addDocumentTab!.tabProperties.tabId;
    }
  }
  const end = tab?.documentTab?.body?.content?.slice(-1)[0]?.endIndex ?? 2;
  if (end > 2) reqs.push({ deleteContentRange: { range: { tabId, startIndex: 1, endIndex: end - 1 } } });
  reqs.push({ updateDocumentTabProperties: { tabProperties: { tabId, title }, fields: "title" } });
  // Build the text, then style the lines.
  const long = `${fr ? ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"][wd] : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][wd]} ${d} ${(fr ? MONTHS_FR : MONTHS)[m - 1]} ${y}`;
  const parts: { text: string; style?: string; bold?: boolean; color?: string }[] = [];
  parts.push({ text: `${long}\n`, style: "HEADING_1" });
  if (r.hijri) parts.push({ text: `${r.hijri}\n`, color: "#8A86A6" });
  if (r.score != null && r.score !== "") parts.push({ text: `${band ? DOT[band] + " " : ""}${Math.round(Number(r.score))}/100 · Salah ${r.salah ?? "–"}/40 · Qur'an ${r.quran ?? "–"}/30 · ${fr ? "Productif" : "Productive"} ${r.work ?? "–"}/20 · ${fr ? "Marche" : "Walk"} ${r.walk ?? "–"}/10\n`, bold: true });
  if (r.bonusList) parts.push({ text: `✦ ${r.bonusList}\n`, color: "#B97A12" });
  parts.push({ text: "\n" });
  for (const e of entries) { parts.push({ text: `${e.t}  `, bold: true, color: "#5A3FD6" }); parts.push({ text: `${String(e.text).trim()}\n\n` }); }
  if (shukr) { parts.push({ text: `${fr ? "Gratitude" : "Gratitude"}\n`, style: "HEADING_3" }); parts.push({ text: `${shukr}\n` }); }
  const text = parts.map((p) => p.text).join("");
  reqs.push({ insertText: { location: { tabId, index: 1 }, text } });
  let at = 1;
  for (const p of parts) {
    const s = at, e = at + p.text.length;
    if (p.style) reqs.push({ updateParagraphStyle: { range: { tabId, startIndex: s, endIndex: e }, paragraphStyle: { namedStyleType: p.style }, fields: "namedStyleType" } });
    if (p.bold || p.color) reqs.push({ updateTextStyle: { range: { tabId, startIndex: s, endIndex: Math.max(s + 1, e - (p.text.endsWith("\n") ? 1 : 0)) }, textStyle: { ...(p.bold ? { bold: true } : {}), ...(p.color ? { foregroundColor: { color: { rgbColor: rgb(p.color) } } } : {}) }, fields: [p.bold ? "bold" : "", p.color ? "foregroundColor" : ""].filter(Boolean).join(",") } });
    at = e;
  }
  await gapi(tok, `https://docs.googleapis.com/v1/documents/${doc}:batchUpdate`, { method: "POST", json: { requests: reqs } });
  await env.DB.prepare("INSERT OR REPLACE INTO gdocs (user, date, doc, tab, hash, band, title) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(user, r.date, doc, tabId, hash, band, title).run();
  return { url: `https://docs.google.com/document/d/${doc}/edit?tab=${tabId}`, summary };
}

async function docInfo(env: GEnv, user: string, dates: string[]) {
  const out: Record<string, { url: string; verdict: string; title: string; summary: string; pending: boolean }> = {};
  for (const d of [...new Set(dates)].slice(0, 60)) {
    const r = await env.DB.prepare("SELECT doc, tab, band, title FROM gdocs WHERE user = ? AND date = ?").bind(user, d).first<{ doc: string; tab: string; band: string; title: string }>();
    if (r) out[d] = { url: `https://docs.google.com/document/d/${r.doc}/edit?tab=${r.tab}`, verdict: r.band || "", title: "", summary: "", pending: false };
  }
  return out;
}

/* ---------------- photos and videos ---------------- */

async function subFolder(env: GEnv, user: string, tok: string, g: GRow, kind: "photos" | "videos") {
  if (g[kind] && (await alive(tok, g[kind]))) return g[kind]!;
  const id = await makeFolder(tok, kind === "photos" ? "Photos" : "Videos", g.folder!);
  g[kind] = id;
  await env.DB.prepare(`UPDATE google SET ${kind} = ? WHERE user = ?`).bind(id, user).run();
  return id;
}

async function findByName(tok: string, folder: string, contains: string) {
  const q = encodeURIComponent(`'${folder}' in parents and name contains '${contains.replace(/'/g, "")}' and trashed = false`);
  const r = await gapi<{ files: { id: string }[] }>(tok, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`);
  return r.files[0]?.id ?? null;
}

async function savePhoto(env: GEnv, user: string, tok: string, g: GRow, p: { id: string; date: string; mime: string; data: string }) {
  if (!/^p[a-z0-9-]{4,40}$/.test(String(p.id)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(p.date))) throw new Error("Bad photo");
  const folder = await subFolder(env, user, tok, g, "photos");
  const name = `${p.date} · ${p.id}.${/png/.test(p.mime) ? "png" : "jpg"}`;
  const existing = await findByName(tok, folder, p.id);
  if (existing) return existing;
  const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
  const boundary = "muhasaba" + crypto.randomUUID();
  const meta = JSON.stringify({ name, parents: [folder], mimeType: p.mime || "image/jpeg" });
  const head = new TextEncoder().encode(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\ncontent-type: ${p.mime || "image/jpeg"}\r\n\r\n`);
  const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
  const f = await gapi<{ id: string }>(tok, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", { method: "POST", body, headers: { "content-type": `multipart/related; boundary=${boundary}` } });
  return f.id;
}

async function readPhoto(tok: string, id: string) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { authorization: `Bearer ${tok}` } });
  if (!r.ok) throw new Error(`Drive ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { data: btoa(s), mime: r.headers.get("content-type") || "image/jpeg" };
}

async function videoPart(env: GEnv, user: string, tok: string, g: GRow, v: { id: string; date: string; mime: string; total: number; origin?: string; direct?: boolean; future?: boolean }) {
  const id = String(v.id || ""), date = String(v.date || ""), total = Number(v.total), mime = String(v.mime || "video/mp4").split(";")[0];
  if (!/^p[a-z0-9]{4,24}$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^video\//.test(mime)) throw new Error("Bad video");
  if (!(total > 0) || total > 2048 * 1024 * 1024) throw new Error("Video too large (2 GB max).");
  const origin = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(String(v.origin || "")) ? String(v.origin) : "";
  if (!v.direct || !origin) return {}; // only the fast, direct upload is supported here
  const folder = await subFolder(env, user, tok, g, "videos");
  let row = await env.DB.prepare("SELECT session FROM gvideos WHERE user = ? AND id = ?").bind(user, id).first<{ session: string }>();
  if (!row) {
    const done = await findByName(tok, folder, id);
    if (done) return { drive: done };
    const name = `${date} · ${id}.${/webm/.test(mime) ? "webm" : /quicktime/.test(mime) ? "mov" : "mp4"}`;
    const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable", {
      method: "POST",
      headers: { authorization: `Bearer ${tok}`, "content-type": "application/json; charset=UTF-8", "x-upload-content-type": mime, "x-upload-content-length": String(total), origin },
      body: JSON.stringify({ name, parents: [folder], mimeType: mime }),
    });
    const loc = r.headers.get("location");
    if (!r.ok || !loc) throw new Error(`Drive refused the upload (${r.status})`);
    row = { session: loc };
    await env.DB.prepare("INSERT OR REPLACE INTO gvideos (user, id, session) VALUES (?, ?, ?)").bind(user, id, loc).run();
  }
  const r = await fetch(row.session, { method: "PUT", headers: { "content-range": `bytes */${total}` }, redirect: "manual" });
  if (r.status === 200 || r.status === 201) {
    await env.DB.prepare("DELETE FROM gvideos WHERE user = ? AND id = ?").bind(user, id).run();
    return { drive: ((await r.json()) as { id: string }).id };
  }
  if (r.status === 308) { const m = /bytes=0-(\d+)/.exec(r.headers.get("range") || ""); return { next: m ? Number(m[1]) + 1 : 0, session: row.session }; }
  if (r.status === 404 || r.status === 410) { await env.DB.prepare("DELETE FROM gvideos WHERE user = ? AND id = ?").bind(user, id).run(); return { next: 0, restart: true }; }
  throw new Error(`Drive upload error ${r.status}`);
}

/* ---------------- the endpoint ---------------- */

export async function handleGs(env: GEnv, user: string, body: Record<string, unknown>) {
  const g = await googleOf(env, user);
  if (!g) return { ok: false, error: "Connect your Google Drive first (Record → Account & sync)." };
  const tok = await token(env, user, g);
  const fr = (Array.isArray(body.rows) && (body.rows as Row[])[0]?.lang === "fr") || false;

  if (body.ping) {
    await ensureFiles(env, user, g, tok);
    const got = await gapi<{ values?: string[][] }>(tok, `https://sheets.googleapis.com/v4/spreadsheets/${g.sheet}/values/Log!A2:A2000`);
    return { ok: true, app: "muhasaba", sheet: "Muhasaba (your Google Drive)", days: (got.values ?? []).length, ai: "none", schema: SCHEMA_V };
  }
  if (body.photo) {
    await ensureFiles(env, user, g, tok);
    return { ok: true, drive: await savePhoto(env, user, tok, g, body.photo as { id: string; date: string; mime: string; data: string }) };
  }
  if (body.photoGet) return { ok: true, ...(await readPhoto(tok, String(body.photoGet))) };
  if (body.photoDelete) {
    await gapi(tok, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(String(body.photoDelete))}`, { method: "PATCH", json: { trashed: true } }).catch(() => null);
    return { ok: true };
  }
  if (body.mediaFind) {
    const m = body.mediaFind as { id: string; kind?: string };
    await ensureFiles(env, user, g, tok);
    const folder = await subFolder(env, user, tok, g, m.kind === "video" ? "videos" : "photos");
    const id = await findByName(tok, folder, String(m.id));
    return id ? { ok: true, drive: id } : { ok: true };
  }
  if (body.video) {
    await ensureFiles(env, user, g, tok);
    return { ok: true, ...(await videoPart(env, user, tok, g, body.video as Parameters<typeof videoPart>[4])) };
  }
  if (body.special) {
    await env.DB.prepare("INSERT OR REPLACE INTO meta (user, key, json, u, size, srv, dev) VALUES (?, 'special', ?, ?, 0, ?, 'server')").bind(user, JSON.stringify(body.special), Date.now(), Date.now()).run();
    return { ok: true };
  }
  if (Array.isArray(body.rows) || body.lookup || body.process) {
    await ensureFiles(env, user, g, tok);
    const rows = (Array.isArray(body.rows) ? body.rows : []) as Row[];
    const links: Record<string, { url: string; summary: string }> = {};
    const errors: string[] = [];
    for (const r of rows) {
      try { const l = await writeDay(env, user, tok, g, r, fr || r.lang === "fr"); if (l) links[r.date] = l; } catch (e) { errors.push(`${r.date}: ${(e as Error).message}`); }
    }
    const saved = await upsertRows(tok, g, rows, links);
    const dates = [...rows.map((r) => r.date), ...((body.lookup as string[]) ?? []), ...(typeof body.process === "string" ? [body.process] : [])];
    return { ok: true, saved, schema: SCHEMA_V, docs: await docInfo(env, user, dates), ...(errors.length ? { processError: errors.slice(0, 3).join(" · ") } : {}) };
  }
  if (body.ask || body.transcribe || body.repolish) return { ok: false, error: "AI needs your own key: coming soon in Record → Account." };
  if (body.calendar) return { ok: false, error: "The calendar plan isn't available for Google-account users yet." };
  if (body.future || body.futureList || body.futureCancel) return { ok: false, error: "Future me letters are coming soon for Google-account users." };
  return { ok: false, error: "Not supported" };
}

/** Where the user's sheet is, for the app. */
export async function driveStatus(env: GEnv, user: string) {
  const g = await googleOf(env, user);
  if (!g) return { connected: false };
  return { connected: true, sheet: g.sheet ? `https://docs.google.com/spreadsheets/d/${g.sheet}/edit` : "", folder: g.folder ? `https://drive.google.com/drive/folders/${g.folder}` : "" };
}
