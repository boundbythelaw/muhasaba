/**
 * The language academy: a 365-day French & English programme for storytelling.
 * Words come from the year-long list (public/vocab.json); everything else (rich entries, grammar lessons,
 * exercises, model stories, exams, grading) is written by the AI in your own sheet and saved on the day,
 * so it syncs and is never regenerated once made.
 */
import { addDays, parseKey } from "./dates";
import { postToSheet } from "./sheetSync";
import type { DayLog, Prefs } from "./types";
import type { VocabDay } from "./vocab";

export type L = "en" | "fr";
export const LANGS: L[] = ["en", "fr"];

/* ------------------------------------------------------------------ content written by the AI */

export interface Entry {
  w: string; lang: L; pos?: string; level?: string; ipa?: string; say?: string;
  defEn?: string; defFr?: string; translation?: string;
  synonyms?: { w: string; nuance?: string }[]; antonyms?: string[]; collocations?: string[]; family?: string[];
  register?: string; mistakes?: string;
  examples?: string[]; conversation?: string; literary?: string; everyday?: string;
  verb?: {
    group?: string; aux?: string; pp?: string; ppr?: string; irregular?: boolean; reflexive?: string; prep?: string;
    forms?: string; transitive?: string; phrasal?: string[]; tenses?: { form: string; example: string; common?: string }[];
  };
  noun?: { gender?: string; article?: string; plural?: string; fem?: string; agreement?: string; examples?: string[] };
}
export interface ConjTable { verb: string; tenses: { name: string; use?: string; forms: string[] }[]; contrast?: string[] }
export interface Concept {
  title: string; meaning?: string; form?: string; when?: string; whenNot?: string; exceptions?: string; mistakes?: string;
  versus?: string; conversation?: string[]; story?: string[]; en?: string;
}
export interface Exercises {
  recall: { id: string; lang: L; def: string; answer: string; alts?: string[] }[];
  blanks: { id: string; lang: L; text: string; answer: string; alts?: string[]; hint?: string }[];
  conj: { id: string; verb: string; person: string; tense: string; context?: string; answer: string; alts?: string[] }[];
  open: { id: string; type: string; lang: L; instruction: string; prompt: string }[];
}
export interface Stories {
  model: Record<L, { title?: string; genre?: string; text: string }>;
  task: Record<L, string>;
  technique?: { name: string; explain?: string; example?: string; exercise?: string };
  speak?: { shadow?: Partial<Record<L, string[]>>; readAloud?: Partial<Record<L, string>>; topic?: Partial<Record<L, string>>; challenge?: Partial<Record<L, string>> };
}
export interface Mistake { wrong: string; right: string; why?: string; kind?: "error" | "style" }
export interface Check { score: number; ok?: boolean; corrected?: string; explain?: string; better?: string; mistakes?: Mistake[] }
export const RUBRIC: { k: string; label: string; max: number }[] = [
  { k: "grammar", label: "Grammar & conjugation", max: 25 },
  { k: "vocab", label: "Vocabulary", max: 20 },
  { k: "sentences", label: "Sentence construction", max: 20 },
  { k: "structure", label: "Narrative structure & buildup", max: 15 },
  { k: "coherence", label: "Coherence & transitions", max: 10 },
  { k: "style", label: "Style & originality", max: 5 },
  { k: "spelling", label: "Spelling & punctuation", max: 5 },
];
export interface Grade100 {
  total: number; cats?: Record<string, number>; verdict?: string; mistakes?: Mistake[];
  natural?: string[]; sophisticated?: string[]; polished?: string; weaknesses?: string[]; followUp?: string[];
  words?: { w: string; ok: boolean; note?: string }[];
}
export interface SpeechFeedback { transcript: string; repeated?: string[]; fillers?: string[]; errors?: Mistake[]; unnatural?: string[]; hesitations?: string; summary?: string }
export interface Exam {
  recall: Exercises["recall"]; conj: Exercises["conj"]; correction: { id: string; lang: L; wrong: string; answer: string }[];
  building: { id: string; lang: L; prompt: string }[];
  story: Record<L, { prompt: string; words: string[]; grammar: string[]; min: number; max: number }>;
  oral: Partial<Record<L, string>>;
}

