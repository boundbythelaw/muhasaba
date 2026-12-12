import { addDays, parseKey } from "./dates";
import { postToSheet } from "./sheetSync";

/** One word with its pronunciation (IPA). */
export type Word = [string, string];
export interface VocabDay { en: Word[]; fr: Word[]; w: boolean }
export const VOCAB_DAYS = 365;

/** What the AI explains for each word. */
export interface WordInfo { w: string; lang: "en" | "fr"; pos?: string; meaning?: string; translation?: string; example?: string; forms?: string }
/** A graded piece of writing. */
export interface VocabGrade {
  score: number; out: number; verdict?: string;
  used?: { w: string; ok: boolean; note?: string }[];
  corrections?: { wrong: string; right: string; why?: string }[];
  tenses?: string; structure?: string; better?: string; tip?: string;
}
/** What's saved on the day. */
export interface VocabLog {
  n: number;
  sentences?: string; story?: string; big?: string;
  grade?: VocabGrade; bigGrade?: VocabGrade;
}

let cache: Promise<VocabDay[]> | null = null;
export function loadVocab(): Promise<VocabDay[]> {
  if (!cache) cache = fetch("/vocab.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).catch((e) => { cache = null; throw e; });
  return cache;
}

const daysBetween = (a: string, b: string) => Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / 86400000);
/** Which day of the year-long list this date is (day 1 = the start date). */
export const vocabDayNum = (start: string, date: string) => Math.max(1, Math.min(VOCAB_DAYS, daysBetween(start, date) + 1));
export const isSunday = (date: string) => parseKey(date).getDay() === 0;

/** The French tense practised each day, in turn, so all of them come back every week or so. */
export const TENSES = [
  { fr: "passé composé", en: "j'ai été, je suis allé" },
  { fr: "imparfait", en: "j'étais, j'allais" },
  { fr: "plus-que-parfait", en: "j'avais été, j'étais allé" },
  { fr: "futur simple", en: "je serai, j'irai" },
  { fr: "conditionnel présent", en: "je serais, j'irais" },
  { fr: "subjonctif présent", en: "que je sois, que j'aille" },
  { fr: "passé simple", en: "je fus, j'allai, the tense of written stories" },
  { fr: "conditionnel passé", en: "j'aurais été, je serais allé" },
  { fr: "futur antérieur", en: "j'aurai été, je serai allé" },
];
export const tenseFor = (n: number) => TENSES[(n - 1) % TENSES.length];

/** The words of the last seven days of the list, for Sunday's big story. */
export function weekWords(all: VocabDay[], n: number) {
  const from = Math.max(1, n - 6);
  return all.slice(from - 1, n).flatMap((d) => [...d.en.map((w) => ({ w: w[0], lang: "en" as const })), ...d.fr.map((w) => ({ w: w[0], lang: "fr" as const }))]);
}

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/**
 * Whether a word (or a form of it) appears in a text. Matches on the stem so conjugated verbs and plurals
 * count: "trébucher" matches "trébuché", "trébuchait"; "stumble" matches "stumbled".
 */
