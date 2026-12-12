import { MUSHAF_PAGES } from "./constants";
import { addDays, parseKey } from "./dates";
import { juzOf, juzRange, pagesBefore } from "./scoring";
import { goalPrefs, on, pagesFor } from "./goals";
import type { DayLog, Prefs } from "./types";
import { tr } from "./i18n";

/** Where each juz starts and ends (Madinah Mushaf). */
export const JUZ_SURAHS: [string, string][] = [
  ["Al-Fātiḥah", "Al-Baqarah"], ["Al-Baqarah", "Al-Baqarah"], ["Al-Baqarah", "Āl ʿImrān"], ["Āl ʿImrān", "An-Nisāʾ"], ["An-Nisāʾ", "An-Nisāʾ"],
  ["An-Nisāʾ", "Al-Māʾidah"], ["Al-Māʾidah", "Al-Anʿām"], ["Al-Anʿām", "Al-Aʿrāf"], ["Al-Aʿrāf", "Al-Anfāl"], ["Al-Anfāl", "At-Tawbah"],
  ["At-Tawbah", "Hūd"], ["Hūd", "Yūsuf"], ["Yūsuf", "Ibrāhīm"], ["Al-Ḥijr", "An-Naḥl"], ["Al-Isrāʾ", "Al-Kahf"],
  ["Al-Kahf", "Ṭā-Hā"], ["Al-Anbiyāʾ", "Al-Ḥajj"], ["Al-Muʾminūn", "Al-Furqān"], ["Al-Furqān", "An-Naml"], ["An-Naml", "Al-ʿAnkabūt"],
  ["Al-ʿAnkabūt", "Al-Aḥzāb"], ["Al-Aḥzāb", "Yā-Sīn"], ["Yā-Sīn", "Az-Zumar"], ["Az-Zumar", "Fuṣṣilat"], ["Fuṣṣilat", "Al-Jāthiyah"],
  ["Al-Aḥqāf", "Adh-Dhāriyāt"], ["Adh-Dhāriyāt", "Al-Ḥadīd"], ["Al-Mujādilah", "At-Taḥrīm"], ["Al-Mulk", "Al-Mursalāt"], ["An-Nabaʾ", "An-Nās"],
];

/**
 * How someone revises or reads.
 * - src: what is read: the pages memorised, or the whole Mushaf (for those reading, not memorising).
 * - by: "days" = all of it once every `n` days (front-loaded: the extra juz go to the first days);
 *       "juz" / "pages" = `n` juz or pages a day, carrying on from where the last day stopped;
 *       "min" = `n` minutes of reading a day.
 * - start: the day the current setting began, so cycles line up from then.
 */
export interface RevPrefs { src: "mem" | "all"; by: "days" | "juz" | "pages" | "min"; n: number; start?: string }
export const REV_DEFAULT: RevPrefs = { src: "mem", by: "juz", n: 1 };
export const revPrefs = (p: Prefs): RevPrefs => ({ ...REV_DEFAULT, ...(p.goals?.rev ?? {}) });

export interface RevItem { from: number; to: number; juz?: number; partial?: boolean; surahs?: [string, string]; ahead?: boolean }
export interface RevPlan {
  kind: "ranges" | "min" | "empty";
  items: RevItem[];
  /** Minutes to read (kind "min"). */
  min?: number;
  /** Pages the revision runs over (memorised so far, or 604). */
  scope: number;
  /** Cycle mode: which day of the cycle this is, and when it started and ends. */
  cycle?: { day: number; of: number; start: string; end: string; next: string };
  /** Cycle mode: memorised when the round began, and where your ḥifẓ plan takes you by its last day. */
  forecast?: { at: number; reach: number };
  /** Juz mode: today's first juz and the last juz you can pick from. */
  juz?: number;
  lastJuz?: number;
}

/**
 * Where the ḥifẓ plan takes you over `n` days from `start`: pages memorised at the start plus each day's planned
 * portion (following planned changes, e.g. 4 a day from page 200). Uses the plan, not what gets logged, so the
 * round stays the same from its first day to its last.
 */
export function projectPages(days: Record<string, DayLog>, prefs: Prefs, start: string, n: number) {
  const at = Math.floor(pagesBefore(days, prefs, start));
  const g = goalPrefs(prefs);
  if (!on(g, "hifz")) return { at, reach: at };
  let p = at;
  for (let i = 0; i < n && p < MUSHAF_PAGES; i++) p += pagesFor(g, addDays(start, i), p + 1);
  return { at, reach: Math.min(MUSHAF_PAGES, Math.floor(p + 1e-6)) };
}

const daysBetween = (a: string, b: string) => Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / 86400000);

/** The pages of a juz within `scope` (the whole juz, or the memorised part of the last one). */
export function rangeOf(juz: number, scope: number): RevItem {
  const [a, b] = juzRange(juz);
  const to = Math.min(b, scope);
  return { from: a, to: Math.max(a, to), juz, partial: to < b, surahs: JUZ_SURAHS[juz - 1] };
}

/** Whole juz units covering pages 1..scope (the last one may be partial). */
function juzUnits(scope: number): RevItem[] {
  if (scope < 1) return [];
  return Array.from({ length: juzOf(scope) }, (_, i) => rangeOf(i + 1, scope));
}

/**
 * Spread `scope` pages over `n` days, the heavier days first. With at least one juz per day, whole juz are
 * shared out (12 juz in 10 days → juz 1–2, 3–4, then one a day). With fewer juz than days, pages are shared out.
 */
