"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { addDays, todayKey } from "@/lib/dates";
import { burst, haptic, useBackClose } from "@/lib/fx";
import { cueOf, loadTests, pageAyahs, pagesLabel, parsePages, saveGrade, saveSession, strength, weakPages, type Ayah, type Grade } from "@/lib/hifzTest";
import { num, tr } from "@/lib/i18n";
import { juzOf, juzRange, pagesBefore } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { Segmented, tap } from "./ui";

type Source = "today" | "week" | "juz" | "all" | "weak" | "custom";
interface Q { page: number; cue: Ayah; next: Ayah }

/** Pages for each choice. */
function usePageSets() {
  const { days, prefs } = useStore();
  return useMemo(() => {
    const t = todayKey();
    const done = pagesBefore(days, prefs, addDays(t, 1));
    const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
    const before = pagesBefore(days, prefs, t);
    const today = done > before ? range(before + 1, done) : range(Math.max(1, pagesBefore(days, prefs, addDays(t, -1)) + 1), before);
    const week = range(pagesBefore(days, prefs, addDays(t, -6)) + 1, done);
    const [ja] = juzRange(juzOf(Math.max(1, done)));
    const juz = range(ja, done);
    const all = range(1, done);
    const weak = weakPages(loadTests(), done);
    return { done, today, week, juz, all, weak };
  }, [days, prefs]);
}

async function makeQuestion(pages: number[], done: number, avoid: Set<string>): Promise<Q | null> {
  const inSet = new Set(pages);
  for (let tries = 0; tries < 8; tries++) {
    const page = pages[Math.floor(Math.random() * pages.length)];
    const ay = await pageAyahs(page);
    let pool = ay.slice(0, -1).map((cue, i) => ({ cue, next: ay[i + 1] }));
    // The page's last ayah can be a cue when the next page is memorised too.
    if (inSet.has(page + 1) || page + 1 <= done) {
      try { const nx = await pageAyahs(page + 1); if (nx[0] && ay.length) pool.push({ cue: ay[ay.length - 1], next: nx[0] }); } catch { /* offline */ }
    }
    pool = pool.filter((x) => x.next.s === x.cue.s && !avoid.has(`${x.cue.n}`));
    if (!pool.length) continue;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return { page, ...pick };
  }
  return null;
}

