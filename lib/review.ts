import { PRAYERS } from "./constants";
import { addDays, hijriParts, hijriStart, parseKey } from "./dates";
import { isUsed } from "./insights";
import { rakatDone } from "./bonus";
import { dayBand, juzOf, pagesBefore, scoreDay } from "./scoring";
import type { DayLog, Prefs } from "./types";

export type PeriodKind = "week" | "month" | "year" | "ramadan";
export interface Period { id: string; kind: PeriodKind; label: string; from: string; to: string; done: boolean }

const monthName = (k: string, locale: string) => parseKey(k).toLocaleDateString(locale, { month: "long" });
/** Monday of the week containing k. */
export const weekStart = (k: string) => addDays(k, -((parseKey(k).getDay() + 6) % 7));

/** Recaps you can play: this and last week, this and last month, the Hijri year, the calendar year, and Ramadan when it has data. */
export function periods(today: string, days: Record<string, DayLog>, locale = "en"): Period[] {
  const out: Period[] = [];
  const ws = weekStart(today);
  out.push({ id: `w${ws}`, kind: "week", label: "This week", from: ws, to: today, done: false });
  out.push({ id: `w${addDays(ws, -7)}`, kind: "week", label: "Last week", from: addDays(ws, -7), to: addDays(ws, -1), done: true });
  const ms = today.slice(0, 8) + "01";
  const lm = addDays(ms, -1).slice(0, 8) + "01";
  out.push({ id: `m${ms}`, kind: "month", label: monthName(ms, locale), from: ms, to: today, done: false });
  out.push({ id: `m${lm}`, kind: "month", label: monthName(lm, locale), from: lm, to: addDays(ms, -1), done: true });
  const [hy, hm, hd] = hijriParts(today);
  const hFrom = hijriStart(hy, 1, addDays(today, -Math.round((hm - 1) * 29.5 + hd)));
  out.push({ id: `h${hy}`, kind: "year", label: `${hy} AH`, from: hFrom, to: today, done: false });
  const gy = today.slice(0, 4);
  out.push({ id: `g${gy}`, kind: "year", label: gy, from: `${gy}-01-01`, to: today, done: false });
  // The latest Ramadan with logged days.
  const ram = Object.keys(days).filter((k) => days[k].ram).sort();
  if (ram.length) {
    const last = ram[ram.length - 1];
    const [ry] = hijriParts(last);
    const keys = ram.filter((k) => hijriParts(k)[0] === ry);
    out.push({ id: `r${ry}`, kind: "ramadan", label: `Ramadan ${ry}`, from: keys[0], to: keys[keys.length - 1], done: hijriParts(today)[1] !== 9 });
  }
  return out;
}

export interface Review {
  days: number; avg: number; green: number; yellow: number; red: number; black: number; best: { k: string; s: number } | null;
  streak: number; prayers: number; mosque: number; takbir: number; fullMosqueDays: number; byPrayer: Record<string, number>;
  pages: number; juzDone: number; hifzMinutes: number; pageNow: number;
  steps: number; workouts: number; hours: number;
  tahajjud: number; fasts: number; rawatib: number; adhkar: number; bonus: number;
  bestMonth: { m: string; avg: number } | null; words: number; entries: number;
  bestWeekday: { wd: number; avg: number } | null;
  /** Score of every calendar day in the period (null = nothing logged). */
  series: { k: string; s: number | null }[];
  tarawih: number; khatm: number;
}

