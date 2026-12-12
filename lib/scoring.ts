import type { Difficulty } from "./types";
import { MAX, MUSHAF_PAGES, PRAYERS, reasonOf, type Pillar } from "./constants";
import { normalizeRamadan } from "./ramadan";
import { GOALS_DEFAULT, goalPrefs, goalsOf, LINES, on, pagesFor } from "./goals";
import { todayKey } from "./dates";
import { latePoints, RULES } from "./rules";
import { tr } from "./i18n";
import { blankBonus, bonusPoints, normalizeBonus } from "./bonus";
import type { Checkin, DayLog, PrayerWhy, Prefs, RevRange, Scores } from "./types";
import type { PrayerId } from "./constants";

export function blankCheckin(): Checkin {
  return { slept: null, woke: null, phone: null, energy: null, mood: null, slip: false, tawbah: false };
}

/** The check-in counts as done once sleep, phone, energy and mood are filled in. */
export const checkinDone = (c: Checkin) => !!(c.slept && c.woke && c.phone != null && c.energy && c.mood);

/** Hours slept from "HH:MM" to "HH:MM" (crossing midnight). */
export function sleepHours(c: Pick<Checkin, "slept" | "woke">) {
  if (!c.slept || !c.woke) return null;
  const m = (t: string) => { const [h, mi] = t.split(":").map(Number); return h * 60 + mi; };
  let d = m(c.woke) - m(c.slept);
  if (d <= 0) d += 1440;
  return Math.round((d / 60) * 10) / 10;
}

/** True when this prayer was excused and prayed properly: it scores the full 8. */
export function excused(w?: PrayerWhy) {
  const r = reasonOf(w?.r);
  return !!(r && r.excuse && (w!.r === "period" || w!.ok));
}

export const revPages = (rev: RevRange[]) => rev.reduce((n, r) => n + Math.max(0, r.to - r.from + 1), 0);

export function blankDay(): DayLog {
  return {
    v: RULES,
    prayers: {},
    late: {},
    khushu: {},
    tathbit: { page: null, mem: 0, read: 0 },
    workout: { done: false, minutes: null, kinds: [] },
    sc: { urges: [], relapse: false },
    dhikr: { salawat: 0, tasbih: 0 },
    why: {},
    checkin: blankCheckin(),
    rev: [],
    quran: { mem: 0, minutes: null, diff: null, preview: false, juz: false, mulkSubh: false, mulkMaghrib: false },
    work: { hours: 0, topics: [], note: "" },
    steps: null,
    shukr: "",
    journal: [],
    bonus: blankBonus(),
  };
}

/** Fill any missing fields so older or partial records are always safe to read. */
export function normalizeDay(d?: Partial<DayLog> | null): DayLog {
  const b = blankDay();
  if (!d) return b;
  return {
    v: typeof d.v === "number" ? d.v : 1,
    prayers: { ...(d.prayers ?? {}) },
    late: Object.fromEntries(Object.entries(d.late ?? {}).filter(([, l]) => l && typeof l.m === "number").map(([k, l]) => [k, { ...l }])),
    khushu: Object.fromEntries(Object.entries(d.khushu ?? {}).filter(([, x]) => x).map(([k, x]) => [k, { ...x, what: [...(x.what ?? [])], why: [...(x.why ?? [])] }])),
    tathbit: { ...b.tathbit, ...(d.tathbit ?? {}) },
    workout: { ...b.workout, ...(d.workout ?? {}), kinds: [...(d.workout?.kinds ?? [])] },
    dhikr: { salawat: Number(d.dhikr?.salawat) || 0, tasbih: Number(d.dhikr?.tasbih) || 0 },
    sc: { relapse: !!d.sc?.relapse, urges: (d.sc?.urges ?? []).map((u) => ({ ...u, trig: [...(u.trig ?? [])] })) },
    why: Object.fromEntries(Object.entries(d.why ?? {}).filter(([, w]) => w && reasonOf(w.r)).map(([k, w]) => [k, { ...w }])) as Partial<Record<PrayerId, PrayerWhy>>,
    checkin: { ...blankCheckin(), ...(d.checkin ?? {}) },
    rev: Array.isArray(d.rev) ? d.rev.filter((r) => r && r.from > 0 && r.to >= r.from).map((r) => ({ from: r.from, to: r.to })) : [],
    quran: { ...b.quran, ...(d.quran ?? {}) },
    work: { ...b.work, ...(d.work ?? {}), topics: [...(d.work?.topics ?? [])] },
    steps: d.steps ?? null,
    shukr: d.shukr ?? "",
    journal: Array.isArray(d.journal)
      ? d.journal.filter((e) => e && typeof e.text === "string").map((e) => ({ ...e, ...(e.photos?.length ? { photos: e.photos.filter((p) => p && p.id).map((p) => ({ ...p })) } : { photos: undefined }) }))
      : [],
    bonus: normalizeBonus(d.bonus),
    unlocks: Array.isArray(d.unlocks) ? d.unlocks.map((u) => ({ ...u })) : [],
    ...(d.u ? { u: d.u } : {}),
    ...(d.ram ? { ram: normalizeRamadan(d.ram) } : {}),
    ...(d.jumua ? { jumua: { ghusl: !!d.jumua.ghusl, early: !!d.jumua.early, duaHour: !!d.jumua.duaHour } } : {}),
    ...(d.g ? { g: { ...d.g, off: [...(d.g.off ?? [])] } } : {}),
    ...(d.vocab ? { vocab: JSON.parse(JSON.stringify(d.vocab)) } : {}),
  };
}

