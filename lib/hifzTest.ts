/** Ḥifẓ test: Mushaf text by page (fetched once, then kept on the phone) and your results per page. */

export interface Ayah { n: number; s: number; sName: string; a: number; text: string }

const PAGE_KEY = (p: number) => `muhasaba-qpc-${p}`;

/** Arabic sūrah names (fetched once from quran.com, then kept). */
async function surahNames(): Promise<string[]> {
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
