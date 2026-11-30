import { CalculationMethod, Coordinates, HighLatitudeRule, Madhab, PrayerTimes } from "adhan";
import type { PrayerId } from "./constants";
import type { MosqueTimes } from "./types";
import { parseKey } from "./dates";

export type MethodId = "mwl" | "ummalqura" | "egypt" | "isna" | "france12";

export interface PrayerLocation {
  /** "conakry" | "brussels" | "makkah" | "madinah" | "gps" */
  id: string;
  label: string;
  lat: number;
  lng: number;
  /** IANA time zone the times are shown in. */
  tz: string;
  /** "auto" picks Umm al-Qura in Saudi Arabia and Muslim World League elsewhere. */
  method: MethodId | "auto";
}

export const PRESETS: PrayerLocation[] = [
  { id: "conakry", label: "Conakry", lat: 9.6412, lng: -13.5784, tz: "Africa/Conakry", method: "auto" },
  { id: "brussels", label: "Bruxelles", lat: 50.8503, lng: 4.3517, tz: "Europe/Brussels", method: "auto" },
  { id: "makkah", label: "Makkah", lat: 21.4225, lng: 39.8262, tz: "Asia/Riyadh", method: "auto" },
  { id: "madinah", label: "Madinah", lat: 24.4672, lng: 39.6111, tz: "Asia/Riyadh", method: "auto" },
];

export const DEFAULT_LOCATION = PRESETS[0];

export const METHOD_NAME: Record<MethodId, string> = {
  mwl: "Muslim World League",
  ummalqura: "Umm al-Qura (Makkah)",
  egypt: "Egyptian Authority",
  isna: "ISNA (North America)",
  france12: "UOIF 12° (France)",
};

const inSaudi = (lat: number, lng: number) => lat > 16 && lat < 32.5 && lng > 34.5 && lng < 55.7;

export function resolveMethod(loc: PrayerLocation): MethodId {
  if (loc.method !== "auto") return loc.method;
  return inSaudi(loc.lat, loc.lng) ? "ummalqura" : "mwl";
}

function params(m: MethodId) {
  switch (m) {
    case "ummalqura": return CalculationMethod.UmmAlQura();
    case "egypt": return CalculationMethod.Egyptian();
    case "isna": return CalculationMethod.NorthAmerica();
    case "france12": { const p = CalculationMethod.Other(); p.fajrAngle = 12; p.ishaAngle = 12; return p; }
    default: return CalculationMethod.MuslimWorldLeague();
  }
}

export type DayTimes = Record<PrayerId | "sunrise", Date>;

/** Prayer times for a calendar day at a location (computed on the phone, works offline). */
export function timesFor(dateKey: string, loc: PrayerLocation, asr: "standard" | "hanafi"): DayTimes {
  const coords = new Coordinates(loc.lat, loc.lng);
  const p = params(resolveMethod(loc));
  p.madhab = asr === "hanafi" ? Madhab.Hanafi : Madhab.Shafi;
  // Short summer nights in Belgium and further north need a rule for Fajr and Isha.
  if (Math.abs(loc.lat) > 45) p.highLatitudeRule = HighLatitudeRule.recommended(coords);
  const t = new PrayerTimes(coords, parseKey(dateKey), p);
  return { subh: t.fajr, sunrise: t.sunrise, dhuhr: t.dhuhr, asr: t.asr, maghrib: t.maghrib, isha: t.isha };
}

export const fmtTime = (d: Date, tz: string) => {
  try {
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  } catch {
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }
};

/** "1 h 12 min" / "38 min" */
export function untilText(ms: number, lang: "en" | "fr") {
  const m = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(m / 60), r = m % 60;
  if (lang === "fr") return h ? `${h} h ${String(r).padStart(2, "0")}` : `${r} min`;
  return h ? `${h}h ${String(r).padStart(2, "0")}m` : `${r} min`;
}