const PRAYER_POINTS = [0, 4, 8] as const;

export function workPoints(hours: number) {
  const h = Math.max(0, hours || 0);
  if (h >= 3) return 20;
  if (h >= 2) return 14 + (h - 2) * 6;
  if (h >= 1) return 8 + (h - 1) * 6;
  return h * 8;
}

/** Points for one prayer under the day's rules. */
export function prayerPoints(d: DayLog, id: PrayerId) {
  if (excused(d.why[id])) return 8;
  const v = d.prayers[id];
  if (v == null) return 0;
  if ((d.v ?? 1) < 2 || v === 2) return PRAYER_POINTS[v];
  if (d.why[id]?.r === "nature") return v === 1 ? 6 : 4;
  return v === 1 ? latePoints(d.late[id]) : 0;
}

/** Points for the pages memorised: the original 15 / 7 for 2 pages, otherwise in proportion to the day's goal. */
export function memPoints(mem: number, goal: number) {
  if (goal === 2) return mem >= 2 ? 15 : mem === 1 ? 7 : 0;
  return 15 * Math.min(1, Math.max(0, mem) / Math.max(1 / LINES, goal) + 1e-9);
}

/**
 * The day's score. Each pillar keeps its share of the 100 (40/30/20/10). Inside a pillar, parts you switched off
 * hand their points to the parts left; a pillar with nothing left is dropped and the rest is scaled back to 100.
 */
export function scoreDay(d: DayLog): Scores {
  const g = goalsOf(d);
  const p = PRAYERS.reduce((sum, { id }) => sum + prayerPoints(d, id), 0);
  const q = d.quran;
  const qParts: [boolean, number, number][] = [
    [on(g, "hifz"), memPoints(q.mem, g.pages), 15],
    [on(g, "preview"), q.preview ? 5 : 0, 5],
    [on(g, "juz"), q.juz ? 5 : 5 * Math.max(0, Math.min(1, q.revPart ?? 0)), 5],
    [on(g, "mulk"), (q.mulkSubh ? 2.5 : 0) + (q.mulkMaghrib ? 2.5 : 0), 5],
  ];
  const scale = (parts: [boolean, number, number][], full: number) => {
    const m = parts.reduce((n, [o, , x]) => n + (o ? x : 0), 0);
    return m ? { v: (parts.reduce((n, [o, v]) => n + (o ? v : 0), 0) / m) * full, max: full } : { v: 0, max: 0 };
  };
  const qs = scale(qParts, MAX.q);
  const w = on(g, "work") ? { v: workPoints((d.work.hours * 3) / Math.max(0.25, g.hours)), max: MAX.w } : { v: 0, max: 0 };
  const steps = d.steps ? Math.min(d.steps / Math.max(1, g.steps), 1) : 0;
  // Rules v2: health = steps 5 + workout 5. Older days: steps alone were 10.
  const s = (d.v ?? 1) >= 2
    ? scale([[on(g, "walk"), steps * 5, 5], [on(g, "workout"), d.workout?.done ? 5 : 0, 5]], MAX.s)
    : { v: steps * 10, max: MAX.s };
  const max = { p: MAX.p, q: qs.max, w: w.max, s: s.max };
  const outOf = max.p + max.q + max.w + max.s;
  const raw = p + qs.v + w.v + s.v;
  const total = Math.min(100, (raw / outOf) * 100);
  return { p, q: qs.v, w: w.v, s: s.v, total: Math.round(total * 100) / 100, bonus: bonusPoints(d), max };
}

/** Pillars that count, for the given scores (all four when unknown). */
export const pillarsOf = (s?: Pick<Scores, "max"> | null) => (Object.keys(MAX) as Pillar[]).filter((k) => !s || s.max[k] > 0);

export const ZERO: Scores = { p: 0, q: 0, w: 0, s: 0, total: 0, bonus: 0, max: { ...MAX } };

export const isMax = (k: keyof typeof MAX, v: number, max: number = MAX[k]) => max > 0 && v >= max - 0.01;

/** Day colour from the score: 90+ green · 70–89 yellow · 50–69 red · under 50 black. */
export type Band = "green" | "yellow" | "red" | "black";
export const BANDS: Record<Band, { label: string; dot: string; min: number }> = {
  green: { label: "Green day", dot: "🟢", min: 90 },
  yellow: { label: "Yellow day", dot: "🟡", min: 70 },
  red: { label: "Red day", dot: "🔴", min: 50 },
  black: { label: "Black day", dot: "⚫", min: 0 },
};
export const dayBand = (t: number): Band => (t >= 90 ? "green" : t >= 70 ? "yellow" : t >= 50 ? "red" : "black");

