/** Ḥifẓ test: Mushaf text by page (fetched once, then kept on the phone) and your results per page. */

export interface Ayah { n: number; s: number; sName: string; a: number; text: string }

const PAGE_KEY = (p: number) => `muhasaba-qpc-${p}`;

/** Arabic sūrah names (fetched once from quran.com, then kept). */
export async function surahNames(): Promise<string[]> {
  try { const c = localStorage.getItem("muhasaba-surahs"); if (c) return JSON.parse(c); } catch { /* ignore */ }
  const j = await fetch("https://api.quran.com/api/v4/chapters?language=ar").then((r) => r.json());
  const names: string[] = [];
  for (const c of j.chapters ?? []) names[c.id] = c.name_arabic;
  try { localStorage.setItem("muhasaba-surahs", JSON.stringify(names)); } catch { /* ignore */ }
  return names;
}

/**
 * Ayahs that start on a page of the Madinah Mushaf, in the King Fahd Complex (QPC) Hafs text — the text made
 * for the Uthmanic Hafs font, ending with the ayah number that the font draws as the Mushaf's ornament.
 */
export async function pageAyahs(p: number): Promise<Ayah[]> {
  try {
    const c = localStorage.getItem(PAGE_KEY(p));
    if (c) return JSON.parse(c);
  } catch { /* ignore */ }
  const [r, names] = await Promise.all([fetch(`https://api.quran.com/api/v4/verses/by_page/${p}?fields=text_qpc_hafs&per_page=50`), surahNames()]);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  const out: Ayah[] = (j.verses ?? []).map((v: { id: number; verse_key: string; text_qpc_hafs: string }) => {
    const [s, a] = v.verse_key.split(":").map(Number);
    return { n: v.id, s, a, sName: names[s] ?? "", text: v.text_qpc_hafs.trim() };
  });
  try { localStorage.setItem(PAGE_KEY(p), JSON.stringify(out)); } catch { /* storage full: fine */ }
  return out;
}

/** "1-3, 10, 15-20" → [1,2,3,10,15,…,20] (pages 1–604, sorted, no repeats). */
export function parsePages(text: string): number[] {
  const set = new Set<number>();
  for (const part of text.replace(/\s*[-–]\s*/g, "-").split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d{1,3})(?:[-–](\d{1,3}))?$/);
    if (!m) continue;
    let a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (a > b) [a, b] = [b, a];
    for (let p = Math.max(1, a); p <= Math.min(604, b) && set.size < 604; p++) set.add(p);
  }
  return [...set].sort((x, y) => x - y);
}

/** [1,2,3,10] → "1–3, 10" */
export function pagesLabel(pages: number[]) {
  const out: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(i === j ? `${pages[i]}` : `${pages[i]}–${pages[j]}`);
    i = j;
  }
  return out.join(", ");
}

/** 0 = forgot, 1 = small slip, 2 = perfect. */
export type Grade = 0 | 1 | 2;
export interface TestStore { pages: Record<string, { g: Grade[]; at: string }>; sessions: { at: string; n: number; pct: number }[] }
const KEY = "muhasaba-htest";

