"use client";
import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { addDays, todayKey } from "@/lib/dates";
import { haptic, toast } from "@/lib/fx";
import { getLang, num, tr } from "@/lib/i18n";
import { fmtTime, mosqueDay, untilText } from "@/lib/prayerTimes";
import { blankRamadan, IFTAR_DUA, khatmPlan, QADR_DUA, RAM_PTS, ramadanDay, ramadanPoints, type RamadanLog } from "@/lib/ramadan";
import { fmt } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { CardShell, CheckRow, Pill, Segmented, tap } from "./ui";

/** Ramadan day for the day you're looking at (or null). */
export function useRamadan() {
  const { cur, prefs } = useStore();
  return useMemo(() => ramadanDay(cur, prefs, todayKey()), [cur, prefs]);
}

/** In the top card during Ramadan: time left until iftar (or until suhoor ends). */
export function RamadanChip() {
  const { prefs } = useStore();
  const r = useRamadan();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 20000); return () => clearInterval(t); }, []);
  if (!r) return null;
  const t = todayKey();
  let today, tomorrow;
  try {
    const mosque = prefs.mosque?.[prefs.prayerLoc.id];
    today = mosqueDay(t, prefs.prayerLoc, prefs.asr, mosque, prefs.gender !== "f").times;
    tomorrow = mosqueDay(addDays(t, 1), prefs.prayerLoc, prefs.asr, mosque, prefs.gender !== "f").times;
  } catch { return null; }
  const fajr = today.subh, iftar = today.maghrib;
  // Before Subh: suhoor. During the day: iftar. After Maghrib: tomorrow's suhoor.
  const phase = now < fajr ? "suhoor" : now < iftar ? "iftar" : "night";
  const target = phase === "suhoor" ? fajr : phase === "iftar" ? iftar : tomorrow.subh;
  const ms = target.getTime() - now.getTime();
  return (
    <motion.div className={`ramchip ${phase}`} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
      <span className="rc-moon" aria-hidden="true">🌙</span>
      <span className="rc-main">
        <b>{tr("Ramadan · day {n}", { n: r.n })}{r.preview ? ` · ${tr("preview")}` : ""}</b>
        <small>{phase === "iftar" ? tr("Iftar at {t}", { t: fmtTime(iftar, prefs.prayerLoc.tz) }) : tr("Suhoor until the Subh adhan, {t}", { t: fmtTime(target, prefs.prayerLoc.tz) })}</small>
      </span>
      <span className="rc-in num">{tr("in {t}", { t: untilText(ms, getLang()) })}</span>
    </motion.div>
  );
}

const TARAWIH = [0, 8, 11, 20] as const;