export function usesWord(text: string, word: string) {
  const t = strip(text);
  const w = strip(word).replace(/^(se |s'|s’)/, "");
  if (w.includes(" ")) return t.includes(w.split(" ").slice(0, 2).join(" ").slice(0, Math.max(5, w.length - 3)));
  const stem = w.length <= 4 ? w : w.replace(/(ir|er|re|e|y|s|ed|ing)$/, "").slice(0, Math.max(4, w.length - 3));
  return new RegExp(`(^|[^a-z])${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t);
}

/** Say a word out loud with the phone's own voice. */
export function speak(word: string, lang: "en" | "fr") {
  try {
    const u = new SpeechSynthesisUtterance(word);
    u.lang = lang === "fr" ? "fr-FR" : "en-GB";
    u.rate = 0.85;
    const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(lang === "fr" ? "fr" : "en"));
    if (v) u.voice = v;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* no voice on this device */ }
}

export const dictUrl = (word: string, lang: "en" | "fr") =>
  lang === "fr" ? `https://www.larousse.fr/dictionnaires/francais/${encodeURIComponent(word)}` : `https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(word.replace(/ /g, "-"))}`;

/* ---------------- AI, through your own sheet (your own Claude or Gemini key) ---------------- */

const LESSON = (n: number) => `muhasaba-vocab-lesson-${n}`;
export function cachedLesson(n: number): WordInfo[] | null {
  try { const s = localStorage.getItem(LESSON(n)); return s ? JSON.parse(s) : null; } catch { return null; }
}

type AiResult<T> = { ok: true; data: T } | { ok: false; error: string };
async function ask<T>(url: string, payload: Record<string, unknown>): Promise<AiResult<T>> {
  const r = await postToSheet(url, { vocab: payload }, true);
  if (!r.ok) return { ok: false, error: String(r.error ?? "unreachable") };
  const data = (r as unknown as { data?: T }).data;
  return data ? { ok: true, data } : { ok: false, error: "empty" };
}

/** Meanings, examples and forms (French verbs conjugated, English irregular forms) for a day's words. */
export async function fetchLesson(url: string, n: number, day: VocabDay): Promise<AiResult<WordInfo[]>> {
  const words = [...day.en.map((w) => ({ w: w[0], lang: "en" })), ...day.fr.map((w) => ({ w: w[0], lang: "fr" }))];
  const r = await ask<{ words: WordInfo[] }>(url, { mode: "lesson", words, tense: tenseFor(n).fr });
  if (!r.ok) return r;
  const list = r.data.words ?? [];
  try { localStorage.setItem(LESSON(n), JSON.stringify(list)); } catch { /* full */ }
  return { ok: true, data: list };
}

/** Strict grading of the day's sentences and story, or of Sunday's big story. */
export async function gradeWriting(url: string, mode: "daily" | "big", payload: { words: { w: string; lang: string }[]; tense: string; sentences?: string; story: string }) {
  const r = await ask<VocabGrade>(url, { mode, ...payload });
  return r;
}

/* ---------------- Review: earlier words come back, the ones you missed more often ---------------- */

const REVIEW = "muhasaba-vocab-review";
type ReviewMap = Record<string, { ok: number; miss: number; last?: string }>;
export function loadReview(): ReviewMap { try { return JSON.parse(localStorage.getItem(REVIEW) || "{}"); } catch { return {}; } }
export function markReview(word: string, ok: boolean, date: string) {
  const m = loadReview();
  const e = m[word] ?? { ok: 0, miss: 0 };
  if (ok) e.ok++; else e.miss++;
  e.last = date;
  m[word] = e;
  try { localStorage.setItem(REVIEW, JSON.stringify(m)); } catch { /* full */ }
}
/** Up to `k` words from earlier days, weighted towards the ones missed and not seen for a while. */
export function reviewPick(all: VocabDay[], n: number, date: string, k = 6) {
  if (n <= 1) return [];
  const m = loadReview();
  const pool = all.slice(0, n - 1).flatMap((d, i) => [...d.en.map((w) => ({ w, lang: "en" as const, day: i + 1 })), ...d.fr.map((w) => ({ w, lang: "fr" as const, day: i + 1 }))]);
  const weight = (x: (typeof pool)[number]) => {
    const e = m[x.w[0]];
    const age = e?.last ? Math.max(1, daysBetween(e.last, date)) : 30;
    if (e?.last === date) return 0;
    return (1 + 3 * (e?.miss ?? 0)) / (1 + (e?.ok ?? 0)) * Math.min(age, 30);
  };
  // Stable for the day: seeded by the date so the same words show all day.
  let seed = [...date].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const scored = pool.map((x) => ({ x, s: weight(x) * (0.5 + rnd()) })).filter((y) => y.s > 0).sort((a, b) => b.s - a.s);
  return scored.slice(0, k).map((y) => y.x);
}

export const prevDay = (date: string) => addDays(date, -1);