/* ------------------------------------------------------------------ what's saved on each day */

export interface ExResult { ok?: boolean; almost?: boolean; check?: Check }
export interface LessonLog {
  ws: [string, L][];
  words?: Partial<Record<L, Entry[]>>;
  grammar?: Partial<Record<L, Concept>>;
  ex?: Exercises; more?: Exercises["open"];
  st?: Stories;
  conj?: Record<string, ConjTable>;
  ans?: Record<string, string>;
  res?: Record<string, ExResult>;
  story?: Partial<Record<L, string>>;
  /** First grade = the original score, later ones = revisions. */
  grades?: Partial<Record<L, Grade100[]>>;
  /** Spoken answers: "en-topic", "fr-retell"… → transcript feedback. */
  speech?: Record<string, SpeechFeedback>;
  done?: boolean;
}
export interface ExamLog { week: number; content?: Exam; ans?: Record<string, string>; res?: Record<string, ExResult>; story?: Partial<Record<L, string>>; grades?: Partial<Record<L, Grade100[]>>; oral?: Partial<Record<L, SpeechFeedback>>; done?: boolean }
export type Skill = "rec" | "recall" | "spell" | "use";
export interface ReviewEntry { w: string; lang: L; k: Skill; ok: boolean }
export interface LangDay { lessons?: Record<string, LessonLog>; exam?: ExamLog; rev?: ReviewEntry[]; speakMin?: number }

/* ------------------------------------------------------------------ curriculum */

