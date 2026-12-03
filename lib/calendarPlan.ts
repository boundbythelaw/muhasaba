import type { PrayerId } from "./constants";
import { prayerName } from "./constants";
import { addDays } from "./dates";
import { atTime, mosqueDay } from "./prayerTimes";
import type { Prefs } from "./types";

/** What goes into Google Calendar each day. Times are worked out here (with your mosque's times). */
export interface CalPrefs {
  on: boolean;
  prayers: boolean;
  adhkar: boolean;
  hifz?: { at: string; min: number } | null;
  walk?: { at: string; min: number } | null;
  work?: { at: string; min: number } | null;
}
export const CAL_DEFAULT: CalPrefs = { on: false, prayers: true, adhkar: true, hifz: null, walk: null, work: null };

export interface CalEvent { t: string; s: number; e: number; k: "prayer" | "adhkar" | "hifz" | "walk" | "work"; r?: number }

const PR: PrayerId[] = ["subh", "dhuhr", "asr", "maghrib", "isha"];
const ICON: Record<PrayerId, string> = { subh: "🌅", dhuhr: "☀️", asr: "🌤", maghrib: "🌇", isha: "🌙" };

export function dayPlan(date: string, prefs: Prefs, cal: CalPrefs): CalEvent[] {
  const loc = prefs.prayerLoc, tz = loc.tz;
  const men = prefs.gender !== "f";
  const md = mosqueDay(date, loc, prefs.asr, prefs.mosque?.[loc.id], men);
  const ev: CalEvent[] = [];
  const min = 60000;
  if (cal.prayers) {
    for (const id of PR) {
      const n = prayerName(id, date, prefs.gender);
      const start = (md.iqama[id] ?? md.times[id]).getTime();
      const jumuah = n.en === "Jumuʿah";
      ev.push({ t: `${ICON[id]} ${n.en}${md.iqama[id] ? " · iqāma" : ""}`, s: start, e: start + (jumuah ? 45 : 20) * min, k: "prayer", r: md.iqama[id] ? 15 : 10 });
    }
  }
  if (cal.adhkar) {
    const am = (md.iqama.subh ?? md.times.subh).getTime() + 15 * min;
    ev.push({ t: "☀️ Morning adhkār", s: am, e: Math.max(am + 15 * min, md.times.sunrise.getTime()), k: "adhkar", r: 0 });
    const pm = (md.iqama.asr ?? md.times.asr).getTime() + 15 * min;
    ev.push({ t: "🌙 Evening adhkār", s: pm, e: Math.max(pm + 15 * min, md.times.maghrib.getTime()), k: "adhkar", r: 0 });
  }
  const block = (b: { at: string; min: number } | null | undefined, t: string, k: CalEvent["k"]) => {
    const s = b && atTime(date, b.at, tz);
    if (s && b!.min > 0) ev.push({ t, s: s.getTime(), e: s.getTime() + b!.min * min, k, r: 10 });
  };
  block(cal.hifz, "📖 Ḥifẓ", "hifz");
  block(cal.walk, "🚶 Walk", "walk");
  block(cal.work, "💼 Productive time", "work");
  return ev.sort((a, b) => a.s - b.s);
}

/** Today and tomorrow, ready to send to the sheet. */
export const planFor = (today: string, prefs: Prefs, cal: CalPrefs) =>
  [today, addDays(today, 1)].map((date) => ({ date, events: dayPlan(date, prefs, cal) }));
