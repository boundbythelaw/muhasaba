/** Ḥifẓ test: Mushaf text by page (fetched once, then kept on the phone) and your results per page. */

export interface Ayah { n: number; s: number; sName: string; a: number; text: string }

const PAGE_KEY = (p: number) => `muhasaba-qp-${p}`;

/** Ayahs that start on a page of the Madinah Mushaf (Uthmani text from alquran.cloud). */
export async function pageAyahs(p: number): Promise<Ayah[]> {
  try {
    const c = localStorage.getItem(PAGE_KEY(p));
    if (c) return JSON.parse(c);
  } catch { /* ignore */ }
  const r = await fetch(`https://api.alquran.cloud/v1/page/${p}/quran-uthmani`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  const out: Ayah[] = j.data.ayahs.map((x: { number: number; text: string; numberInSurah: number; surah: { number: number; name: string } }) => ({
    n: x.number, s: x.surah.number, sName: x.surah.name, a: x.numberInSurah,
    // The API puts the basmala in front of each sūrah's first ayah (except al-Fātiḥah, where it is the ayah).
    text: x.numberInSurah === 1 && x.surah.number !== 1 && x.text.startsWith("بِسْمِ") ? x.text.split(/\s+/).slice(4).join(" ") : x.text,
  }));
  try { localStorage.setItem(PAGE_KEY(p), JSON.stringify(out)); } catch { /* storage full: fine */ }
  return out;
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
