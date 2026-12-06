"use client";
import { animate, AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PRAYERS, prayerName } from "@/lib/constants";
import { longDate, parseKey, todayKey } from "@/lib/dates";
import { burst, haptic, useBackClose } from "@/lib/fx";
import { getName, loc, num, tr } from "@/lib/i18n";
import { buildReview, periods, previousOf, type Period, type Review } from "@/lib/review";
import { dayBand, fmt, juzRange } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { tap } from "./ui";

/* ---------- slides ---------- */

type Viz =
  | { kind: "bars"; items: { label: string; v: number | null; band?: string }[]; max: number }
  | { kind: "ring"; pct: number }
  | { kind: "prayers"; items: { label: string; v: number }[]; max: number }
  | { kind: "mushaf"; from: number; to: number }
  | { kind: "bands"; g: number; y: number; r: number; b: number };

export interface Slide {
  tone: string; kicker: string;
  big?: number | string; suffix?: string; decimals?: number;
  unit?: string; lines?: string[]; ar?: string; viz?: Viz;
  delta?: { v: number; label: string; unit?: string };
  confetti?: boolean;
}

/** A number that counts up when the slide appears. */
function CountUp({ to, decimals = 0 }: { to: number; decimals?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const c = animate(0, to, { duration: Math.min(1.6, 0.6 + Math.log10(Math.max(10, to)) * 0.25), ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => { el.textContent = num(Number(v.toFixed(decimals))); } });
    return () => c.stop();
  }, [to, decimals]);
  return <span ref={ref}>0</span>;
}

function VizView({ v }: { v: Viz }) {
  if (v.kind === "bars") return (
    <div className={`yv-bars ${v.items.length > 12 ? "dense" : ""}`}>
      {v.items.map((it, i) => (
        <div key={i} className="yvb">
          <motion.i className={`b-${it.band ?? "none"}`} initial={{ height: 0 }} animate={{ height: `${it.v == null ? 3 : Math.max(4, (it.v / v.max) * 100)}%` }}
            transition={{ delay: 0.3 + i * (v.items.length > 12 ? 0.02 : 0.07), type: "spring", stiffness: 160, damping: 18 }} />
          {v.items.length <= 12 && <span>{it.label}</span>}
        </div>
      ))}
    </div>
  );
  if (v.kind === "ring") {
    const C = 2 * Math.PI * 52;
    return (
      <svg className="yv-ring" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="52" className="trk" />
        <motion.circle cx="60" cy="60" r="52" className="arc" initial={{ strokeDasharray: `0 ${C}` }} animate={{ strokeDasharray: `${(v.pct / 100) * C} ${C}` }} transition={{ delay: 0.3, duration: 1.2, ease: [0.16, 1, 0.3, 1] }} />
      </svg>
    );
  }
  if (v.kind === "prayers") return (
    <div className="yv-pr">
      {v.items.map((it, i) => (
        <div key={i}><span>{it.label}</span><i><motion.em initial={{ width: 0 }} animate={{ width: `${(it.v / Math.max(1, v.max)) * 100}%` }} transition={{ delay: 0.3 + i * 0.1, duration: 0.8, ease: [0.16, 1, 0.3, 1] }} /></i><b className="num">{it.v}</b></div>
      ))}
    </div>
  );
  if (v.kind === "mushaf") return (
    <div className="yv-mushaf">
      <i><em style={{ width: `${(v.from / 604) * 100}%` }} /><motion.b initial={{ width: 0 }} animate={{ width: `${((v.to - v.from) / 604) * 100}%` }} style={{ left: `${(v.from / 604) * 100}%` }} transition={{ delay: 0.4, duration: 1.2, ease: [0.16, 1, 0.3, 1] }} /></i>
      <div><span>1</span><span className="num">{v.to} / 604</span></div>
    </div>
  );
  const tot = Math.max(1, v.g + v.y + v.r + v.b);
  return (
    <div className="yv-bands">
      {([["g", v.g], ["y", v.y], ["r", v.r], ["b", v.b]] as const).filter(([, n]) => n > 0).map(([k, n], i) => (
        <motion.i key={k} className={`bd-${k}`} initial={{ flexGrow: 0 }} animate={{ flexGrow: n / tot }} transition={{ delay: 0.3 + i * 0.12, duration: 0.9, ease: [0.16, 1, 0.3, 1] }}><b className="num">{n}</b></motion.i>
      ))}
    </div>
  );
}