/** The day's name. Today (still being lived) says "so far" until it is green. */
export const grade = (t: number, live = false) => {
  if (t >= 99.95) return tr("Perfect day");
  if (t <= 0) return tr("A fresh page");
  const b = dayBand(t);
  return live && b !== "green" ? tr("{d} so far", { d: tr(BANDS[b].label) }) : tr(BANDS[b].label);
};

export const fmt = (n: number) => Math.round(n * 10) / 10;

/* ---------- Qur'an ---------- */

export function pagesBefore(days: Record<string, DayLog>, prefs: Prefs, k: string) {
  let n = Number(prefs.basePage) || 0;
  for (const key in days) {
    if (key >= prefs.baseDate && key < k) n += Number(days[key].quran?.mem) || 0;
  }
  return Math.min(n, MUSHAF_PAGES);
}

/** Pages a day for day `k`: what the day was counted with, or (today and later) your current plan. */
export function pagesGoal(days: Record<string, DayLog>, prefs: Prefs, k: string, done: number) {
  const d = days[k];
  if (d?.g) return d.g.pages;
  if (k >= todayKey()) return pagesFor(goalPrefs(prefs), k, done + 1);
  return d ? 2 : pagesFor(prefs.goals ? goalPrefs(prefs) : GOALS_DEFAULT, k, done + 1);
}

/** "Pages 200–201", or with lines when the portion doesn't start and end on a page edge. */
export function spanLabel(startLine: number, endLine: number) {
  const a = Math.floor(startLine / LINES) + 1, la = (startLine % LINES) + 1;
  const b = Math.floor((endLine - 1) / LINES) + 1, lb = ((endLine - 1) % LINES) + 1;
  if (la === 1 && lb === LINES) return a === b ? tr("Page {p}", { p: a }) : tr("Pages {a}–{b}", { a, b });
  if (a === b) return tr("Page {p}, lines {x}–{y}", { p: a, x: la, y: lb });
  return tr("Page {a} line {x} → page {b} line {y}", { a, x: la, b, y: lb });
}

/** Today's portion. Works in lines underneath, so a goal of a few lines a day moves through the page. */
export function portion(days: Record<string, DayLog>, prefs: Prefs, k: string) {
  const done = pagesBefore(days, prefs, k);
  const n = pagesGoal(days, prefs, k, done);
  const total = MUSHAF_PAGES * LINES;
  const D = Math.min(Math.round(done * LINES), total - 1);
  const E = Math.min(D + Math.max(1, Math.round(n * LINES)), total);
  const P = Math.min(E + Math.max(1, Math.round(n * LINES)), total);
  const from = Math.floor(D / LINES) + 1, to = Math.floor((E - 1) / LINES) + 1;
  return {
    done, from, to, n,
    previewFrom: Math.min(Math.floor(E / LINES) + 1, MUSHAF_PAGES), previewTo: Math.floor((P - 1) / LINES) + 1,
    label: spanLabel(D, E), previewLabel: E >= total ? spanLabel(D, E) : spanLabel(E, P),
    lines: n < 1,
  };
}

/** Standard Madinah mushaf: juz 1 = pages 1–21, then 20 pages per juz, juz 30 ends on 604. */
export const juzRange = (j: number): [number, number] => [j === 1 ? 1 : 2 + (j - 1) * 20, j === 30 ? MUSHAF_PAGES : 21 + (j - 1) * 20];
export const juzOf = (page: number) => Math.min(30, Math.max(1, Math.floor((page - 2) / 20) + 1));
export function juzFill(j: number, done: number) {
  const [a, b] = juzRange(j);
  return Math.max(0, Math.min(1, (done - a + 1) / (b - a + 1)));
}

const DIFF_N = { easy: 1, normal: 2, hard: 3 } as const;
/** The day's overall difficulty from the per-page ones: the rounded average (no rated page → null). */
export function overallDiff(diffs: (Difficulty | null)[] | undefined): Difficulty | null {
  const xs = (diffs ?? []).filter((x): x is Difficulty => !!x).map((x) => DIFF_N[x]);
  if (!xs.length) return null;
  const a = Math.round(xs.reduce((p, c) => p + c, 0) / xs.length);
  return a <= 1 ? "easy" : a >= 3 ? "hard" : "normal";
}
/** Per-page difficulties for a day; days from before per-page rating repeat the day's one answer. */
export const pageDiffs = (q: { mem: number; diff: Difficulty | null; diffs?: (Difficulty | null)[] }) =>
  Array.from({ length: Math.ceil(q.mem - 1e-9) }, (_, i) => (q.diffs ? q.diffs[i] ?? null : q.diff));