export const FR_MONTHS: { theme: string; points: string[] }[] = [
  { theme: "Structure de la phrase, présent, articles, genre, nombre et accord", points: ["La phrase simple : sujet, verbe, complément", "Le présent des verbes du 1er groupe", "Le présent des verbes des 2e et 3e groupes", "Être, avoir, aller, faire au présent", "Articles définis, indéfinis et partitifs", "Le genre des noms", "Le pluriel des noms et des adjectifs", "L'accord de l'adjectif", "La négation", "La phrase interrogative"] },
  { theme: "Passé composé, être et avoir, accord du participe passé, verbes pronominaux", points: ["Former le passé composé", "Être ou avoir : le choix de l'auxiliaire", "Les participes passés irréguliers", "Accord du participe passé avec être", "Accord du participe passé avec avoir (COD placé avant)", "Les verbes pronominaux au présent", "Les verbes pronominaux au passé composé", "Accord du participe passé des verbes pronominaux"] },
  { theme: "L'imparfait et la distinction imparfait / passé composé", points: ["Former l'imparfait", "L'imparfait de description et d'habitude", "Imparfait ou passé composé : le décor et l'action", "Imparfait ou passé composé : durée et événement", "Raconter un souvenir au passé", "Les marqueurs de temps du récit"] },
  { theme: "Plus-que-parfait, futur proche, futur simple, futur antérieur", points: ["Le plus-que-parfait : formation", "Le plus-que-parfait : l'antériorité dans le passé", "Le futur proche", "Le futur simple : formation et radicaux irréguliers", "Futur simple ou futur proche", "Le futur antérieur", "Les marqueurs du futur"] },
  { theme: "Conditionnel présent et passé, hypothèses avec si", points: ["Le conditionnel présent : formation", "Le conditionnel : politesse, souhait, conseil", "Le conditionnel passé : regret et reproche", "Si + présent, futur", "Si + imparfait, conditionnel présent", "Si + plus-que-parfait, conditionnel passé", "Le conditionnel de l'information non confirmée"] },
  { theme: "Subjonctif présent et passé, déclencheurs, subjonctif ou indicatif", points: ["Le subjonctif présent : formation", "Les subjonctifs irréguliers", "Après les verbes de volonté et de sentiment", "Après il faut que et les tournures impersonnelles", "Après les conjonctions (bien que, pour que, avant que…)", "Subjonctif ou indicatif : penser, croire, espérer", "Le subjonctif passé"] },
  { theme: "Passé simple et passé antérieur, la narration littéraire", points: ["Le passé simple : formation (1er groupe)", "Le passé simple des verbes irréguliers", "Passé simple et imparfait dans le récit littéraire", "Le passé antérieur", "Reconnaître le subjonctif imparfait et plus-que-parfait", "Écrire un récit au passé simple"] },
  { theme: "Concordance des temps, discours direct et indirect", points: ["La concordance des temps : le principe", "La concordance avec le subjonctif", "Discours direct et indirect au présent", "Discours indirect au passé : les changements de temps", "Les changements d'expressions de temps et de lieu", "L'interrogation indirecte"] },
  { theme: "COD, COI, pronoms relatifs, en, y et place des pronoms", points: ["Les pronoms COD", "Les pronoms COI", "Le pronom en", "Le pronom y", "La place des doubles pronoms", "Les pronoms relatifs qui, que, où, dont", "Lequel, auquel, duquel", "Les pronoms à l'impératif"] },
  { theme: "Voix passive, gérondif, participe présent et subordonnées", points: ["La voix passive", "Passif ou actif : quand choisir", "Le gérondif", "Le participe présent et l'adjectif verbal", "Les subordonnées de temps", "La cause et la conséquence", "Le but, l'opposition et la concession"] },
  { theme: "Connecteurs logiques, figures de style, syntaxe et registres", points: ["Les connecteurs logiques", "Construire un paragraphe argumenté", "Comparaison et métaphore", "Anaphore, gradation, antithèse", "L'ordre des mots et l'inversion", "Les registres familier, courant et soutenu", "La mise en relief (c'est… qui, ce que… c'est)"] },
  { theme: "Grammaire avancée, expression littéraire et révision", points: ["Révision : les temps du passé", "Révision : subjonctif et conditionnel", "Révision : pronoms et accords", "Le style indirect libre", "Nuances et précision lexicale", "Rythme et sonorité de la phrase", "Révision générale"] },
];
export const EN_TOPICS = [
  "Sentence structure: subject, verb, object", "Subject–verb agreement", "Articles: a, an, the and the zero article", "Determiners and quantifiers",
  "Present simple vs present continuous", "Past simple vs past continuous", "Present perfect simple vs continuous", "Past perfect simple and continuous",
  "Future forms: will, going to, present continuous", "Future continuous and future perfect", "Modals of ability and permission", "Modals of obligation and advice",
  "Modals of deduction (must have, can't have)", "Zero and first conditionals", "Second and third conditionals", "Mixed conditionals, wish and if only",
  "Reported speech: statements", "Reported questions and commands", "The passive in all tenses", "Causative have / get something done",
  "Defining and non-defining relative clauses", "Participle clauses", "Gerunds and infinitives", "Inversion for emphasis",
  "Cleft sentences and emphatic structures", "Prepositions of time, place and movement", "Dependent prepositions", "Collocations",
  "Phrasal verbs in storytelling", "Idiomatic expressions", "Linking words and discourse markers", "Fronting and ellipsis",
  "Punctuation: commas, semicolons, colons, dashes", "Registers: formal, conversational, literary", "Narrative tenses working together", "Revision and personal style",
];
export const GENRES = ["Adventure", "Mystery", "Fantasy", "Psychological suspense", "Science fiction", "Historical fiction", "Everyday experience", "Personal development", "Philosophical reflection", "Humour"];
export const TECHNIQUES = [
  "Opening hooks", "Exposition", "Character development", "Setting", "Atmosphere", "Conflict", "Rising action", "Suspense",
  "Foreshadowing", "Pacing", "Climax", "Resolution", "Plot twists", "Dialogue", "Emotional impact", "Show, don't tell",
  "Narrative perspective", "Sensory description", "Sentence rhythm", "Metaphors and similes", "Effective endings",
  "Turning a personal experience into a story",
];
export const OPEN_TYPES: { k: string; label: string }[] = [
  { k: "transform", label: "Tense transformation" }, { k: "correct", label: "Error correction" }, { k: "expand", label: "Sentence expansion" },
  { k: "combine", label: "Sentence combination" }, { k: "restructure", label: "Restructuring (registers)" }, { k: "translate", label: "Translation" },
  { k: "connect", label: "Connectors & transitions" }, { k: "paragraph", label: "Paragraph construction" }, { k: "free", label: "Free writing" },
];