const WD = (wd: number) => new Date(2026, 0, 4 + wd).toLocaleDateString(loc(), { weekday: "long" });
const short = (k: string, n: number) => n <= 7 ? parseKey(k).toLocaleDateString(loc(), { weekday: "narrow" }) : String(parseKey(k).getDate());

/** All the slides for a recap. Slides with nothing to say are left out. */
export function slidesFor(p: Period, r: Review, prev: Review | null): Slide[] {
  const name = getName();
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const vs = p.kind === "week" ? tr("vs the week before") : p.kind === "month" ? tr("vs the month before") : tr("vs the period before");
  const title = p.kind === "week" ? (p.done ? tr("Your last week") : tr("Your week so far")) : p.kind === "month" ? tr("Your {m}", { m: p.label }) : p.kind === "ramadan" ? tr("Your {y}", { y: p.label }) : tr("Your {y}", { y: p.label });
  const s: Slide[] = [];
  s.push({ tone: "t1", kicker: name ? `${name} · ${title}` : title, big: r.days, unit: tr("days recorded"),
    lines: [p.kind === "week" ? tr("Seven days you stood before yourself.") : tr("Every one of them written down, so you could stand before yourself first.")], ar: "حاسبوا أنفسكم قبل أن تحاسبوا" });
  s.push({ tone: "t2", kicker: tr("Your days"), big: Math.round(r.avg), unit: tr("average score"),
    delta: prev && prev.days ? { v: Math.round(r.avg - prev.avg), label: vs } : undefined,
    viz: r.series.length <= 62
      ? { kind: "bars", max: 100, items: r.series.map((x) => ({ label: short(x.k, r.series.length), v: x.s, band: x.s == null ? undefined : dayBand(x.s) })) }
      : { kind: "bands", g: r.green, y: r.yellow, r: r.red, b: r.black },
    lines: [tr("{g} green · {y} yellow · {r} red · {b} black", { g: r.green, y: r.yellow, r: r.red, b: r.black })] });
  if (r.best) s.push({ tone: "t7", kicker: tr("Your best day"), big: Math.round(r.best.s), suffix: "/100", unit: longDate(r.best.k),
    lines: [...(r.bestWeekday && r.days >= 10 ? [tr("Your strongest day of the week: {d}", { d: WD(r.bestWeekday.wd) })] : []), ...(r.streak > 1 ? [tr("Longest run at 70+: {n} days", { n: r.streak })] : [])], confetti: r.best.s >= 90 });
  if (r.prayers) s.push({ tone: "t3", kicker: tr("Salah"), big: pct(r.mosque, r.prayers), suffix: "%", unit: tr("of your prayers at the mosque"),
    delta: prev && prev.prayers ? { v: pct(r.mosque, r.prayers) - pct(prev.mosque, prev.prayers), label: vs, unit: "%" } : undefined,
    viz: { kind: "prayers", max: Math.max(...PRAYERS.map(({ id }) => r.byPrayer[id] ?? 0), 1), items: PRAYERS.map(({ id }) => ({ label: tr(prayerName(id, p.to, "m")?.en ?? id), v: r.byPrayer[id] ?? 0 })) },
    lines: [tr("{n} before the takbīr", { n: num(r.takbir) }), ...(r.fullMosqueDays ? [tr("{n} days with all five at the mosque", { n: r.fullMosqueDays })] : [])], ar: "الصلاة" });
  if (r.pages || r.hifzMinutes) s.push({ tone: "t4", kicker: tr("Qur'an"), big: r.pages, unit: tr("pages memorised"),
    viz: { kind: "mushaf", from: r.pageNow - r.pages, to: r.pageNow },
    lines: [tr("You're now at page {p} of 604", { p: num(r.pageNow) }), ...(r.juzDone ? [tr("{n} new juz reached", { n: r.juzDone })] : []), ...(r.hifzMinutes ? [tr("{h} hours with the Mushaf", { h: fmt(r.hifzMinutes / 60) })] : [])],
    ar: "وَرَتِّلِ ٱلْقُرْءَانَ تَرْتِيلًا", confetti: r.juzDone > 0 });
  if (p.kind === "ramadan" && (r.tarawih || r.khatm)) s.push({ tone: "t6", kicker: tr("Ramadan"), big: r.khatm, unit: tr("pages read for the khatm"),
    viz: { kind: "ring", pct: Math.min(100, (r.khatm / 604) * 100) }, lines: [tr("{n} nights of tarāwīḥ", { n: r.tarawih }), tr("{n} days fasted", { n: r.fasts })], ar: "تقبل الله منا ومنكم" });
  if (r.steps || r.hours) s.push({ tone: "t5", kicker: tr("Body & work"), big: Math.round((r.steps * 0.75) / 1000), unit: tr("km walked"),
    lines: [tr("{n} steps", { n: num(r.steps) }), ...(r.workouts ? [tr("{n} workouts", { n: r.workouts })] : []), tr("{h} productive hours", { h: num(Math.round(r.hours)) })],
    delta: prev && prev.days ? { v: Math.round(r.hours - prev.hours), label: tr("productive hours {vs}", { vs }), unit: "h" } : undefined });
  if (r.tahajjud || r.rawatib || r.adhkar || r.fasts) s.push({ tone: "t6", kicker: tr("The extra mile"), big: r.tahajjud, unit: tr("nights of tahajjud"),
    lines: [...(r.fasts ? [tr("{n} fasts", { n: r.fasts })] : []), tr("{n} rakʿahs of rawātib", { n: num(r.rawatib) }), tr("{n} times morning or evening adhkār", { n: r.adhkar })] });
  if (p.kind === "year" && r.bestMonth) s.push({ tone: "t7", kicker: tr("Your best stretch"), big: new Date(r.bestMonth.m + "-15").toLocaleDateString(loc(), { month: "long" }), unit: tr("your strongest month, {a} on average", { a: Math.round(r.bestMonth.avg) }) });
  if (r.entries) s.push({ tone: "t8", kicker: tr("Your journal"), big: r.words, unit: tr("words written"), lines: [tr("{n} entries", { n: r.entries })] });
  s.push({ tone: "t9", kicker: p.done || p.kind === "year" ? tr("Keep going") : tr("Still time"), lines: [tr("The most beloved deeds to Allah are the most consistent, even if small."), tr("(al-Bukhārī 6464, Muslim 783)")], ar: "اللَّهُمَّ تَقَبَّلْ مِنَّا" });
  return s;
}

