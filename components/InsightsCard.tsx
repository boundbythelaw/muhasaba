"use client";
import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { computeInsights, BAD, hifzForecast, keyFactors, type Bucket } from "@/lib/insights";
import { pagesBefore } from "@/lib/scoring";
import { addDays, parseKey, todayKey } from "@/lib/dates";
import { loc, tr } from "@/lib/i18n";
import { shortDate } from "@/lib/dates";
import { fmt } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { tap } from "./ui";

const WD = (w: number) => new Date(2024, 0, 7 + w).toLocaleDateString(loc(), { weekday: "short" });
const pct = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)}%`);

function Bars({ items, max = 100 }: { items: { label: string; v: number | null; n?: number; hi?: boolean; lo?: boolean }[]; max?: number }) {
  return (
    <div className="ibars">
      {items.map((it, i) => (
        <div className={`ibar ${it.hi ? "hi" : ""} ${it.lo ? "lo" : ""}`} key={it.label + i}>
          <span className="il">{it.label}</span>
          <span className="it"><motion.i initial={{ width: 0 }} animate={{ width: `${it.v == null ? 0 : Math.max(3, (it.v / max) * 100)}%` }} transition={{ delay: i * 0.04, type: "spring", stiffness: 140, damping: 20 }} /></span>
          <span className="iv num">{it.v == null ? "–" : Math.round(it.v)}{it.n != null && <small> · {it.n}d</small>}</span>
        </div>
      ))}
    </div>
  );
}

const fromBuckets = (bs: Bucket[]) => {
  const vals = bs.filter((b) => b.avg != null).map((b) => b.avg!);
  const hi = Math.max(...vals), lo = Math.min(...vals);
  return bs.map((b) => ({ label: tr(b.label), v: b.avg, n: b.n, hi: vals.length > 1 && b.avg === hi, lo: vals.length > 1 && b.avg === lo }));
};

function Need({ n, of }: { n: number; of: number }) {
  return <p className="empty">{tr("Needs {k} more days of data. Patterns start to mean something after about {of}.", { k: Math.max(0, of - n), of })}</p>;
}

/** What your days say about you. The full version lives in the Insights tab of your Google Sheet. */
export default function InsightsCard() {
  const { days, goTo, setView, prefs, setPrefs } = useStore();
  const I = useMemo(() => computeInsights(days), [days]);
  const K = useMemo(() => keyFactors(days), [days]);
  const today = todayKey();
  const F = useMemo(() => hifzForecast(days, pagesBefore(days, prefs, addDays(today, 1)), today, prefs.hifzTarget), [days, prefs, today]);
  const [tab, setTab] = useState<"keys" | "days" | "salah" | "causes" | "hifz">("keys");
  const open = (k: string) => { goTo(k); setView("today"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  return (
    <section className="card insights">
      <div className="ch"><h2>{tr("Insights")}<span className="ar">بصيرة</span></h2><span className="lab num">{I.n} {tr("days")}</span></div>
      <div className="itabs" role="tablist">
        {(["keys", "days", "salah", "causes", "hifz"] as const).map((x) => (
          <motion.button key={x} role="tab" aria-selected={tab === x} className={tab === x ? "on" : ""} {...tap} onClick={() => setTab(x)}>
            {tr({ keys: "Keys", days: "Days", salah: "Salah", causes: "Causes", hifz: "Ḥifẓ" }[x])}
          </motion.button>
        ))}
      </div>

      {tab === "keys" && (K.length === 0 ? <Need n={I.n} of={14} /> : (
        <>
          <div className="lab">{tr("What makes your green days")}</div>
          <p className="note">{tr("Your average score on days with each habit vs without it. Biggest difference first.")}</p>
          <div className="keys">
            {K.slice(0, 8).map((k, i) => (
              <motion.div key={k.id} className={`keyf ${k.diff >= 0 ? "up" : "down"}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                <div className="kf-top"><b>{tr(k.label)}</b><em className="num">{k.diff >= 0 ? "+" : "−"}{Math.abs(Math.round(k.diff))}</em></div>
                <div className="kf-bars">
                  <span className="num">{tr("with")} <b>{Math.round(k.yes)}</b></span>
                  <span className="kf-track"><motion.i className="y" initial={{ width: 0 }} animate={{ width: `${k.yes}%` }} /></span>
                  <span className="num">{tr("without")} <b>{Math.round(k.no)}</b></span>
                  <span className="kf-track"><motion.i className="n" initial={{ width: 0 }} animate={{ width: `${k.no}%` }} /></span>
                </div>
                <small className="num">{tr("Green days: {a} with, {b} without · {n}+{m} days", { a: pct(k.greenYes), b: pct(k.greenNo), n: k.nYes, m: k.nNo })}</small>
              </motion.div>
            ))}
          </div>
          <p className="empty">{tr("These are patterns in your own days, not proof of cause. The more you log, the sharper they get.")}</p>
        </>
      ))}

      {tab === "days" && (I.n < 7 ? <Need n={I.n} of={21} /> : (
        <>
          <div className="lab">{tr("Average score by weekday")}</div>
          <Bars items={I.weekday.map((w) => ({ label: WD(w.wd), v: w.avg, n: w.n, hi: w.wd === I.bestWd?.wd, lo: w.wd === I.worstWd?.wd }))} />
          {I.bestWd && I.worstWd && (
            <p className="note">{tr("Your best day is {a} ({x}), your hardest is {b} ({y}).", { a: WD(I.bestWd.wd), x: Math.round(I.bestWd.avg!), b: WD(I.worstWd.wd), y: Math.round(I.worstWd.avg!) })}</p>
          )}
          <div className="lab">{tr("After a bad day (under {n})", { n: BAD })}</div>
          {I.rebound.n ? (
            <p className="note">{tr("{n} bad days so far. The next day you averaged {a}: better {b}×, worse {w}×.", { n: I.rebound.n, a: Math.round(I.rebound.nextAvg!), b: I.rebound.better, w: I.rebound.worse })}</p>
          ) : <p className="note">{tr("No bad days yet. Al-ḥamdu lillāh.")}</p>}
          <div className="ibest">
            <div><div className="lab">{tr("Best days")}</div>{I.best.map((r) => <button key={r.k} onClick={() => open(r.k)}><b className="num">{fmt(r.s.total)}</b> {shortDate(r.k)}</button>)}</div>
            <div><div className="lab">{tr("Hardest days")}</div>{I.worst.map((r) => <button key={r.k} onClick={() => open(r.k)}><b className="num">{fmt(r.s.total)}</b> {shortDate(r.k)}</button>)}</div>
          </div>
        </>
      ))}

      {tab === "salah" && (I.n < 5 ? <Need n={I.n} of={14} /> : (
        <>
          <div className="lab">{tr("Before the takbīr, per prayer")}</div>
          <Bars items={I.prayers.map((p) => ({ label: tr(p.en), v: p.takbir == null ? null : p.takbir * 100, hi: false, lo: I.hardest?.id === p.id }))} />
          {I.hardest && <p className="note">{tr("Your hardest prayer is {p}: before the takbīr {x} of the time, in the mosque {m}.", { p: tr(I.hardest.en), x: pct(I.hardest.takbir), m: pct(I.hardest.mosque) })}</p>}
          <div className="lab">{tr("Why you were late or missed the mosque")}</div>
          {I.reasons.length ? <Bars max={Math.max(...I.reasons.map((r) => r.n))} items={I.reasons.map((r) => ({ label: tr(r.label), v: r.n }))} /> : <p className="note">{tr("Reasons you pick on the Salah card will show up here.")}</p>}
        </>
      ))}

      {tab === "causes" && (I.checkins < 7 ? <Need n={I.checkins} of={30} /> : (
        <>
          <div className="lab">{tr("Score by hours of sleep")}</div>
          <Bars items={fromBuckets(I.sleep)} />
          <div className="lab">{tr("Score by bedtime")}</div>
          <Bars items={fromBuckets(I.bedtime)} />
          <div className="lab">{tr("Score by phone & scrolling")}</div>
          <Bars items={fromBuckets(I.phone)} />
          {I.slip.n > 0 && (
            <p className="note">{tr("On the {n} days you slipped, you slept {a} h on average (other days {b} h), and scrolled a lot on {p} of them (other days {q}). Tawbah made {t} of {n} times.", {
              n: I.slip.n, a: fmt(I.slip.sleepSlip ?? 0), b: fmt(I.slip.sleepClean ?? 0), p: pct(I.slip.phoneLotSlip), q: pct(I.slip.phoneLotClean), t: I.slip.tawbah })}</p>
          )}
        </>
      ))}

      {tab === "hifz" && F && (
        <div className="forecast">
          <div className="lab">{tr("Forecast at your pace")}</div>
          <div className="fc-grid">
            <div><b className="num">{F.perWeek.toFixed(1)}</b><span>{tr("pages a week (last {n} days)", { n: F.span })}</span></div>
            <div><b className="num">{F.juzEta ? shortDate(F.juzEta) : "–"}</b><span>{tr("juz {j} done ({n} pages left)", { j: F.juz, n: F.juzLeft })}</span></div>
            <div className="wide"><b className="num">{F.quranEta ? parseKey(F.quranEta).toLocaleDateString(loc(), { month: "long", year: "numeric" }) : "–"}</b><span>{tr("the whole Qur'an, in shāʾ Allāh ({n} pages left)", { n: F.left })}</span></div>
          </div>
          <div className="fc-target">
            <label>{tr("My target date")}<input type="date" className="inp" value={prefs.hifzTarget ?? ""} min={addDays(today, 7)} onChange={(e) => setPrefs({ hifzTarget: e.target.value || undefined })} /></label>
            {F.need != null && <p className="note"><b className="num">{F.need.toFixed(2)}</b> {tr("pages a day to finish by then ({w} a week). You do {p} now.", { w: (F.need * 7).toFixed(1), p: F.pace.toFixed(2) })}</p>}
          </div>
        </div>
      )}
      {tab === "hifz" && (
        I.perPage == null ? <p className="empty">{tr("Log the minutes on the Qur'an card and your pace shows up here.")}</p> : (
          <>
            <div className="istat"><b className="num">{Math.round(I.perPage)}</b><span>{tr("minutes per page on average")}</span></div>
            <Bars max={Math.max(...I.byDiff.map((d) => d.avg ?? 0), 1)} items={I.byDiff.map((d) => ({ label: tr(d.diff === "easy" ? "Easy" : d.diff === "normal" ? "Normal" : "Hard"), v: d.avg }))} />
            {I.pageFeel.some((p) => p.n) && <>
              <div className="lab">{tr("Pages by feel")}</div>
              <Bars max={Math.max(...I.pageFeel.map((p) => p.n), 1)} items={I.pageFeel.map((p) => ({ label: tr(p.diff === "easy" ? "Easy" : p.diff === "normal" ? "Normal" : "Hard"), v: p.n, hi: false, lo: p.diff === "hard" }))} />
            </>}
            <div className="lab">{tr("Minutes per page, by music the day before")}</div>
            {I.byMusic.filter((m) => m.n).length < 2
              ? <p className="note">{tr("Answer the music question after memorising. Once there are days with and without music, the comparison shows here.")}</p>
              : <Bars max={Math.max(...I.byMusic.map((m) => m.avg ?? 0), 1)} items={I.byMusic.map((m) => ({ label: tr(m.label), v: m.avg, n: m.n }))} />}
          </>
        )
      )}
      <p className="empty">{tr("Much more in the Insights tab of your Google Sheet, updated every night.")}</p>
    </section>
  );
}
