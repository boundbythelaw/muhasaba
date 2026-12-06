import { addDays, hijriParts, hijriStart } from "./dates";
import type { DayLog, Prefs } from "./types";

/** What you log each day of Ramadan. Points are bonus (on top of the 100). */
export interface RamadanLog {
  /** Fasting today (true), not (false, e.g. travel / illness), or not answered. */
  fast: boolean | null;
  /** Rakʿahs of tarāwīḥ / qiyām prayed (0 = none). */
  tarawih: number;
  tarawihMosque: boolean;
  /** Pages read today towards this Ramadan's khatm. */
  khatm: number;
  sadaqa: boolean;
  /** Made the Laylat al-Qadr duʿāʾ (odd nights of the last ten). */
  qadr: boolean;
}

export const blankRamadan = (): RamadanLog => ({ fast: null, tarawih: 0, tarawihMosque: false, khatm: 0, sadaqa: false, qadr: false });
export const normalizeRamadan = (r?: Partial<RamadanLog> | null): RamadanLog | undefined => (r ? { ...blankRamadan(), ...r } : undefined);

export const RAM_PTS = { tarawih: 5, khatm: 5, sadaqa: 2.5, qadr: 2.5 } as const;

export interface RamadanDay {
  /** Day of Ramadan (1–30). */
  n: number;
  /** First Gregorian day of this Ramadan. */
  start: string;
  /** Odd night of the last ten (the night before this day counts as night n+… — we keep it simple: days 20–29 with odd evening). */
  oddNight: boolean;
  lastTen: boolean;
  preview: boolean;
}

/** Is this day in Ramadan? With the preview switch, today is treated as Ramadan to try the mode out. */
export function ramadanDay(k: string, prefs: Prefs, today: string): RamadanDay | null {
  if (prefs.goals?.off?.includes("ramadan")) return null;
  const [y, m, d] = hijriParts(k);
  if (m === 9) {
    const start = addDays(k, -(d - 1));
    // The evening of day n begins night n+1: odd nights 21, 23, 25, 27, 29 start on the evenings of days 20, 22, 24, 26, 28.
    return { n: d, start, oddNight: d >= 20 && d % 2 === 0, lastTen: d >= 20, preview: false };
  }
  if (prefs.ramPreview && k === today) {
    void y;
    return { n: 1, start: k, oddNight: false, lastTen: false, preview: true };
  }
  return null;
}

/** Next Ramadan's first day, for the countdown. */
export function nextRamadan(today: string) {
  const [y, m] = hijriParts(today);
  const hy = m >= 9 ? y + 1 : y;
  const guess = addDays(today, Math.round(((hy - y) * 12 + (9 - m)) * 29.5));
  return hijriStart(hy, 9, guess);
}

/** Pages read so far this Ramadan (before day k), and today's target to finish the Mushaf on day 29. */
export function khatmPlan(days: Record<string, DayLog>, r: RamadanDay, k: string) {
  let before = 0;
  for (let i = 0; i < 30; i++) {
    const key = addDays(r.start, i);
    if (key >= k) break;
    before += days[key]?.ram?.khatm ?? 0;
  }
  const left = Math.max(0, 604 - before);
  const daysLeft = Math.max(1, 29 - r.n + 1);
  const target = Math.min(left, Math.ceil(left / daysLeft));
  const onTrackBy = Math.round((604 / 29) * (r.n - 1)) - before; // >0 = behind
  return { before, target, left, behind: Math.max(0, onTrackBy) };
}

export function ramadanPoints(d: DayLog) {
  const r = d.ram;
  if (!r) return 0;
  return (r.tarawih > 0 ? RAM_PTS.tarawih : 0) + (r.sadaqa ? RAM_PTS.sadaqa : 0) + (r.qadr ? RAM_PTS.qadr : 0) + Math.min(1, r.khatm / 20) * RAM_PTS.khatm;
}

export function ramadanList(d: DayLog) {
  const r = d.ram;
  if (!r) return [];
  const out: string[] = [];
  if (r.fast) out.push("Fasting");
  if (r.tarawih) out.push(`Tarāwīḥ ${r.tarawih}${r.tarawihMosque ? " (mosque)" : ""}`);
  if (r.khatm) out.push(`Khatm ${r.khatm} pages`);
  if (r.sadaqa) out.push("Ṣadaqah");
  if (r.qadr) out.push("Laylat al-Qadr duʿāʾ");
  return out;
}

/** The duʿāʾ the Prophet ﷺ taught ʿĀʾishah for Laylat al-Qadr (at-Tirmidhī 3513). */
export const QADR_DUA = {
  ar: "اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنِّي",
  tr: "Allāhumma innaka ʿafuwwun tuḥibbul-ʿafwa faʿfu ʿannī",
  en: "O Allah, You are Pardoning and love to pardon, so pardon me.",
};
/** Said when breaking the fast (Abū Dāwūd 2357, ḥasan). */
export const IFTAR_DUA = {
  ar: "ذَهَبَ الظَّمَأُ وَابْتَلَّتِ الْعُرُوقُ وَثَبَتَ الْأَجْرُ إِنْ شَاءَ اللَّهُ",
  tr: "Dhahabaẓ-ẓamaʾu wabtallatil-ʿurūqu wa thabatal-ajru in shāʾ Allāh",
  en: "The thirst is gone, the veins are moistened, and the reward is certain, if Allah wills.",
};