/** Slides for finishing a juz. */
export function juzSlides(j: number, page: number): Slide[] {
  const [a, b] = juzRange(j);
  return [
    { tone: "t4", kicker: tr("Mā shāʾ Allāh"), big: j, unit: tr("Juz {j} memorised", { j }), viz: { kind: "mushaf", from: a - 1, to: page }, lines: [tr("Pages {a}–{b}, now in your heart.", { a, b })], confetti: true, ar: "الحمد لله" },
    { tone: "t6", kicker: tr("{n} of 30", { n: j }), big: Math.round((page / 604) * 100), suffix: "%", unit: tr("of the Qur'an memorised"), viz: { kind: "ring", pct: (page / 604) * 100 },
      lines: [tr("Keep revising it: the Qur'an escapes faster than a camel from its rope."), "(al-Bukhārī 5033, Muslim 791)"], ar: "اللَّهُمَّ اجْعَلِ الْقُرْآنَ رَبِيعَ قَلْبِي" },
  ];
}

/* ---------- player ---------- */

const DUR = 6500;
export function Stories({ slides, onClose }: { slides: Slide[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => (i < slides.length - 1 ? setI(i + 1) : undefined), DUR);
    return () => clearTimeout(t);
  }, [i, paused, slides.length]);
  const s = slides[i];
  useEffect(() => {
    haptic(6);
    if (s.confetti) setTimeout(() => burst(innerWidth / 2, innerHeight * 0.35, true), 500);
  }, [i, s.confetti]);
  const go = (d: number) => setI((x) => Math.max(0, Math.min(slides.length - 1, x + d)));
  return (
    <motion.div className={`yr ${s.tone}`} initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}
      onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerCancel={() => setPaused(false)}>
      <div className="yr-glow" aria-hidden="true" />
      <div className="yr-bars">{slides.map((_, k) => <i key={k}><em className={k < i ? "full" : k === i && !paused ? "run" : k === i ? "hold" : ""} key={`${k}-${i}`} /></i>)}</div>
      <button className="yr-x" onClick={onClose} aria-label={tr("Close")}>✕</button>
      <AnimatePresence mode="wait">
        <motion.div key={i} className="yr-body" initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -18 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
          <div className="yr-kick">{s.kicker}</div>
          {s.big != null && s.big !== "" && (
            <motion.div className="yr-big num" initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.1, type: "spring", stiffness: 220, damping: 16 }}>
              {typeof s.big === "number" ? <CountUp to={s.big} decimals={s.decimals} /> : s.big}{s.suffix && <small>{s.suffix}</small>}
            </motion.div>
          )}
          {s.unit && <div className="yr-unit">{s.unit}</div>}
          {s.delta && s.delta.v !== 0 && (
            <motion.div className={`yr-delta ${s.delta.v > 0 ? "up" : "down"}`} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.6 }}>
              {s.delta.v > 0 ? "▲" : "▼"} {s.delta.v > 0 ? "+" : ""}{s.delta.v}{s.delta.unit ?? ""} <span>{s.delta.label}</span>
            </motion.div>
          )}
          {s.viz && <motion.div className="yr-viz" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }}><VizView v={s.viz} /></motion.div>}
          <div className="yr-lines">{(s.lines ?? []).map((l, k) => <motion.p key={k} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 + k * 0.15 }}>{l}</motion.p>)}</div>
          {s.ar && <motion.div className="yr-ar" dir="rtl" lang="ar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8, duration: 0.8 }}>{s.ar}</motion.div>}
        </motion.div>
      </AnimatePresence>
      <button className="yr-prev" aria-label={tr("Previous")} onClick={() => go(-1)} />
      <button className="yr-next" aria-label={tr("Next")} onClick={() => (i === slides.length - 1 ? onClose() : go(1))} />
    </motion.div>
  );
}

