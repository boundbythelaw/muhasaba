/** Talking to Muhasaba's own backend (sign-in and sync), on the same site as the app. */
import type { DayLog, Prefs } from "./types";

export interface CloudUser { id: string; email: string; name: string; picture: string }

const H = { "content-type": "application/json", "x-muhasaba": "1" };

export async function api<T = Record<string, unknown>>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T & { ok: boolean; error?: string; status: number }> {
  try {
    const r = await fetch(path, { method, headers: H, credentials: "same-origin", body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
    return { ...j, status: r.status };
  } catch {
    return { ok: false, error: "offline", status: 0 } as T & { ok: boolean; error?: string; status: number };
  }
}

/* ---------- local sync bookkeeping ---------- */

interface CloudState { device: string; since: number; h: Record<string, string>; ph: string; pu: number; at: number }
const KEY = "muhasaba-cloud";
export function cloudState(): CloudState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s?.device) return s;
  } catch { /* ignore */ }
  const s: CloudState = { device: Math.random().toString(36).slice(2, 12), since: 0, h: {}, ph: "", pu: 0, at: 0 };
  saveCloudState(s);
  return s;
}
export const saveCloudState = (s: CloudState) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } };
export const resetCloudState = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };

/** A short fingerprint of a day (without its sync time). */
export function hashOf(x: unknown): string {
  const s = JSON.stringify(x, (k, v) => (k === "u" ? undefined : v));
  let h1 = 0x811c9dc5, h2 = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = (h2 * 31 + c) | 0; }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

export interface SyncResult { ok: boolean; error?: string; patch: Record<string, DayLog>; prefs?: Prefs; pushed: number; pulled: number }

/**
 * One round: send days changed here since the last round (and the settings), receive what changed elsewhere.
 * The first round on a device is a merge (the fuller copy of a day wins); after that, the latest edit wins.
 */
export async function syncRound(days: Record<string, DayLog>, prefs: Prefs, normalize: (d: Partial<DayLog>) => DayLog): Promise<SyncResult> {
  const st = cloudState();
  const first = !st.since;
  const now = Date.now();
  const patch: Record<string, DayLog> = {};
  const out: Record<string, { json: string; u: number }> = {};
  for (const k of Object.keys(days)) {
    const h = hashOf(days[k]);
    if (h === st.h[k]) continue;
    const u = first ? days[k].u ?? 0 : now;
    const d = { ...days[k], u };
    if (d.u !== days[k].u) patch[k] = d;
    out[k] = { json: JSON.stringify(d), u };
  }
  const ph = hashOf(prefs);
  const meta: Record<string, { json: string; u: number }> = {};
  // On a device's first round, settings are only received (so a fresh device can't overwrite yours).
  if (ph !== st.ph && !first) {
    meta.prefs = { json: JSON.stringify(prefs), u: now };
    st.pu = now;
  }
  const r = await api<{ now: number; days: Record<string, { json: string; u: number }>; meta: Record<string, { json: string; u: number }> }>("/api/sync", { device: st.device, since: st.since, days: out, meta });
  if (!r.ok) return { ok: false, error: r.status === 401 ? "signed out" : r.error, patch: {}, pushed: 0, pulled: 0 };
  for (const k of Object.keys(out)) st.h[k] = hashOf(patch[k] ?? days[k]);
  if (meta.prefs) st.ph = ph;
  let pulled = 0;
  for (const [k, v] of Object.entries(r.days ?? {})) {
    let d: DayLog;
    try { d = normalize({ ...JSON.parse(v.json), u: v.u }); } catch { continue; }
    const local = patch[k] ?? days[k];
    const lu = local?.u ?? 0;
    const take = !local || v.u > lu || (v.u === lu && v.json.length > JSON.stringify(local).length);
    if (!take) continue;
    patch[k] = d;
    st.h[k] = hashOf(d);
    pulled++;
  }
  let newPrefs: Prefs | undefined;
  const rp = r.meta?.prefs;
  if (rp && (rp.u > st.pu || first)) {
    try {
      newPrefs = { ...prefs, ...JSON.parse(rp.json) };
      st.pu = rp.u;
      st.ph = hashOf(newPrefs);
    } catch { /* ignore */ }
  }
  st.since = r.now;
  st.at = Date.now();
  saveCloudState(st);
  return { ok: true, patch, prefs: newPrefs, pushed: Object.keys(out).length, pulled };
}
