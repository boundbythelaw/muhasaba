"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { adhkarFor, textOf, type Period } from "@/lib/adhkar";
import { burst, haptic, toast } from "@/lib/fx";
import { num, tr } from "@/lib/i18n";
import { fmtTime, mosqueDay } from "@/lib/prayerTimes";
import { useStore } from "@/lib/store";
import { BottomSheet } from "./Sheets";
import { tap } from "./ui";

const key = (date: string, p: Period) => `muhasaba-adhkar-${date}-${p}`;
function load(date: string, p: Period): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(key(date, p)) || "{}") || {}; } catch { return {}; }
}
function save(date: string, p: Period, v: Record<string, number>) {
  try { localStorage.setItem(key(date, p), JSON.stringify(v)); } catch { /* ignore */ }
}

/** When to say them, from the day's prayer times. */
export function adhkarWindow(p: Period, date: string, prefs: ReturnType<typeof useStore>["prefs"]) {
  try {
    const t = mosqueDay(date, prefs.prayerLoc, prefs.asr).times;
    const tz = prefs.prayerLoc.tz;
    return p === "am"
      ? { from: fmtTime(t.subh, tz), to: fmtTime(t.sunrise, tz), late: fmtTime(t.dhuhr, tz) }
      : { from: fmtTime(t.asr, tz), to: fmtTime(t.maghrib, tz), late: fmtTime(t.isha, tz) };
  } catch { return null; }
}

/**
 * The morning or evening adhkār: when to say them, the words in Arabic, how many times, and where each comes
 * from. Tap a card to count; finishing them all ticks the bonus.
 */
export default function AdhkarSheet({ period, open, onClose }: { period: Period; open: boolean; onClose: () => void }) {
  const { cur, prefs, day, update } = useStore();
  const list = useMemo(() => adhkarFor(period), [period]);
  const [count, setCount] = useState<Record<string, number>>({});
  useEffect(() => { if (open) setCount(load(cur, period)); }, [open, cur, period]);
  const win = adhkarWindow(period, cur, prefs);
  const done = list.filter((d) => (count[d.id] ?? 0) >= d.n).length;
  const ticked = period === "am" ? day.bonus.adhkarAm : day.bonus.adhkarPm;

  const tapOne = (id: string, n: number, e: React.MouseEvent) => {
    const c = count[id] ?? 0;
    if (c >= n) return;
    const next = { ...count, [id]: c + 1 };
    setCount(next);
    save(cur, period, next);
    if (c + 1 >= n) {
      haptic([12, 30, 12]);
      const allDone = list.every((d) => (next[d.id] ?? 0) >= d.n);
      if (allDone && !ticked) {
        burst(e.clientX, e.clientY, true);
        void update((d) => { if (period === "am") d.bonus.adhkarAm = true; else d.bonus.adhkarPm = true; }, null, true, { noConfirm: true });
        toast(tr(period === "am" ? "Morning adhkār done. Bāraka Allāhu fīk." : "Evening adhkār done. Bāraka Allāhu fīk."));
      }
    } else haptic(6);
  };
  const reset = () => { setCount({}); save(cur, period, {}); haptic(8); };

  return (
    <BottomSheet open={open} onClose={onClose} label={tr(period === "am" ? "Morning adhkār" : "Evening adhkār")}>
      <div className="sheet-body adhkar">
        <div className="ad-head">
          <span className="ad-ico" aria-hidden="true">{period === "am" ? "☀️" : "🌙"}</span>
          <div>
            <h3>{tr(period === "am" ? "Morning adhkār" : "Evening adhkār")} <span className="ar">{period === "am" ? "أذكار الصباح" : "أذكار المساء"}</span></h3>
            <div className="ad-prog"><i style={{ width: `${(done / list.length) * 100}%` }} /></div>
            <small className="num">{tr("{a} of {b} done", { a: done, b: list.length })}</small>
          </div>
        </div>

        <div className="ad-when">
          <b>{tr("When")}</b>
          {win && (period === "am"
            ? <p>{tr("Best: after the Subh prayer until sunrise, today {a} → {b}. Missed it? Say them before Dhuhr ({c}): late is better than never.", { a: win.from, b: win.to, c: win.late })}</p>
            : <p>{tr("Best: after ʿAṣr until Maghrib, today {a} → {b}. Some scholars extend it into the first part of the night, until Isha ({c}).", { a: win.from, b: win.to, c: win.late })}</p>)}
          <p className="ar ad-ayah">وَسَبِّحْ بِحَمْدِ رَبِّكَ قَبْلَ طُلُوعِ الشَّمْسِ وَقَبْلَ الْغُرُوبِ</p>
          <small>{tr("“And glorify the praise of your Lord before sunrise and before sunset.” (Qāf 50:39). Ibn al-Qayyim: the morning adhkār are from Fajr to sunrise, the evening ones from ʿAṣr to sunset.")}</small>
        </div>

        <div className="ad-list">
          {list.map((d, i) => {
            const c = count[d.id] ?? 0, full = c >= d.n;
            return (
              <motion.div key={d.id} className={`ad-card ${full ? "done" : ""}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 6) * 0.03 }}>
                <div className="ad-top">
                  <span className="ad-n num">{i + 1}</span>
                  <b>{tr(d.title)}</b>
                  <span className="ad-x num">×{d.n}</span>
                </div>
                {d.pre && <p className="ar ad-pre" dir="rtl" lang="ar">{d.pre}</p>}
                <p className="ar ad-ar" dir="rtl" lang="ar">{textOf(d, period)}</p>
                <small className="ad-src">{tr(d.src)}</small>
                <motion.button className={`ad-count ${full ? "full" : ""}`} whileTap={{ scale: 0.95 }} onClick={(e) => tapOne(d.id, d.n, e)} aria-label={tr("Count")}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span key={c} className="num" initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }}>
                      {full ? "✓" : `${num(c)} / ${num(d.n)}`}
                    </motion.span>
                  </AnimatePresence>
                  <i style={{ width: `${(c / d.n) * 100}%` }} />
                </motion.button>
              </motion.div>
            );
          })}
        </div>
        <p className="note">{tr("Only narrations most hadith scholars accept are listed (the core of Ḥiṣn al-Muslim). Counts are saved for today on this phone.")}</p>
        <div className="sheet-foot">
          {done > 0 && <motion.button className="btn ghost" {...tap} onClick={reset}>{tr("Start over")}</motion.button>}
          <motion.button className="btn big" {...tap} onClick={onClose}>{tr("Done")}</motion.button>
        </div>
      </div>
    </BottomSheet>
  );
}
