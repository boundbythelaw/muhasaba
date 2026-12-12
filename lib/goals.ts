import type { DayLog, Prefs } from "./types";
import type { RevPrefs } from "./murajaa";

/** Parts of the app that can be switched off. The scoring ones change what the 100 is made of. */
export type Feature =
  | "hifz" | "preview" | "juz" | "mulk" // Qur'an pillar
  | "work" // Productive pillar
  | "walk" | "workout" // Health pillar
  | "tathbit" | "music" | "khushu" // extra questions
  | "bonus" | "dhikr" | "checkin" | "sc" | "shukr" // other cards
  | "ramadan" | "jumua" | "sunnah" | "tadabbur" | "words";

/** A change of ḥifẓ pace: from a page (once your portion starts there) or from a date. */
export interface HifzStep { page?: number; date?: string; pages: number }

export interface GoalPrefs {
  off: Feature[];
  /** Pages memorised a day, before any step of the plan applies. */
  pages: number;
  plan: HifzStep[];
  steps: number;
  /** Productive hours that earn the full 20. */
  hours: number;
  /** Murājaʿa / reading: what, and at what pace. */
  rev?: RevPrefs;
}

/** The goals a day was counted with. Saved on the day, so changing your settings never rewrites past days. */
export interface DayGoals { off: Feature[]; pages: number; steps: number; hours: number }

/** What every day before personalisation was counted with. */
export const LEGACY: DayGoals = { off: [], pages: 2, steps: 8000, hours: 3 };
export const GOALS_DEFAULT: GoalPrefs = { off: [], pages: 2, plan: [], steps: 8000, hours: 3 };

export const goalPrefs = (p: Prefs): GoalPrefs => ({ ...GOALS_DEFAULT, ...(p.goals ?? {}) });

/** Lines on a Madinah Mushaf page. */
export const LINES = 15;
/** Below a page the goal is counted in lines (3 lines = 0.2 page); from one page up, in whole pages. */
export const roundPages = (n: number) => (n < 1 ? Math.max(1, Math.round(n * LINES)) / LINES : Math.max(1, Math.min(20, Math.round(n))));
/** The ḥifẓ goals offered: 3, 5, 7, 10 lines, then 1 to 10 pages. */
export const HIFZ_STEPS = [3 / LINES, 5 / LINES, 7 / LINES, 10 / LINES, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Pages a day for a portion starting at `from` on date `k`, following the plan. */
export function pagesFor(g: GoalPrefs, k: string, from: number) {
  let n = g.pages;
  let best = -1;
  // The step that started last wins (by page, then by date).
  for (const s of g.plan) {
    const hit = (s.page != null && from >= s.page) || (!!s.date && k >= s.date);
    if (!hit) continue;
    const rank = s.page != null ? s.page : 0;
    if (rank >= best) { best = rank; n = s.pages; }
  }
  return roundPages(n);
}

export const dayGoals = (g: GoalPrefs, k: string, from: number): DayGoals => ({ off: [...g.off], pages: pagesFor(g, k, from), steps: g.steps, hours: g.hours });

export const goalsOf = (d?: Pick<DayLog, "g"> | null): DayGoals => d?.g ?? LEGACY;

/** Is a feature on for this day (or, with no day, in the settings)? */
export const on = (g: { off: Feature[] }, f: Feature) => !g.off.includes(f);

/** For the cards: features on today, from the current settings. */
export const useOn = (p: Prefs) => (f: Feature) => on(goalPrefs(p), f);