/** Full-screen test: read the end of an ayah, recite the next one from memory, then check. */
export function HifzTest({ open, onClose }: { open: boolean; onClose: () => void }) {
  useBackClose(open, onClose);
  const sets = usePageSets();
  const [src, setSrc] = useState<Source>("week");
  const [custom, setCustom] = useState("");
  useEffect(() => { try { setCustom(localStorage.getItem("muhasaba-htest-pages") || ""); } catch { /* ignore */ } }, []);
  const customPages = useMemo(() => parsePages(custom), [custom]);
  const [count, setCount] = useState(10);
  const [phase, setPhase] = useState<"setup" | "q" | "end">("setup");
  const [q, setQ] = useState<Q | null>(null);
  const [shown, setShown] = useState(false);
  const [results, setResults] = useState<{ q: Q; g: Grade }[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  useEffect(() => { if (open) { setPhase("setup"); setResults([]); setErr(""); } }, [open]);

  const pages = src === "custom" ? customPages : sets[src];
  const next = async (done: { q: Q; g: Grade }[]) => {
    setBusy(true); setErr(""); setShown(false);
    try {
      const nq = await makeQuestion(pages, sets.done, new Set(done.map((r) => `${r.q.cue.n}`)));
      if (!nq && done.length) {
        // Every ayah of these pages has been asked: finish here.
        saveSession(todayKey(), done.length, Math.round((done.reduce((a, r) => a + r.g, 0) / (done.length * 2)) * 100));
        setPhase("end");
      } else if (!nq) { setErr(tr("Couldn't find a question in these pages.")); setPhase("setup"); }
      else { setQ(nq); setPhase("q"); }
    } catch {
      setErr(tr("The Mushaf text needs internet the first time each page is used."));
      if (!done.length) setPhase("setup");
    }
    setBusy(false);
  };
  const grade = (g: Grade, e: React.MouseEvent) => {
    if (!q) return;
    saveGrade(q.page, g, todayKey());
    haptic(g === 2 ? 14 : 8);
    if (g === 2) burst(e.clientX, e.clientY);
    const done = [...results, { q, g }];
    setResults(done);
    if (done.length >= count) {
      const pct = Math.round((done.reduce((a, r) => a + r.g, 0) / (done.length * 2)) * 100);
      saveSession(todayKey(), done.length, pct);
      setPhase("end");
    } else void next(done);
  };

  const pct = results.length ? Math.round((results.reduce((a, r) => a + r.g, 0) / (results.length * 2)) * 100) : 0;
  const store = loadTests();
  const SOURCES: { value: Source; label: string; sub: string }[] = [
    { value: "today", label: "Latest", sub: `${sets.today.length} p.` },
    { value: "week", label: "This week", sub: `${sets.week.length} p.` },
    { value: "juz", label: "This juz", sub: `${sets.juz.length} p.` },
    { value: "all", label: "Everything", sub: `${sets.all.length} p.` },
  ];
  if (sets.weak.length) SOURCES.push({ value: "weak", label: "Weak pages", sub: `${sets.weak.length} p.` });
  SOURCES.push({ value: "custom", label: "Choose pages", sub: customPages.length ? `${customPages.length} p.` : "1–3, 10…" });
  const notYet = src === "custom" ? customPages.filter((p) => p > sets.done).length : 0;

  if (!host) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="htest" role="dialog" aria-label={tr("Test your ḥifẓ")} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="ht-top">
            <button className="ht-x" onClick={onClose} aria-label={tr("Close")}>✕</button>
            {phase === "q" && <div className="ht-prog">{Array.from({ length: count }, (_, i) => <i key={i} className={i < results.length ? `g${results[i].g}` : i === results.length ? "cur" : ""} />)}</div>}
          </div>

          {phase === "setup" && (
            <div className="ht-body">
              <div className="ht-icon" aria-hidden="true">🧠</div>
              <h3>{tr("Test your ḥifẓ")}</h3>
              <p className="ht-sub">{tr("You see the end of an ayah. Recite the next one from memory, then check yourself honestly.")}</p>
              <div className="lab">{tr("Which pages?")}</div>
              <div className="ht-src">
                {SOURCES.map((s) => (
                  <motion.button key={s.value} className={`ht-opt ${src === s.value ? "on" : ""} ${s.value === "custom" ? "wide" : ""}`} onClick={() => { setSrc(s.value); haptic(6); }} disabled={s.value !== "custom" && !sets[s.value as Exclude<Source, "custom">].length} {...tap}>
                    <b>{tr(s.label)}</b><small>{s.sub}</small>
                  </motion.button>
                ))}
              </div>
              {src === "custom" && (
                <motion.div className="ht-custom" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}>
                  <input className="inp big" inputMode="numeric" autoFocus value={custom} placeholder={tr("e.g. 1-3, 10, 15-20")}
                    onChange={(e) => { setCustom(e.target.value); try { localStorage.setItem("muhasaba-htest-pages", e.target.value); } catch { /* ignore */ } }} />
                  <div className="ht-quick">
                    {[[1, 3], [1, 21], [Math.max(1, sets.done - 9), sets.done]].filter(([a, b]) => b >= a && b > 0).map(([a, b]) => (
                      <button key={`${a}-${b}`} className="pill" onClick={() => setCustom(`${a}-${b}`)}>{a === b ? `${a}` : `${a}–${b}`}</button>
                    ))}
                  </div>
                  <p className="note">{customPages.length ? tr("Pages {p}", { p: pagesLabel(customPages) }) : tr("Type pages or ranges, separated by commas.")}
                    {notYet > 0 && <><br />{tr("{n} of these are after the page you've reached.", { n: notYet })}</>}</p>
                </motion.div>
              )}
              <div className="lab">{tr("Questions")}</div>
              <Segmented ariaLabel={tr("Questions")} value={count} onSelect={(v) => setCount(v)} options={[{ value: 5, label: "5" }, { value: 10, label: "10" }, { value: 20, label: "20" }]} />
              {err && <p className="ht-err">{err}</p>}
              <motion.button className="btn big" disabled={busy || !pages.length} onClick={() => { setResults([]); void next([]); }} {...tap}>{busy ? tr("Loading…") : tr("Start")}</motion.button>
              {store.sessions.length > 0 && <p className="note center">{tr("Last test: {p}% · {n} tests so far", { p: store.sessions[store.sessions.length - 1].pct, n: store.sessions.length })}</p>}
            </div>
          )}

          {phase === "q" && q && (
            <AnimatePresence mode="wait">
              <motion.div key={q.cue.n} className="ht-body" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
                <div className="ht-meta"><span>{tr("Page {p}", { p: q.page })}</span><span dir="rtl" lang="ar">{q.cue.sName} · {q.cue.a}</span></div>
                <div className="ht-cue" dir="rtl" lang="ar">{cueOf(q.cue.text)}</div>
                <p className="ht-ask">{tr("Recite the next ayah ({a}).", { a: q.next.a })}</p>
                <AnimatePresence initial={false}>
                  {shown ? (
                    <motion.div key="ans" className="ht-ans" dir="rtl" lang="ar" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>{q.next.text}</motion.div>
                  ) : (
                    <motion.button key="show" className="btn big" onClick={() => { setShown(true); haptic(8); }} {...tap}>{tr("Check")}</motion.button>
                  )}
                </AnimatePresence>
                {shown && (
                  <motion.div className="ht-grades" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <motion.button className="g0" onClick={(e) => grade(0, e)} {...tap}>✗<small>{tr("Forgot")}</small></motion.button>
                    <motion.button className="g1" onClick={(e) => grade(1, e)} {...tap}>≈<small>{tr("Small slip")}</small></motion.button>
                    <motion.button className="g2" onClick={(e) => grade(2, e)} {...tap}>✓<small>{tr("Perfect")}</small></motion.button>
                  </motion.div>
                )}
                {busy && <p className="note center">{tr("Loading…")}</p>}
              </motion.div>
            </AnimatePresence>
          )}

          {phase === "end" && (
            <div className="ht-body">
              <div className={`ht-score num ${pct >= 85 ? "hi" : pct >= 60 ? "mid" : "lo"}`}>{pct}%</div>
              <h3>{pct >= 85 ? tr("Solid. Al-ḥamdu lillāh.") : pct >= 60 ? tr("Good, with a few gaps.") : tr("These pages need revision.")}</h3>
              <div className="ht-list">
                {[...new Set(results.map((r) => r.q.page))].sort((a, b) => a - b).map((p) => {
                  const st = strength(loadTests(), p) ?? 1;
                  return <span key={p} className={`ht-pg ${st >= 0.85 ? "hi" : st >= 0.6 ? "mid" : "lo"}`}>{tr("p. {p}", { p })}</span>;
                })}
              </div>
              {err && <p className="ht-err">{err}</p>}
              <p className="note center">{tr("Red pages are added to “Weak pages” so you can test them again.")}</p>
              <div className="sheet-actions">
                <motion.button className="btn ghost big" onClick={onClose} {...tap}>{tr("Done")}</motion.button>
                <motion.button className="btn big" onClick={() => setPhase("setup")} {...tap}>{tr("Again")}</motion.button>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    host,
  );
}

/** Row in the Qur'an card that opens the test, with the number of weak pages. */
export function HifzTestRow() {
  const [open, setOpen] = useState(false);
  const { days, prefs } = useStore();
  const done = pagesBefore(days, prefs, addDays(todayKey(), 1));
  const [weak, setWeak] = useState(0);
  useEffect(() => { setWeak(weakPages(loadTests(), done).length); }, [done, open]);
  if (!done) return null;
  return (
    <>
      <motion.button className="htrow" onClick={() => { setOpen(true); haptic(8); }} {...tap}>
        <span className="hr-ico" aria-hidden="true">🧠</span>
        <span><b>{tr("Test your ḥifẓ")}</b><small>{weak ? tr("{n} weak pages to revise", { n: num(weak) }) : tr("Recite the next ayah, check yourself")}</small></span>
        <span className="hr-go" aria-hidden="true">›</span>
      </motion.button>
      <HifzTest open={open} onClose={() => setOpen(false)} />
    </>
  );
}