/** The next prayer from now (rolling over to tomorrow's Subh after Isha). */
export function nextPrayer(today: string, tomorrow: string, loc: PrayerLocation, asr: "standard" | "hanafi", now = new Date()) {
  const order: PrayerId[] = ["subh", "dhuhr", "asr", "maghrib", "isha"];
  const t = timesFor(today, loc, asr);
  for (const id of order) if (t[id].getTime() > now.getTime()) return { id, at: t[id], tomorrow: false };
  return { id: "subh" as PrayerId, at: timesFor(tomorrow, loc, asr).subh, tomorrow: true };
}

/** The prayer whose time is running now (null before Subh). */
export function currentPrayer(t: DayTimes, now = new Date()): PrayerId | null {
  const order: PrayerId[] = ["isha", "maghrib", "asr", "dhuhr", "subh"];
  for (const id of order) if (t[id].getTime() <= now.getTime()) {
    if (id === "subh" && t.sunrise.getTime() <= now.getTime()) return null;
    return id;
  }
  return null;
}

/* ---------- Your mosque's own times ---------- */

/** UTC offset (ms) of a time zone at a moment. */
function tzOffset(at: number, tz: string) {
  try {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
  } catch { return -new Date(at).getTimezoneOffset() * 60000; }
}
/** "HH:MM" on a calendar day, in the place's time zone. */
export function atTime(dateKey: string, hm: string, tz: string): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || "");
  if (!m) return null;
  const [y, mo, d] = dateKey.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, +m[1], +m[2]);
  return new Date(guess - tzOffset(guess, tz));
}

export interface MosqueDay {
  /** Adhan times: the mosque's when set, otherwise calculated. */
  times: DayTimes;
  /** Iqāma (when the prayer starts in the mosque), only where the mosque times are set. */
  iqama: Partial<Record<PrayerId, Date>>;
  /** Which adhan times come from the mosque instead of the calculation. */
  fromMosque: Partial<Record<PrayerId, boolean>>;
  name?: string;
}

const isFri = (k: string) => parseKey(k).getDay() === 5;

/** The day's times with your mosque's timetable applied (Friday Dhuhr uses the Jumuʿah time if set). */
export function mosqueDay(dateKey: string, loc: PrayerLocation, asr: "standard" | "hanafi", mosque?: MosqueTimes, men = true): MosqueDay {
  const times = { ...timesFor(dateKey, loc, asr) };
  const iqama: Partial<Record<PrayerId, Date>> = {};
  const fromMosque: Partial<Record<PrayerId, boolean>> = {};
  if (!mosque) return { times, iqama, fromMosque };
  for (const id of ["subh", "dhuhr", "asr", "maghrib", "isha"] as PrayerId[]) {
    const cfg = id === "dhuhr" && men && isFri(dateKey) && mosque.p.jumuah ? mosque.p.jumuah : mosque.p[id];
    if (!cfg) continue;
    const a = cfg.adhan ? atTime(dateKey, cfg.adhan, loc.tz) : null;
    if (a) { times[id] = a; fromMosque[id] = true; }
    const q = cfg.iqama;
    const iq = typeof q === "number" && q > 0 ? new Date(times[id].getTime() + q * 60000) : typeof q === "string" ? atTime(dateKey, q, loc.tz) : null;
    if (iq) iqama[id] = iq;
  }
  return { times, iqama, fromMosque, name: mosque.name };
}

/** Next prayer with the mosque's times: counts down to the iqāma when there is one. */
export function nextPrayerAt(today: string, tomorrow: string, loc: PrayerLocation, asr: "standard" | "hanafi", mosque?: MosqueTimes, men = true, now = new Date()) {
  const order: PrayerId[] = ["subh", "dhuhr", "asr", "maghrib", "isha"];
  const d = mosqueDay(today, loc, asr, mosque, men);
  for (const id of order) {
    const at = d.times[id], iq = d.iqama[id];
    if ((iq ?? at).getTime() > now.getTime()) return { id, at, iqama: iq, tomorrow: false };
  }
  const t = mosqueDay(tomorrow, loc, asr, mosque, men);
  return { id: "subh" as PrayerId, at: t.times.subh, iqama: t.iqama.subh, tomorrow: true };
}