/** Opens a story full-screen from anywhere. */
export function StoryHost({ slides, onClose }: { slides: Slide[] | null; onClose: () => void }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  useBackClose(!!slides, onClose);
  if (!host) return null;
  return createPortal(<AnimatePresence>{slides && <Stories slides={slides} onClose={onClose} />}</AnimatePresence>, host);
}

/* ---------- Record tab: every recap ---------- */

function usePeriods() {
  const { days, prefs } = useStore();
  const ps = useMemo(() => periods(todayKey(), days, loc()), [days]);
  const make = (p: Period) => {
    const r = buildReview(days, prefs, p);
    const pv = p.kind === "ramadan" ? null : buildReview(days, prefs, previousOf(p));
    return { r, slides: slidesFor(p, r, pv) };
  };
  return { ps, make };
}

const KIND_ICON: Record<string, string> = { week: "7", month: "30", year: "★", ramadan: "☾" };

export default function RecapsCard() {
  const { ps, make } = usePeriods();
  const { days, prefs } = useStore();
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const stats = useMemo(() => Object.fromEntries(ps.map((p) => [p.id, buildReview(days, prefs, p)])), [ps, days, prefs]);
  return (
    <section className="card yrcard">
      <div className="ch"><h2>{tr("Recaps")}<span className="ar">حصاد</span></h2></div>
      <div className="recaps">
        {ps.map((p, i) => {
          const r = stats[p.id];
          return (
            <motion.button key={p.id} className={`recap rc-${p.kind} ${i === 0 ? "wide" : ""}`} disabled={!r.days} {...tap}
              onClick={() => { setSlides(make(p).slides); haptic(12); }}>
              <span className="rc-ic num">{KIND_ICON[p.kind]}</span>
              <b>{tr(p.label)}</b>
              <small>{r.days ? tr("{d} days · {a} avg", { d: r.days, a: Math.round(r.avg) }) : tr("Nothing yet")}</small>
              <span className="rc-go" aria-hidden="true">▶</span>
            </motion.button>
          );
        })}
      </div>
      <StoryHost slides={slides} onClose={() => setSlides(null)} />
    </section>
  );
}