const monthOf = (n: number) => Math.min(11, Math.floor(((n - 1) / 365) * 12));
export function frPoint(n: number) {
  const m = monthOf(n), mo = FR_MONTHS[m];
  const first = Math.floor((m * 365) / 12) + 1, len = Math.floor(((m + 1) * 365) / 12) - first + 1;
  const i = Math.min(mo.points.length - 1, Math.floor(((n - first) / len) * mo.points.length));
  return { month: m + 1, theme: mo.theme, point: mo.points[Math.max(0, i)] };
}
export const enPoint = (n: number) => EN_TOPICS[Math.min(EN_TOPICS.length - 1, Math.floor(((n - 1) * EN_TOPICS.length) / 365))];
export const genreOf = (n: number) => GENRES[(n - 1) % GENRES.length];
export const techniqueOf = (n: number) => TECHNIQUES[(n - 1) % TECHNIQUES.length];
/** Model stories grow from ~80–150 words to ~300–400 by the end of the year. */
export const storyLen = (n: number) => { const a = Math.round(80 + (n / 365) * 220); return [a, a + 70] as const; };
/** Daily speaking: 1–2 minutes a language at first, up to 5–10. */
export const speakMins = (n: number) => { const a = 1 + Math.floor((n / 365) * 4); return [a, a * 2] as const; };
/** Sunday story length by quarter. */
export function examLen(n: number) {
  const q = Math.min(3, Math.floor(((n - 1) / 365) * 4));
  return ([[200, 300], [300, 500], [500, 800], [800, 1200]] as const)[q];
}
/** Three open exercises a day, in turn, alternating languages; "more" gives the next three. */
export function openTypes(n: number, extra = 0) {
  return [0, 1, 2].map((k) => {
    const i = (n * 3 + k + extra * 3) % OPEN_TYPES.length;
    return { ...OPEN_TYPES[i], lang: ((n + k + extra) % 2 ? "fr" : "en") as L };
  });
}

/* ------------------------------------------------------------------ progression */

export const isSun = (date: string) => parseKey(date).getDay() === 0;
const daysBetween = (a: string, b: string) => Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / 86400000);

