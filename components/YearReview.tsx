"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { longDate, todayKey } from "@/lib/dates";
import { haptic, useBackClose } from "@/lib/fx";
import { getName, loc, num, tr } from "@/lib/i18n";
import { buildReview, periods, type Period, type Review } from "@/lib/review";
import { fmt } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { Segmented, tap } from "./ui";

interface Slide { tone: string; kicker: string; big: string; unit?: string; lines: string[]; ar?: string }

function slidesOf(r: Review, p: Period): Slide[] {
  const name = getName();
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const month = r.bestMonth ? new Date(r.bestMonth.m + "-15").toLocaleDateString(loc(), { month: "long" }) : "";
  const s: Slide[] = [
    { tone: "t1", kicker: name ? tr("{name}, your {y}", { name, y: p.label }) : tr("Your {y}", { y: p.label }), big: num(r.days), unit: tr("days recorded"),
      lines: [tr("Every one of them written down, so you could stand before yourself first.")], ar: "حاسبوا أنفسكم قبل أن تحاسبوا" },
    { tone: "t2", kicker: tr("Your days"), big: String(Math.round(r.avg)), unit: tr("average score"),
      lines: [tr("{g} green days · {y} yellow days", { g: num(r.green), y: num(r.yellow) }),
        ...(r.best ? [tr("Best day: {d}, {s}/100", { d: longDate(r.best.k), s: Math.round(r.best.s) })] : []),
        tr("Longest run at 70+: {n} days", { n: num(r.streak) })] },
    { tone: "t3", kicker: tr("Salah"), big: `${pct(r.mosque, r.prayers)}%`, unit: tr("of your prayers at the mosque"),
      lines: [tr("{n} prayers logged", { n: num(r.prayers) }), tr("{n} before the takbīr", { n: num(r.takbir) }), tr("{n} days with all five at the mosque", { n: num(r.fullMosqueDays) })], ar: "الصلاة" },
    { tone: "t4", kicker: tr("Qur'an"), big: num(r.pages), unit: tr("pages memorised"),
      lines: [tr("You're now at page {p} of 604", { p: num(r.pageNow) }), ...(r.juzDone ? [tr("{n} new juz reached", { n: r.juzDone })] : []),
        ...(r.hifzMinutes ? [tr("{h} hours with the Mushaf", { h: fmt(r.hifzMinutes / 60) })] : [])], ar: "وَرَتِّلِ ٱلْقُرْءَانَ تَرْتِيلًا" },
    { tone: "t5", kicker: tr("Body & work"), big: num(Math.round((r.steps * 0.75) / 1000)), unit: tr("km walked"),
      lines: [tr("{n} steps", { n: num(r.steps) }), tr("{n} workouts", { n: num(r.workouts) }), tr("{h} productive hours", { h: num(Math.round(r.hours)) })] },
    { tone: "t6", kicker: tr("The extra mile"), big: num(r.tahajjud), unit: tr("nights of tahajjud"),
      lines: [tr("{n} fasts", { n: num(r.fasts) }), tr("{n} rakʿahs of rawātib", { n: num(r.rawatib) }), tr("{n} times morning or evening adhkār", { n: num(r.adhkar) })] },
  ];
  if (r.bestMonth || r.entries) s.push({ tone: "t7", kicker: tr("Your best stretch"), big: month || num(r.entries), unit: month ? tr("your strongest month, {a} on average", { a: Math.round(r.bestMonth!.avg) }) : tr("journal entries"),
    lines: r.entries ? [tr("{n} journal entries, {w} words", { n: num(r.entries), w: num(r.words) })] : [] });
  s.push({ tone: "t8", kicker: tr("Keep going"), big: "", lines: [tr("The most beloved deeds to Allah are the most consistent, even if small."), tr("(al-Bukhārī 6464, Muslim 783)")],
    ar: "اللَّهُمَّ تَقَبَّلْ مِنَّا" });
  return s;
}

function Stories({ slides, onClose }: { slides: Slide[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => (i < slides.length - 1 ? setI(i + 1) : undefined), 6500);
    return () => clearTimeout(t);
  }, [i, paused, slides.length]);
  const go = (d: number) => { haptic(5); setI((x) => Math.max(0, Math.min(slides.length - 1, x + d))); };
  const s = slides[i];
  return (
    <motion.div className={`yr ${s.tone}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerCancel={() => setPaused(false)}>
      <div className="yr-bars">{slides.map((_, k) => <i key={k}><em className={k < i ? "full" : k === i && !paused ? "run" : k === i ? "hold" : ""} key={`${k}-${i}`} /></i>)}</div>
      <button className="yr-x" onClick={onClose} aria-label={tr("Close")}>✕</button>
      <AnimatePresence mode="wait">
        <motion.div key={i} className="yr-body" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.35 }}>
          <div className="yr-kick">{s.kicker}</div>
          {s.big && <motion.div className="yr-big num" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.15, type: "spring", stiffness: 200, damping: 18 }}>{s.big}</motion.div>}
          {s.unit && <div className="yr-unit">{s.unit}</div>}
          <div className="yr-lines">{s.lines.map((l, k) => <motion.p key={k} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 + k * 0.15 }}>{l}</motion.p>)}</div>
          {s.ar && <div className="yr-ar" dir="rtl" lang="ar">{s.ar}</div>}
        </motion.div>
      </AnimatePresence>
      <button className="yr-prev" aria-label={tr("Previous")} onClick={() => go(-1)} />
      <button className="yr-next" aria-label={tr("Next")} onClick={() => (i === slides.length - 1 ? onClose() : go(1))} />
    </motion.div>
  );
}

/** Record tab: your Hijri (or calendar) year in a few full-screen slides. */
export default function YearReviewCard() {
  const { days, prefs } = useStore();
  const ps = useMemo(() => periods(todayKey()), []);
  const [pid, setPid] = useState(ps[0].id);
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  useBackClose(open, () => setOpen(false));
  const p = ps.find((x) => x.id === pid) ?? ps[0];
  const r = useMemo(() => buildReview(days, prefs, p), [days, prefs, p]);
  const slides = useMemo(() => slidesOf(r, p), [r, p]);
  return (
    <section className="card yrcard">
      <div className="ch"><h2>{tr("Your year")}<span className="ar">حصاد العام</span></h2></div>
      <Segmented ariaLabel={tr("Year")} value={pid} onSelect={(v) => { setPid(v); haptic(6); }} options={ps.map((x) => ({ value: x.id, label: x.label, sub: tr("so far") }))} />
      <motion.button className="yr-play" onClick={() => { if (r.days) { setOpen(true); haptic(12); } }} disabled={!r.days} {...tap}>
        <span className="yp-n num">{num(r.days)}</span>
        <span><b>{r.days ? tr("Play your year") : tr("Nothing recorded yet")}</b><small>{tr("{d} days · {a} average · {p} pages", { d: num(r.days), a: Math.round(r.avg), p: num(r.pages) })}</small></span>
        <span className="yp-go" aria-hidden="true">▶</span>
      </motion.button>
      {host && createPortal(<AnimatePresence>{open && <Stories slides={slides} onClose={() => setOpen(false)} />}</AnimatePresence>, host)}
    </section>
  );
}
