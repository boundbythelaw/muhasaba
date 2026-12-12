"use client";
import { tr } from "@/lib/i18n";
import { AnimatePresence, motion } from "framer-motion";
import { clock } from "@/lib/dates";
import { useNow, useStore } from "@/lib/store";
import { LINES } from "@/lib/goals";
import { haptic, toast } from "@/lib/fx";
import type { RunningTimer } from "@/lib/types";
import { tap } from "./ui";

/** Time on the clock: what was banked before the last pause, plus the current stretch. */
export const elapsed = (t: RunningTimer, now: number) => (t.acc ?? 0) + (t.paused ? 0 : now - t.start);

/**
 * The ḥifẓ timer. Pause for a break and carry on; tap "Page done" after each page, which logs the page
 * (with its own time) straight away. Come back later in the day for a second sitting: it carries on from
 * the pages already logged.
 */
export default function HifzTimer({ unit, firstPage }: { unit: number; firstPage: number }) {
  const { day, cur, timers, setTimers, update } = useStore();
  const t = timers.hifz?.day === cur ? timers.hifz : null;
  const now = useNow(!!t && !t.paused);
  const q = day.quran;
  const ms = t ? elapsed(t, now) : 0;
  const laps = t?.laps ?? [];
  const lineGoal = unit < 1;
  // Which page is being worked on now (pages already logged today come first).
  const nextPage = Math.min(604, firstPage + Math.floor(q.mem + 1e-6));

  const start = () => {
    setTimers((x) => ({ ...x, hifz: { day: cur, start: Date.now(), acc: 0, laps: [] } }));
    haptic(15); toast(tr("Bismillāh. Timer running."));
  };
  const pause = () => setTimers((x) => {
    const h = x.hifz; if (!h) return x;
    return { ...x, hifz: h.paused ? { ...h, start: Date.now(), paused: undefined } : { ...h, acc: elapsed(h, Date.now()), paused: Date.now() } };
  });
  /** A page (or the line portion) is memorised: log it now with the minutes since the last one. */
  const lap = (e: React.MouseEvent) => {
    if (!t) return;
    const at = elapsed(t, Date.now());
    const since = at - (laps[laps.length - 1] ?? 0);
    const mins = Math.max(1, Math.round(since / 60000));
    setTimers((x) => (x.hifz ? { ...x, hifz: { ...x.hifz, laps: [...(x.hifz.laps ?? []), at] } } : x));
    update((d) => {
      d.quran.mem = Math.min(40, Math.round((d.quran.mem + unit) * LINES) / LINES);
      d.quran.pageMin = [...(d.quran.pageMin ?? []), mins];
    }, e, false, { noConfirm: true });
    haptic(20);
    toast(lineGoal ? tr("Portion logged · {m} min", { m: mins }) : tr("Page {p} logged · {m} min", { p: nextPage, m: mins }));
  };
  /** End the sitting: its minutes go to today. With no page tapped, the day's goal is counted as done. */
  const finish = (e: React.MouseEvent) => {
    if (!t) return;
    const m = Math.max(1, Math.round(elapsed(t, Date.now()) / 60000));
    const anyLap = laps.length > 0;
    setTimers((x) => { delete x.hifz; return x; });
    update((d) => { d.quran.minutes = (d.quran.minutes ?? 0) + m; if (!anyLap && !d.quran.mem) d.quran.mem = unit < 1 ? unit : Math.max(1, unit); }, e, false, { noConfirm: true });
    toast(anyLap ? tr("{m} min logged, {n} logged this sitting.", { m, n: lineGoal ? tr("{n} portions", { n: laps.length }) : tr("{n} pages", { n: laps.length }) }) : tr("{m} min logged.", { m }));
  };

  return (
    <motion.div className={`htimer ${t ? (t.paused ? "paused" : "run") : ""}`} layout transition={{ type: "spring", stiffness: 400, damping: 34 }}>
      <div className="htm-top">
        <div className="clock num">
          <AnimatePresence>{t && !t.paused && <motion.span className="dot" initial={{ scale: 0 }} animate={{ scale: 1, opacity: [1, 0.25, 1] }} exit={{ scale: 0 }} transition={{ opacity: { repeat: Infinity, duration: 1 } }} />}</AnimatePresence>
          {clock(ms)}
        </div>
        <div className="txt">
          {!t ? (q.minutes ? tr("{m} min so far today. Start another sitting whenever you're ready.", { m: q.minutes }) : tr("Time your memorisation. Pause for breaks, tap “Page done” after each page."))
            : t.paused ? tr("Paused. Take your break, then carry on.")
            : lineGoal ? tr("Memorising… tap “Done” when the portion is solid.") : tr("Memorising page {p}…", { p: nextPage })}
        </div>
      </div>
      {!t ? (
        <motion.button className="btn ghost wide" onClick={start} {...tap}>{q.minutes ? tr("Start a new sitting") : tr("Start")}</motion.button>
      ) : (
        <div className="htm-btns">
          <motion.button className="btn ghost" onClick={pause} {...tap}>{t.paused ? tr("▶ Resume") : tr("❚❚ Pause")}</motion.button>
          <motion.button className="btn" onClick={lap} disabled={!!t.paused} {...tap}>{lineGoal ? tr("✓ Done") : tr("✓ Page done")}</motion.button>
          <motion.button className="btn ghost" onClick={finish} {...tap}>{tr("Finish")}</motion.button>
        </div>
      )}
      <AnimatePresence initial={false}>
        {t && laps.length > 0 && (
          <motion.ol className="htm-laps" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            {laps.map((at, i) => {
              const m = Math.max(1, Math.round((at - (laps[i - 1] ?? 0)) / 60000));
              const p = nextPage - laps.length + i;
              return <li key={i}><span>{lineGoal ? tr("Portion {n}", { n: i + 1 }) : tr("Page {p}", { p })}</span><b className="num">{tr("{m} min", { m })}</b></li>;
            })}
          </motion.ol>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