/* ---------- Today: "your week is wrapped" ---------- */

const SEEN = "muhasaba-recap-seen";
/** On a new week (and a new month), a banner offers last week's (or month's) recap until you open or dismiss it. */
export function RecapBanner() {
  const { days, prefs, cur } = useStore();
  const t = todayKey();
  const [seen, setSeen] = useState<string[]>([]);
  const [slides, setSlides] = useState<Slide[] | null>(null);
  useEffect(() => { try { setSeen(JSON.parse(localStorage.getItem(SEEN) || "[]")); } catch { /* ignore */ } }, []);
  const ps = useMemo(() => periods(t, days, loc()), [t, days]);
  // Last month during its first 3 days, otherwise last week during Mon–Wed.
  const offer = useMemo(() => {
    const lm = ps.find((p) => p.kind === "month" && p.done);
    const lw = ps.find((p) => p.kind === "week" && p.done);
    const dom = parseKey(t).getDate(), dow = (parseKey(t).getDay() + 6) % 7;
    const cand = [dom <= 3 ? lm : null, dow <= 2 ? lw : null].filter((x): x is Period => !!x && !seen.includes(x.id));
    return cand.find((p) => buildReview(days, prefs, p).days >= 3) ?? null;
  }, [ps, seen, t, days, prefs]);
  if (!offer || cur !== t) return null;
  const mark = () => { const n = [...seen, offer.id].slice(-30); setSeen(n); try { localStorage.setItem(SEEN, JSON.stringify(n)); } catch { /* ignore */ } };
  const play = () => {
    const r = buildReview(days, prefs, offer);
    setSlides(slidesFor(offer, r, buildReview(days, prefs, previousOf(offer))));
    haptic(14);
  };
  return (
    <>
      <motion.div className={`recapban rc-${offer.kind}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <button className="rb-main" onClick={play}>
          <span className="rb-ic">✨</span>
          <span><b>{offer.kind === "week" ? tr("Your week is wrapped") : tr("Your {m} is wrapped", { m: tr(offer.label) })}</b><small>{tr("Tap to play your recap")}</small></span>
          <span className="rb-go">▶</span>
        </button>
        <button className="rb-x" aria-label={tr("Dismiss")} onClick={mark}>✕</button>
      </motion.div>
      <StoryHost slides={slides} onClose={() => { setSlides(null); mark(); }} />
    </>
  );
}

/* ---------- Qur'an: a juz completed ---------- */
export function useJuzStory() {
  const [slides, setSlides] = useState<Slide[] | null>(null);
  return { slides, show: (j: number, page: number) => setSlides(juzSlides(j, page)), host: <StoryHost slides={slides} onClose={() => setSlides(null)} /> };
}