/** Every lesson log across the days (a lesson may have been started one day and finished the next). */
export function allLessons(days: Record<string, DayLog>) {
  const out: { date: string; n: number; log: LessonLog }[] = [];
  for (const [date, d] of Object.entries(days)) for (const [k, log] of Object.entries(d.vocab?.lessons ?? {})) out.push({ date, n: Number(k), log });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n));
}
export function doneSet(days: Record<string, DayLog>) {
  return new Set(allLessons(days).filter((x) => x.log.done).map((x) => x.n));
}
/** The lesson to work on: one started and not finished, or the next after the last finished. */
export function currentLesson(days: Record<string, DayLog>, today: string) {
  const all = allLessons(days);
  const done = new Set(all.filter((x) => x.log.done).map((x) => x.n));
  const open = all.filter((x) => !x.log.done && !done.has(x.n)).map((x) => x.n);
  const todays = Object.keys(days[today]?.vocab?.lessons ?? {}).map(Number);
  if (open.length) return Math.min(...open);
  if (todays.length && todays.every((n) => done.has(n))) return Math.max(...todays); // today's is finished
  return Math.min(365, (done.size ? Math.max(...done) : 0) + 1);
}
/** How many lessons behind the calendar you are (missed days can be caught up, never lost). */
export function behind(days: Record<string, DayLog>, start: string, today: string) {
  // Lessons due before today (today's own lesson isn't late yet).
  const expected = Math.max(0, Math.min(365, daysBetween(start, today)));
  return Math.max(0, expected - doneSet(days).size);
}
/** Words of a lesson, with words you've marked as already mastered swapped for their replacement. */
export function lessonWords(all: VocabDay[], n: number, prefs: Prefs): [string, L][] {
  const d = all[n - 1];
  if (!d) return [];
  const sw = prefs.vocabSwap ?? {};
  return [...d.en.map((w) => [sw[w[0]] ?? w[0], "en"] as [string, L]), ...d.fr.map((w) => [sw[w[0]] ?? w[0], "fr"] as [string, L])];
}
export const ipaOf = (all: VocabDay[], w: string) => all.flatMap((d) => [...d.en, ...d.fr]).find((x) => x[0] === w)?.[1];
export function findLesson(days: Record<string, DayLog>, n: number) {
  const hits = allLessons(days).filter((x) => x.n === n);
  return hits.find((x) => x.log.done) ?? hits[hits.length - 1];
}
/** Lessons finished in the week up to this Sunday (for the exam). */
export function weekLessons(days: Record<string, DayLog>, sunday: string) {
  const from = addDays(sunday, -6);
  const got = allLessons(days).filter((x) => x.log.done && x.date >= from && x.date <= sunday);
  return [...new Map(got.map((x) => [x.n, x])).values()];
}
export const weekNo = (start: string, date: string) => Math.max(1, Math.floor(daysBetween(start, date) / 7) + 1);

/* ------------------------------------------------------------------ answers with one right answer */

const norm = (s: string) => s.trim().toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").replace(/[.!?]+$/, "");
const bare = (s: string) => norm(s).normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Exact (spelling, accents, agreement) = right; right except accents = almost (still counted wrong). */
export function checkAnswer(given: string, answer: string, alts: string[] = []): ExResult {
  const g = norm(given);
  if (!g) return {};
  const ok = [answer, ...alts].some((a) => norm(a) === g);
  if (ok) return { ok: true };
  const almost = [answer, ...alts].some((a) => bare(a) === bare(given));
  return { ok: false, almost };
}

/* ------------------------------------------------------------------ spaced repetition */

export const INTERVALS = [1, 3, 7, 14, 30, 60, 90];
export interface WordState {
  w: string; lang: L; n: number; stage: number; due: string; last: string;
  skills: Record<Skill, { ok: number; miss: number }>; misses: number; entry?: Entry;
}
/**
 * Where every word stands, worked out from the days themselves (so it follows you to any device): a word
 * enters when its lesson is finished, comes back after 1, 3, 7, 14, 30, 60, 90 days, moves on when you get it
 * right and drops back when you miss it.
 */
