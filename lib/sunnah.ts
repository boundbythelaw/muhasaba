import { addDays, hijriParts, parseKey } from "./dates";

/** A day with something special in the Sunnah. `fast`: recommended, forbidden, or nothing said. */
export interface Special { k: string; id: string; title: string; n?: number; sub: string; src: string; fast: "sunnah" | "forbidden" | null; big: boolean; icon: string }

/** What makes day k special (most important first). Mondays/Thursdays are included but marked small. */
export function specialsOf(k: string): Special[] {
  const [, m, d] = hijriParts(k);
  const wd = parseKey(k).getDay();
  const out: Special[] = [];
  const add = (x: Omit<Special, "k">) => out.push({ k, ...x });
  if (m === 12 && d === 9) add({ id: "arafah", icon: "⛰️", title: "Day of ʿArafah", sub: "Fasting it expiates the sins of the year before and the year after.", src: "Muslim 1162", fast: "sunnah", big: true });
  if (m === 12 && d === 10) add({ id: "adha", icon: "🐑", title: "ʿĪd al-Aḍḥā", sub: "ʿĪd prayer, takbīr, and the sacrifice. No fasting today.", src: "al-Bukhārī 1990", fast: "forbidden", big: true });
  if (m === 12 && d >= 11 && d <= 13) add({ id: "tashriq", icon: "🍽️", title: "Days of Tashrīq", sub: "Days of eating, drinking and remembering Allah. No fasting.", src: "Muslim 1141", fast: "forbidden", big: false });
  if (m === 12 && d >= 1 && d <= 8) add({ id: "dhulhijjah", icon: "✨", title: "Dhul-Ḥijjah · day {d}", n: d, sub: "No days in which good deeds are more beloved to Allah than these ten. Say the takbīr often.", src: "al-Bukhārī 969", fast: "sunnah", big: d === 1 });
  if (m === 1 && d === 9) add({ id: "tasua", icon: "🌊", title: "Tāsūʿāʾ (9 Muḥarram)", sub: "Fast it with ʿĀshūrāʾ, as the Prophet ﷺ intended.", src: "Muslim 1134", fast: "sunnah", big: true });
  if (m === 1 && d === 10) add({ id: "ashura", icon: "🌊", title: "ʿĀshūrāʾ", sub: "Fasting it expiates the sins of the year before.", src: "Muslim 1162", fast: "sunnah", big: true });
  if (m === 1 && d !== 9 && d !== 10) add({ id: "muharram", icon: "🌙", title: "Muḥarram, the month of Allah", sub: "The best fasting after Ramaḍān is in Muḥarram.", src: "Muslim 1163", fast: "sunnah", big: false });
  if (m === 10 && d === 1) add({ id: "fitr", icon: "🎉", title: "ʿĪd al-Fiṭr", sub: "ʿĪd prayer and zakāt al-fiṭr before it. No fasting today.", src: "al-Bukhārī 1990", fast: "forbidden", big: true });
  if (m === 10 && d >= 2) add({ id: "shawwal", icon: "6️⃣", title: "Six days of Shawwāl", sub: "Ramaḍān followed by six of Shawwāl is like fasting the whole year.", src: "Muslim 1164", fast: "sunnah", big: d === 2 });
  if (m === 8 && d <= 28) add({ id: "shaban", icon: "🌙", title: "Shaʿbān", sub: "The Prophet ﷺ fasted most of Shaʿbān: deeds are raised to Allah in it.", src: "an-Nasāʾī 2357", fast: "sunnah", big: false });
  if (d >= 13 && d <= 15 && !(m === 12 && d === 13) && m !== 9) add({ id: "bid", icon: "🌕", title: "White days · {d}", n: d, sub: "Fasting three days each month (13, 14, 15) is like fasting all the time.", src: "an-Nasāʾī 2420", fast: "sunnah", big: d === 13 });
  if ((wd === 1 || wd === 4) && m !== 9 && !out.some((x) => x.fast === "forbidden")) add({ id: wd === 1 ? "monday" : "thursday", icon: "🌤️", title: wd === 1 ? "Monday" : "Thursday", sub: "Deeds are presented on Mondays and Thursdays; I love that mine are presented while I fast.", src: "at-Tirmidhī 747", fast: "sunnah", big: false });
  return out;
}

/** Special days from k for n days, for the sheet's heads-up emails. */
export function upcoming(k: string, n = 40) {
  const out: Special[] = [];
  for (let i = 0; i < n; i++) out.push(...specialsOf(addDays(k, i)).filter((s) => s.big));
  return out;
}

/** Title in the app's language. */
export const titleOf = (s: Pick<Special, "title" | "n">, tr: (k: string, p?: Record<string, string | number>) => string) => tr(s.title, { d: s.n ?? "" });
