import type { DayLog } from "./types";
import { REV_PTS_MAX, REV_PTS_PER_PAGE } from "./constants";
import { ramadanList, ramadanPoints } from "./ramadan";

const revCount = (d: DayLog) => (d.rev ?? []).reduce((n, r) => n + Math.max(0, r.to - r.from + 1), 0);
export const revBonus = (d: DayLog) => Math.min(REV_PTS_MAX, revCount(d) * REV_PTS_PER_PAGE);
/** Tathbīt: 10× memorised + 10× read = +5 (partial counts). */
export const TATHBIT_PTS = 5;
export const tathbitBonus = (d: DayLog) => (d.tathbit?.page ? ((Math.min(10, d.tathbit.mem) + Math.min(10, d.tathbit.read)) / 20) * TATHBIT_PTS : 0);

/** Voluntary acts: they only ever add, and are kept apart from the /100 score. */
export interface BonusLog {
  tahajjud: boolean;
  witr: boolean;
  duha: boolean;
  adhkarAm: boolean;
  adhkarPm: boolean;
  fast: boolean;
  /** Friday only. */
  kahf: boolean;
  rawatib: Record<RawatibId, boolean>;
}

export type RawatibId = "fajr" | "dhuhrBefore" | "dhuhrAfter" | "maghrib" | "isha";

/** The 12 sunnah rawātib (Umm Ḥabībah's hadith): 2 before Fajr, 4 before Dhuhr, 2 after, 2 after Maghrib, 2 after Isha. */
export const RAWATIB: { id: RawatibId; label: string; rakat: number }[] = [
  { id: "fajr", label: "2 before Subh", rakat: 2 },
  { id: "dhuhrBefore", label: "4 before Dhuhr", rakat: 4 },
  { id: "dhuhrAfter", label: "2 after Dhuhr", rakat: 2 },
  { id: "maghrib", label: "2 after Maghrib", rakat: 2 },
  { id: "isha", label: "2 after Isha", rakat: 2 },
];

export const BONUS_ITEMS: { id: Exclude<keyof BonusLog, "rawatib">; label: string; sub: string; pts: number; ar: string; friday?: boolean }[] = [
  { id: "kahf", label: "Sūrat al-Kahf", sub: "Friday sunnah: a light between the two Fridays", pts: 5, ar: "سورة الكهف", friday: true },
  { id: "tahajjud", label: "Tahajjud", sub: "Night prayer before Subh", pts: 5, ar: "التهجد" },
  { id: "witr", label: "Witr", sub: "", pts: 5, ar: "الوتر" },
  { id: "duha", label: "Ḍuḥā", sub: "Forenoon prayer", pts: 5, ar: "الضحى" },
  { id: "adhkarAm", label: "Morning adhkār", sub: "", pts: 2.5, ar: "أذكار الصباح" },
  { id: "adhkarPm", label: "Evening adhkār", sub: "", pts: 2.5, ar: "أذكار المساء" },
  { id: "fast", label: "Voluntary fast", sub: "Monday, Thursday, white days…", pts: 5, ar: "صيام" },
];

export const RAWATIB_PTS = 5;
export const BONUS_MAX = BONUS_ITEMS.filter((b) => !b.friday).reduce((n, b) => n + b.pts, 0) + RAWATIB_PTS + REV_PTS_MAX + 5;

export function blankBonus(): BonusLog {
  return { tahajjud: false, witr: false, duha: false, adhkarAm: false, adhkarPm: false, fast: false, kahf: false,
    rawatib: { fajr: false, dhuhrBefore: false, dhuhrAfter: false, maghrib: false, isha: false } };
}

export function normalizeBonus(b?: Partial<BonusLog> | null): BonusLog {
  const z = blankBonus();
  return { ...z, ...(b ?? {}), rawatib: { ...z.rawatib, ...(b?.rawatib ?? {}) } };
}

export const rakatDone = (b: BonusLog) => RAWATIB.reduce((n, r) => n + (b.rawatib[r.id] ? r.rakat : 0), 0);

/** Friday: ghusl, going early (brothers), the last-hour duʿāʾ, and 100 ṣalawāt. Kahf stays in the bonus list. */
export interface JumuaLog { ghusl: boolean; early: boolean; duaHour: boolean }
export const JUMUA_PTS = { ghusl: 2, early: 3, duaHour: 2.5, salawat: 2.5 } as const;
export const SALAWAT_GOAL = 100;
export function jumuaPoints(d: DayLog) {
  const j = d.jumua;
  let n = 0;
  if (j) n += (j.ghusl ? JUMUA_PTS.ghusl : 0) + (j.early ? JUMUA_PTS.early : 0) + (j.duaHour ? JUMUA_PTS.duaHour : 0);
  if (j && (d.dhikr?.salawat ?? 0) >= SALAWAT_GOAL) n += JUMUA_PTS.salawat;
  return n;
}

export function bonusPoints(d: DayLog) {
  const b = d.bonus;
  return BONUS_ITEMS.reduce((n, it) => n + (b[it.id] ? it.pts : 0), 0) + (rakatDone(b) / 12) * RAWATIB_PTS + revBonus(d) + tathbitBonus(d) + ramadanPoints(d) + jumuaPoints(d);
}

/** Plain-English list for the sheet, e.g. "Tahajjud, Witr, Rawātib 8/12". */
export function bonusList(d: DayLog) {
  const out = BONUS_ITEMS.filter((it) => d.bonus[it.id]).map((it) => it.label);
  const r = rakatDone(d.bonus);
  if (r) out.push(`Rawātib ${r}/12`);
  if (d.tathbit?.page && (d.tathbit.mem || d.tathbit.read)) out.push(`Tathbīt p.${d.tathbit.page} ${d.tathbit.mem}+${d.tathbit.read}/20`);
  out.push(...ramadanList(d));
  if (d.jumua?.ghusl) out.push("Ghusl (Jumuʿah)");
  if (d.jumua?.early) out.push("Early to Jumuʿah");
  if (d.jumua?.duaHour) out.push("Last-hour duʿāʾ");

  return out.join(", ");
}