export function cycleDay(scope: number, n: number, idx: number): RevItem[] {
  if (scope < 1 || n < 1) return [];
  const units = juzUnits(scope);
  if (units.length >= n) {
    const base = Math.floor(units.length / n), extra = units.length % n;
    const start = idx * base + Math.min(idx, extra);
    return units.slice(start, start + base + (idx < extra ? 1 : 0));
  }
  if (scope < n) { const p = (idx % scope) + 1; return [{ from: p, to: p, juz: juzOf(p) }]; }
  const base = Math.floor(scope / n), extra = scope % n;
  const from = idx * base + Math.min(idx, extra) + 1;
  const to = from + base + (idx < extra ? 1 : 0) - 1;
  // Split at juz boundaries so each row names its juz.
  const out: RevItem[] = [];
  for (let p = from; p <= to;) {
    const j = juzOf(p), end = Math.min(to, juzRange(j)[1]);
    out.push({ from: p, to: end, juz: j, surahs: JUZ_SURAHS[j - 1] });
    p = end + 1;
  }
  return out;
}

/** The last page read before `date` (from the ranges saved on each day), and the last juz ticked. */
function lastRead(days: Record<string, DayLog>, date: string) {
  for (const k of Object.keys(days).sort().reverse()) {
    if (k >= date) continue;
    const d = days[k];
    if (d.rev?.length) return { page: d.quran.revEnd ?? Math.max(...d.rev.map((r) => r.to)), juz: d.quran.revJuz ?? 0 };
    if (d.quran.revJuz) return { page: 0, juz: d.quran.revJuz };
  }
  return { page: 0, juz: 0 };
}

/** Today's murājaʿa (or reading), following the settings. */
export function revPlan(days: Record<string, DayLog>, prefs: Prefs, date: string): RevPlan {
  const r = revPrefs(prefs);
  const n = Math.max(1, Math.round(r.n));
  const memorised = Math.floor(pagesBefore(days, prefs, date));
  if (r.by === "min") return { kind: "min", items: [], min: n, scope: r.src === "all" ? MUSHAF_PAGES : memorised };

  if (r.by === "days") {
    const anchor = r.start || prefs.baseDate || date;
    const since = Math.max(0, daysBetween(anchor, date));
    const idx = since % n;
    const start = addDays(date, -idx);
    // The round covers what you'll have memorised by its last day if you keep to your ḥifẓ plan: the old juz go
    // first (front-loaded), the newest pages last, by when they're memorised.
    const forecast = r.src === "all" ? undefined : projectPages(days, prefs, start, n);
    let scope = r.src === "all" ? MUSHAF_PAGES : forecast!.reach;
    if (!scope) scope = memorised;
    const cycle = { day: idx + 1, of: n, start, end: addDays(start, n - 1), next: addDays(start, n) };
    const have = memorised + (Number(days[date]?.quran.mem) || 0);
    const items = cycleDay(scope, n, idx).map((it) => (r.src === "mem" && it.to > have ? { ...it, ahead: true } : it));
    return { kind: items.length ? "ranges" : "empty", items, scope, cycle, forecast };
  }

  const scope = r.src === "all" ? MUSHAF_PAGES : memorised;
  if (!scope) return { kind: "empty", items: [], scope };
  const last = lastRead(days, date);
  const lastJuz = juzOf(scope);

  if (r.by === "juz") {
    const first = last.juz >= lastJuz || last.juz < 1 ? 1 : last.juz + 1;
    const picked = days[date]?.quran.revStart;
    const juz = picked && picked <= lastJuz ? picked : first;
    const seen = new Set<number>();
    const items: RevItem[] = [];
    for (let i = 0; i < Math.min(n, lastJuz); i++) {
      const j = ((juz - 1 + i) % lastJuz) + 1;
      if (!seen.has(j)) { seen.add(j); items.push(rangeOf(j, scope)); }
    }
    return { kind: "ranges", items, scope, juz, lastJuz };
  }

  // n pages a day, carrying on from the last page read, back to page 1 after the end.
  const from = last.page >= scope || last.page < 1 ? 1 : last.page + 1;
  const items: RevItem[] = [];
  let left = Math.min(n, scope), p = from;
  while (left > 0) {
    const j = juzOf(p);
    const end = Math.min(scope, juzRange(j)[1], p + left - 1);
    items.push({ from: p, to: end, juz: j, surahs: JUZ_SURAHS[j - 1] });
    left -= end - p + 1;
    p = end >= scope ? 1 : end + 1;
  }
  return { kind: "ranges", items, scope };
}

export const sameRange = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from === b.from && a.to === b.to;

/** Kept for older callers: the juz-a-day plan. */
export function murajaaPlan(days: Record<string, DayLog>, prefs: Prefs, date: string) {
  return revPlan(days, { ...prefs, goals: { ...(prefs.goals ?? {}), rev: { src: "mem", by: "juz", n: 1 } } } as Prefs, date);
}

/** "Juz 1–12 in 10 days: 2 juz on the first 2 days, then 1 a day." */
export function cycleSummary(scope: number, n: number, short = false) {
  if (scope < 1) return tr("Starts once you've memorised something");
  const J = juzOf(scope);
  if (J < n) {
    const per = Math.max(1, Math.floor(scope / n));
    return tr("{p} pages in {n} days: about {x} a day", { p: scope, n, x: per });
  }
  const base = Math.floor(J / n), extra = J % n;
  if (short) return extra ? tr("{a} juz on the first {e} days, then {b} a day", { a: base + 1, e: extra, b: base }) : tr("{b} juz a day", { b: base });
  if (!extra) return tr("Juz 1–{j} in {n} days: {b} juz a day", { j: J, n, b: base });
  return tr("Juz 1–{j} in {n} days: {a} juz on the first {e} days, then {b} a day", { j: J, n, a: base + 1, e: extra, b: base });
}