export function srs(days: Record<string, DayLog>) {
  const map = new Map<string, WordState>();
  const empty = () => ({ rec: { ok: 0, miss: 0 }, recall: { ok: 0, miss: 0 }, spell: { ok: 0, miss: 0 }, use: { ok: 0, miss: 0 } });
  for (const date of Object.keys(days).sort()) {
    const v = days[date].vocab;
    if (!v) continue;
    for (const [k, log] of Object.entries(v.lessons ?? {})) {
      if (!log.done) continue;
      for (const [w, lang] of log.ws ?? []) {
        if (map.has(lang + w)) continue;
        const entry = log.words?.[lang]?.find((e) => e.w.toLowerCase() === w.toLowerCase());
        map.set(lang + w, { w, lang, n: Number(k), stage: 0, due: addDays(date, 1), last: date, skills: empty(), misses: 0, entry });
      }
    }
    for (const r of v.rev ?? []) {
      const s = map.get(r.lang + r.w);
      if (!s) continue;
      s.skills[r.k][r.ok ? "ok" : "miss"]++;
      s.last = date;
      if (r.ok) s.stage = Math.min(INTERVALS.length - 1, s.stage + 1);
      else { s.stage = Math.max(0, s.stage - 2); s.misses++; }
      s.due = addDays(date, r.ok ? INTERVALS[s.stage] : 1);
    }
  }
  return [...map.values()];
}
/** Mastered only when you can recall it, spell it and use it, and it has lasted 60 days, not just recognised. */
export const mastered = (s: WordState) => s.stage >= 5 && s.skills.recall.ok > 0 && s.skills.spell.ok > 0 && s.skills.use.ok > 0;
/** What to test next for a word: recognise it, then recall it from its meaning, spell it from its sound, use it. */
export function skillFor(s: WordState): Skill {
  if (!s.skills.rec.ok) return "rec";
  if (!s.entry?.defEn && !s.entry?.defFr) return "rec";
  if (!s.skills.recall.ok || s.stage <= 1) return "recall";
  if (!s.skills.spell.ok || s.stage === 2) return "spell";
  return s.stage % 2 ? "use" : "recall";
}

/* ------------------------------------------------------------------ mistakes notebook */

export interface Weak { what: string; right: string; why?: string; times: number; last: string; kind: "word" | "grammar" | "conjugation" }
/** Everything you got wrong, grouped, most frequent first: fed back into the next lessons. */
export function weaknesses(days: Record<string, DayLog>) {
  const m = new Map<string, Weak>();
  const add = (what: string, right: string, why: string | undefined, date: string, kind: Weak["kind"]) => {
    const k = kind + norm(right);
    const e = m.get(k);
    if (e) { e.times++; if (date > e.last) { e.last = date; e.what = what; } } else m.set(k, { what, right, why, times: 1, last: date, kind });
  };
  for (const { date, log } of allLessons(days)) {
    const ex = log.ex;
    for (const [id, r] of Object.entries(log.res ?? {})) {
      if (r.ok !== false) continue;
      const c = ex?.conj.find((x) => x.id === id);
      if (c) { add(`${c.verb} · ${c.person} · ${c.tense}: ${log.ans?.[id] ?? ""}`, c.answer, undefined, date, "conjugation"); continue; }
      const b = ex?.blanks.find((x) => x.id === id) ?? ex?.recall.find((x) => x.id === id);
      if (b) add(log.ans?.[id] ?? "", b.answer, "text" in b ? b.text : b.def, date, "word");
    }
    for (const lg of LANGS) for (const g of log.grades?.[lg] ?? []) for (const mk of g.mistakes ?? []) if (mk.kind !== "style") add(mk.wrong, mk.right, mk.why, date, "grammar");
  }
  for (const [date, d] of Object.entries(days)) for (const r of d.vocab?.rev ?? []) if (!r.ok) add(r.w, r.w, `review · ${r.k}`, date, "word");
  return [...m.values()].sort((a, b) => b.times - a.times || (a.last < b.last ? 1 : -1));
}

/* ------------------------------------------------------------------ AI through your sheet */

export type AiRes<T> = { ok: true; data: T } | { ok: false; error: string };
export async function ai<T>(url: string, mode: string, payload: Record<string, unknown>): Promise<AiRes<T>> {
  const r = await postToSheet(url, { vocab: { mode, ...payload } }, true);
  if (!r.ok) return { ok: false, error: String(r.error ?? "unreachable") };
  const data = (r as unknown as { data?: T }).data;
  return data ? { ok: true, data } : { ok: false, error: "empty" };
}
export function aiErrorText(e: string, tr: (s: string, v?: Record<string, string | number>) => string) {
  if (e === "unreachable") return tr("Paste the new Code.gs in your sheet first, then try again.");
  if (e === "offline") return tr("You're offline.");
  return tr("The AI couldn't answer: {e}", { e });
}
