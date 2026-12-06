import { PRAYERS } from "./constants";
import { addDays, hijriParts, hijriStart } from "./dates";
import { isUsed } from "./insights";
import { rakatDone } from "./bonus";
import { dayBand, juzOf, pagesBefore, scoreDay } from "./scoring";
import type { DayLog, Prefs } from "./types";

export interface Period { id: string; label: string; from: string; to: string }

/** The current Hijri year so far, and the current Gregorian year so far. */
export function periods(today: string): Period[] {
  const [hy] = hijriParts(today);
  const hFrom = hijriStart(hy, 1, addDays(today, -Math.round((hijriParts(today)[1] - 1) * 29.5 + hijriParts(today)[2])));
  const gy = today.slice(0, 4);
  return [
    { id: `h${hy}`, label: `${hy} AH`, from: hFrom, to: today },
    { id: `g${gy}`, label: gy, from: `${gy}-01-01`, to: today },
  ];
}

export interface Review {
  days: number; avg: number; green: number; yellow: number; best: { k: string; s: number } | null;
  streak: number; prayers: number; mosque: number; takbir: number; fullMosqueDays: number;
  pages: number; juzDone: number; hifzMinutes: number; pageNow: number;
  steps: number; workouts: number; hours: number;
  tahajjud: number; fasts: number; rawatib: number; adhkar: number; bonus: number;
  bestMonth: { m: string; avg: number } | null; words: number; entries: number;
}

export function buildReview(days: Record<string, DayLog>, prefs: Prefs, p: Period): Review {
  const keys = Object.keys(days).filter((k) => k >= p.from && k <= p.to && isUsed(days[k])).sort();
  const r: Review = { days: keys.length, avg: 0, green: 0, yellow: 0, best: null, streak: 0, prayers: 0, mosque: 0, takbir: 0, fullMosqueDays: 0,
    pages: 0, juzDone: 0, hifzMinutes: 0, pageNow: 0, steps: 0, workouts: 0, hours: 0, tahajjud: 0, fasts: 0, rawatib: 0, adhkar: 0, bonus: 0,
    bestMonth: null, words: 0, entries: 0 };
  const months: Record<string, number[]> = {};
  let run = 0, prev = "";
  for (const k of keys) {
    const d = days[k], s = scoreDay(d);
    r.avg += s.total;
    const b = dayBand(s.total);
    if (b === "green") r.green++;
    if (b === "yellow") r.yellow++;
    if (!r.best || s.total > r.best.s) r.best = { k, s: s.total };
    run = s.total >= 70 && prev && addDays(prev, 1) === k ? run + 1 : s.total >= 70 ? 1 : 0;
    r.streak = Math.max(r.streak, run);
    prev = k;
    let m = 0;
    for (const { id } of PRAYERS) { const v = d.prayers[id]; if (v != null) { r.prayers++; if (v >= 1) { r.mosque++; m++; } if (v === 2) r.takbir++; } }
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
    for (const e of d.journal) { r.entries++; r.words += e.text.trim() ? e.text.trim().split(/\s+/).length : 0; }
    (months[k.slice(0, 7)] ??= []).push(s.total);
  }
  if (keys.length) r.avg /= keys.length;
  const before = pagesBefore(days, prefs, p.from), after = pagesBefore(days, prefs, addDays(p.to, 1));
  r.pageNow = after;
  r.juzDone = Math.max(0, juzOf(after + 1) - juzOf(before + 1));
  for (const [m, xs] of Object.entries(months)) {
    if (xs.length < 5) continue;
    const a = xs.reduce((x, y) => x + y, 0) / xs.length;
    if (!r.bestMonth || a > r.bestMonth.avg) r.bestMonth = { m, avg: a };
  }
  return r;
}