export function buildReview(days: Record<string, DayLog>, prefs: Prefs, p: { from: string; to: string }): Review {
  const all: string[] = [];
  for (let k = p.from; k <= p.to && all.length < 400; k = addDays(k, 1)) all.push(k);
  const keys = all.filter((k) => isUsed(days[k]));
  const r: Review = { days: keys.length, avg: 0, green: 0, yellow: 0, red: 0, black: 0, best: null, streak: 0, prayers: 0, mosque: 0, takbir: 0, fullMosqueDays: 0, byPrayer: {},
    pages: 0, juzDone: 0, hifzMinutes: 0, pageNow: 0, steps: 0, workouts: 0, hours: 0, tahajjud: 0, fasts: 0, rawatib: 0, adhkar: 0, bonus: 0,
    bestMonth: null, words: 0, entries: 0, bestWeekday: null, series: [], tarawih: 0, khatm: 0 };
  const months: Record<string, number[]> = {};
  const wds: number[][] = Array.from({ length: 7 }, () => []);
  let run = 0, prev = "";
  const scoreOf: Record<string, number> = {};
  for (const k of keys) {
    const d = days[k], s = scoreDay(d);
    scoreOf[k] = s.total;
    r.avg += s.total;
    r[dayBand(s.total)]++;
    if (!r.best || s.total > r.best.s) r.best = { k, s: s.total };
    run = s.total >= 70 ? (prev && addDays(prev, 1) === k ? run + 1 : 1) : 0;
    r.streak = Math.max(r.streak, run);
    prev = k;
    let m = 0;
    for (const { id } of PRAYERS) {
      const v = d.prayers[id];
      if (v != null) { r.prayers++; if (v >= 1) { r.mosque++; m++; r.byPrayer[id] = (r.byPrayer[id] ?? 0) + 1; } if (v === 2) r.takbir++; }
    }
    if (m === 5) r.fullMosqueDays++;
    r.pages += d.quran.mem || 0;
    r.hifzMinutes += d.quran.minutes || 0;
    r.steps += d.steps || 0;
    if (d.workout?.done) r.workouts++;
    r.hours += d.work.hours || 0;
    if (d.bonus.tahajjud) r.tahajjud++;
    if (d.bonus.fast || d.ram?.fast) r.fasts++;
    r.rawatib += rakatDone(d.bonus);
    r.adhkar += (d.bonus.adhkarAm ? 1 : 0) + (d.bonus.adhkarPm ? 1 : 0);
    r.bonus += s.bonus;
    if (d.ram?.tarawih) r.tarawih++;
    r.khatm += d.ram?.khatm ?? 0;
    for (const e of d.journal) { r.entries++; r.words += e.text.trim() ? e.text.trim().split(/\s+/).length : 0; }
    (months[k.slice(0, 7)] ??= []).push(s.total);
    wds[parseKey(k).getDay()].push(s.total);
  }
  if (keys.length) r.avg /= keys.length;
  r.series = all.map((k) => ({ k, s: k in scoreOf ? scoreOf[k] : null }));
  const before = pagesBefore(days, prefs, p.from), after = pagesBefore(days, prefs, addDays(p.to, 1));
  r.pageNow = after;
  r.juzDone = Math.max(0, juzOf(after + 1) - juzOf(before + 1));
  for (const [m, xs] of Object.entries(months)) {
    if (xs.length < 5) continue;
    const a = xs.reduce((x, y) => x + y, 0) / xs.length;
    if (!r.bestMonth || a > r.bestMonth.avg) r.bestMonth = { m, avg: a };
  }
  wds.forEach((xs, wd) => {
    if (xs.length < 2) return;
    const a = xs.reduce((x, y) => x + y, 0) / xs.length;
    if (!r.bestWeekday || a > r.bestWeekday.avg) r.bestWeekday = { wd, avg: a };
  });
  return r;
}

/** The same length of time just before, to compare against. */
export function previousOf(p: Period): { from: string; to: string } {
  if (p.kind === "week") return { from: addDays(p.from, -7), to: addDays(p.to, -7) };
  if (p.kind === "month") {
    const pm = addDays(p.from, -1).slice(0, 8) + "01";
    const len = Math.round((parseKey(p.to).getTime() - parseKey(p.from).getTime()) / 864e5);
    const end = addDays(pm, len);
    return { from: pm, to: end < p.from ? end : addDays(p.from, -1) };
  }
  const len = Math.round((parseKey(p.to).getTime() - parseKey(p.from).getTime()) / 864e5);
  return { from: addDays(p.from, -len - 1), to: addDays(p.from, -1) };
}