/** The Ramadan card: fast, tarāwīḥ, khatm plan, ṣadaqah and (last ten) the Laylat al-Qadr duʿāʾ. */
export default function RamadanCard() {
  const { day, days, cur, update } = useStore();
  const r = useRamadan();
  const [showDua, setShowDua] = useState(false);
  if (!r) return null;
  const log: RamadanLog = day.ram ?? blankRamadan();
  const set = (fn: (x: RamadanLog) => void, e?: React.MouseEvent | null, quiet = false) =>
    update((d) => { d.ram = d.ram ?? blankRamadan(); fn(d.ram); }, e ?? null, quiet, { noConfirm: true });
  const plan = khatmPlan(days, r, cur);
  const doneToday = log.khatm;
  const total = plan.before + doneToday;
  const pts = ramadanPoints(day);
  return (
    <CardShell id="sec-r" title={tr("Ramadan")} ar="رمضان" value={pts} max={0} done={false} startOpen
      badge={<span className="badge gold num">+{fmt(pts)}</span>}
      summary={`${tr("Day {n}", { n: r.n })}${log.fast ? " · " + tr("fasting") : ""}${log.tarawih ? " · " + tr("tarāwīḥ {n}", { n: log.tarawih }) : ""}`}>
      <div className="ramhead">
        <div className="ramday num">{r.n}<small>/30</small></div>
        <div>
          <b>{r.lastTen ? tr("The last ten nights") : r.n <= 10 ? tr("The first ten") : tr("The middle ten")}</b>
          <small>{r.oddNight ? tr("Tonight is an odd night: seek Laylat al-Qadr.") : tr("Every day is a chance that won't come back until next year.")}</small>
        </div>
      </div>

      <div className="lab">{tr("Fasting today?")}</div>
      <Segmented ariaLabel={tr("Fasting today?")} value={log.fast == null ? undefined : log.fast ? "y" : "n"}
        options={[{ value: "y", label: "Fasting", tone: "top" }, { value: "n", label: "Not today", sub: "travel, illness…" }]}
        onSelect={(v, e) => { set((x) => { x.fast = x.fast === (v === "y") ? null : v === "y"; }, e); haptic(10); }} />

      <div className="lab">{tr("Tarāwīḥ / qiyām")} <em className="pts-inline">+{RAM_PTS.tarawih}</em></div>
      <div className="row">
        {TARAWIH.map((n) => (
          <Pill key={n} on={log.tarawih === n && (n > 0 || !!day.ram)} onClick={(e) => set((x) => { x.tarawih = n; if (!n) x.tarawihMosque = false; }, e)}>
            {n ? tr("{n} rakʿahs", { n }) : tr("None")}
          </Pill>
        ))}
        {log.tarawih > 0 && <Pill on={log.tarawihMosque} onClick={(e) => set((x) => { x.tarawihMosque = !x.tarawihMosque; }, e, true)}>🕌 {tr("At the mosque")}</Pill>}
      </div>

      <div className="khatm">
        <div className="kh-top">
          <div><b>{tr("Khatm this Ramadan")}</b><small>{tr("{a} / 604 pages · today's target {t}", { a: num(total), t: plan.target })}</small></div>
          <em className="pts-inline">+{RAM_PTS.khatm}</em>
        </div>
        <div className="kh-bar"><motion.i initial={false} animate={{ width: `${Math.min(100, (total / 604) * 100)}%` }} /><b style={{ left: `${Math.min(100, ((plan.before + plan.target) / 604) * 100)}%` }} /></div>
        <div className="kh-step">
          <motion.button className="sb" {...tap} aria-label={tr("Fewer pages")} onClick={(e) => set((x) => { x.khatm = Math.max(0, x.khatm - 1); }, e, true)}>−</motion.button>
          <div><b className="num">{doneToday}</b> <span>{tr("pages read today")}</span></div>
          <motion.button className="sb" {...tap} aria-label={tr("More pages")} onClick={(e) => set((x) => { x.khatm = Math.min(604, x.khatm + 1); }, e, true)}>+</motion.button>
          <motion.button className="btn ghost" {...tap} onClick={(e) => { set((x) => { x.khatm = Math.max(x.khatm, plan.target); }, e); if (plan.target) toast(tr("{n} pages logged. Mā shāʾ Allāh.", { n: plan.target })); }}>{tr("Target done")}</motion.button>
        </div>
        <p className="note">{plan.behind > 0 ? tr("{n} pages behind the pace for a khatm by day 29.", { n: plan.behind }) : total >= 604 ? tr("Khatm complete. Allāhumma taqabbal.") : tr("On pace to finish the Mushaf by day 29.")}</p>
      </div>

      <div className="checks">
        <CheckRow on={log.sadaqa} title={tr("Gave ṣadaqah today")} sub={tr("Even a date, even a smile")} points={RAM_PTS.sadaqa} onToggle={(e) => set((x) => { x.sadaqa = !x.sadaqa; }, e)} />
        {r.lastTen && <CheckRow on={log.qadr} title={tr("Laylat al-Qadr duʿāʾ")} sub={QADR_DUA.tr} points={RAM_PTS.qadr} onToggle={(e) => set((x) => { x.qadr = !x.qadr; }, e)} />}
      </div>

      <motion.button className="duabtn" onClick={() => setShowDua(!showDua)} {...tap}>
        🤲 {showDua ? tr("Hide the duʿāʾ") : r.lastTen ? tr("Duʿāʾ for Laylat al-Qadr and iftar") : tr("Duʿāʾ at iftar")}
      </motion.button>
      {showDua && (
        <motion.div className="duas" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          {[...(r.lastTen ? [{ d: QADR_DUA, src: "at-Tirmidhī 3513" }] : []), { d: IFTAR_DUA, src: "Abū Dāwūd 2357" }].map(({ d, src }) => (
            <div key={src} className="dua">
              <p className="ar" dir="rtl" lang="ar">{d.ar}</p>
              <p className="trl">{d.tr}</p>
              <p className="mean">{tr(d.en)}</p>
              <small>{src}</small>
            </div>
          ))}
        </motion.div>
      )}
    </CardShell>
  );
}