export function loadTests(): TestStore {
  try { const x = JSON.parse(localStorage.getItem(KEY) || "null"); if (x?.pages) return x; } catch { /* ignore */ }
  return { pages: {}, sessions: [] };
}
export function saveGrade(p: number, g: Grade, at: string) {
  const s = loadTests();
  const cur = s.pages[p] ?? { g: [], at };
  s.pages[p] = { g: [...cur.g, g].slice(-6), at };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
export function saveSession(at: string, n: number, pct: number) {
  const s = loadTests();
  s.sessions = [...s.sessions, { at, n, pct }].slice(-60);
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

/** Page strength from its last tests: 0–1 (null = never tested). */
export function strength(s: TestStore, p: number) {
  const g = s.pages[p]?.g;
  if (!g?.length) return null;
  const last = g.slice(-3);
  return last.reduce((a: number, b) => a + b, 0) / (last.length * 2);
}
/** Pages whose last tests went badly, weakest first. */
export function weakPages(s: TestStore, upTo: number) {
  return Object.keys(s.pages).map(Number).filter((p) => p <= upTo)
    .map((p) => ({ p, st: strength(s, p) ?? 1 })).filter((x) => x.st < 0.7).sort((a, b) => a.st - b.st).map((x) => x.p);
}

/** The cue: the end of an ayah (its last words), so you recite what follows. */
export function cueOf(text: string, words = 12) {
  const w = text.split(/\s+/);
  return w.length <= words ? text : "… " + w.slice(-words).join(" ");
}

/** The start of an ayah (its first words), so you recite what came before it. */
export function startOf(text: string, words = 10) {
  const w = text.split(/\s+/);
  return w.length <= words ? text : w.slice(0, words).join(" ") + " …";
}

/** Page on which each sūrah starts (Madinah Mushaf), index = sūrah number. */
export const SURAH_START = [0,
  1, 2, 50, 77, 106, 128, 151, 177, 187, 208, 221, 235, 249, 255, 262, 267, 282, 293, 305, 312,
  322, 332, 342, 350, 359, 367, 377, 385, 396, 404, 411, 415, 418, 428, 434, 440, 446, 453, 458, 467,
  477, 483, 489, 496, 499, 502, 507, 511, 515, 518, 520, 523, 526, 528, 531, 534, 537, 542, 545, 549,
  551, 553, 554, 556, 558, 560, 562, 564, 566, 568, 570, 572, 574, 575, 577, 578, 580, 582, 583, 585,
  586, 587, 587, 589, 590, 591, 591, 592, 593, 594, 595, 595, 596, 596, 597, 597, 598, 598, 599, 599,
  600, 600, 601, 601, 601, 602, 602, 602, 603, 603, 603, 604, 604, 604];

/** Sūrahs that have at least one ayah on these pages. */
export function surahsIn(pages: number[]) {
  if (!pages.length) return [];
  const set = new Set(pages);
  const out: number[] = [];
  for (let s = 1; s <= 114; s++) {
    const a = SURAH_START[s], b = s < 114 ? Math.max(a, SURAH_START[s + 1] - (SURAH_START[s + 1] > a ? 0 : 0)) : 604;
    for (let p = a; p <= b; p++) if (set.has(p)) { out.push(s); break; }
  }
  return out;
}

export type Level = "easy" | "medium" | "hard";
export type QKind = "next" | "prev" | "where" | "pagestart" | "bynum";
/** One question: what's shown, the ayah to recite (or find), and for "where" the sūrahs to choose from. */
export interface TestQ { kind: QKind; page: number; show: Ayah; answer: Ayah; choices?: { s: number; name: string }[] }

const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
const shuffle = <T,>(xs: T[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** Pairs of ayahs that follow each other in the same sūrah, starting on `page` (crossing into the next page). */
async function pairsOn(page: number, nextOk: boolean) {
  const ay = await pageAyahs(page);
  const pairs = ay.slice(0, -1).map((a, i) => [a, ay[i + 1]] as const);
  if (nextOk && ay.length) {
    try { const nx = await pageAyahs(page + 1); if (nx[0]) pairs.push([ay[ay.length - 1], nx[0]]); } catch { /* offline */ }
  }
  return { ay, pairs: pairs.filter(([a, b]) => a.s === b.s) };
}

/**
 * A question at the chosen level, from these pages.
 * - easy: the end of an ayah → recite the next one.
 * - medium (tathbīt): the start of an ayah → recite the one before it.
 * - hard (for those who carry the whole Qur'an): "which sūrah is this from?", "how does page N start?", or
 *   "recite sūrah X, ayah N", in turn.
 */
export async function makeTestQ(level: Level, pages: number[], done: number, avoid: Set<string>): Promise<TestQ | null> {
  const inSet = new Set(pages);
  const names = await surahNames().catch(() => [] as string[]);
  for (let tries = 0; tries < 10; tries++) {
    const page = pick(pages);
    const nextOk = inSet.has(page + 1) || page + 1 <= done;
    if (level !== "hard") {
      const { pairs } = await pairsOn(page, nextOk);
      const pool = pairs.filter(([a, b]) => !avoid.has(`${level}${level === "easy" ? a.n : b.n}`));
      if (!pool.length) continue;
      const [a, b] = pick(pool);
      return level === "easy" ? { kind: "next", page, show: a, answer: b } : { kind: "prev", page, show: b, answer: a };
    }
    const ay = await pageAyahs(page);
    if (!ay.length) continue;
    const kind = pick<QKind>(["where", "where", "pagestart", "bynum"]);
    if (kind === "pagestart") {
      if (avoid.has(`ps${page}`)) continue;
      return { kind, page, show: ay[0], answer: ay[0] };
    }
    const pool = ay.filter((x) => !avoid.has(`${kind}${x.n}`) && (kind !== "where" || x.text.split(/\s+/).length >= 5));
    if (!pool.length) continue;
    const a = pick(pool);
    if (kind === "bynum") return { kind, page, show: a, answer: a };
    // Wrong choices: other sūrahs from the same pages first, then neighbours.
    const near = surahsIn(pages).filter((s) => s !== a.s);
    const extra = [a.s - 2, a.s - 1, a.s + 1, a.s + 2, a.s + 3].filter((s) => s >= 1 && s <= 114 && s !== a.s && !near.includes(s));
    const wrong = [...shuffle(near), ...extra].slice(0, 3);
    const choices = shuffle([a.s, ...wrong]).map((s) => ({ s, name: names[s] || `${s}` }));
    return { kind, page, show: a, answer: a, choices };
  }
  return null;
}
export const qKey = (q: TestQ) => (q.kind === "pagestart" ? `ps${q.page}` : `${q.kind === "next" ? "easy" : q.kind === "prev" ? "medium" : q.kind}${q.kind === "next" ? q.show.n : q.kind === "prev" ? q.show.n : q.answer.n}`);
