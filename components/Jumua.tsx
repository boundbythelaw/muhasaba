"use client";
import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { blankBonus, JUMUA_PTS, jumuaPoints, SALAWAT_GOAL, type JumuaLog } from "@/lib/bonus";
import { isFriday } from "@/lib/constants";
import { addDays, todayKey } from "@/lib/dates";
import { burst, haptic } from "@/lib/fx";
import { getLang, num, tr } from "@/lib/i18n";
import { fmtTime, mosqueDay, untilText } from "@/lib/prayerTimes";
import { fmt } from "@/lib/scoring";
import { specialsOf, titleOf } from "@/lib/sunnah";
import { useStore } from "@/lib/store";
import { useFeat } from "@/lib/useFeat";
import { CardShell, CheckRow, tap } from "./ui";

const blank = (): JumuaLog => ({ ghusl: false, early: false, duaHour: false });

/** Friday: ghusl, going early, al-Kahf, 100 ṣalawāt and the last hour before Maghrib. */
export default function JumuaCard() {
  const { day, cur, prefs, update } = useStore();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  const times = useMemo(() => {
    try { return mosqueDay(cur, prefs.prayerLoc, prefs.asr, prefs.mosque?.[prefs.prayerLoc.id], prefs.gender !== "f").times; } catch { return null; }
  }, [cur, prefs]);
  if (!isFriday(cur)) return null;
  const j = day.jumua ?? blank();
  const men = prefs.gender !== "f";
  const sal = day.dhikr.salawat;
  const set = (fn: (x: JumuaLog) => void, e?: React.MouseEvent | null, quiet = false) =>
    update((d) => { d.jumua = d.jumua ?? blank(); fn(d.jumua); }, e ?? null, quiet, { noConfirm: true });
  const addSal = (n: number, e: React.MouseEvent) => {
    const before = sal;
    update((d) => { d.jumua = d.jumua ?? blank(); d.dhikr.salawat += n; }, null, true, { noConfirm: true });
    haptic(6);
    if (before < SALAWAT_GOAL && before + n >= SALAWAT_GOAL) burst(e.clientX, e.clientY, true);
  };
  // The last hour before Maghrib (Abū Dāwūd 1048).
  const mg = times?.maghrib;
  const hourStart = mg ? new Date(mg.getTime() - 60 * 60000) : null;
  const isToday = cur === todayKey();
  const inHour = !!(isToday && hourStart && mg && now >= hourStart && now < mg);
  const pts = jumuaPoints(day) + (day.bonus.kahf ? 5 : 0);
  return (
    <CardShell id="sec-j" title={tr("Jumuʿah")} ar="الجمعة" value={pts} max={0} done={false} startOpen
      badge={<span className="badge gold num">+{fmt(pts)}</span>}
      summary={tr("The best day the sun rises on")}>
      {inHour && mg && (
        <motion.div className="duahour live" initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
          <b>🤲 {tr("The hour of answered duʿāʾ is now")}</b>
          <small>{tr("Until Maghrib at {t} · {left} left", { t: fmtTime(mg, prefs.prayerLoc.tz), left: untilText(mg.getTime() - now.getTime(), getLang()) })}</small>
        </motion.div>
      )}
      <div className="checks">
        <CheckRow on={j.ghusl} title={tr("Ghusl")} sub={tr("Before going to Jumuʿah")} points={JUMUA_PTS.ghusl} onToggle={(e) => set((x) => { x.ghusl = !x.ghusl; }, e)} />
        {men && <CheckRow on={j.early} title={tr("Went early")} sub={tr("Whoever goes in the first hour, it is as if he offered a camel (al-Bukhārī 881)")} points={JUMUA_PTS.early} onToggle={(e) => set((x) => { x.early = !x.early; }, e)} />}
        <CheckRow on={day.bonus.kahf} title={tr("Sūrat al-Kahf")} sub={tr("A light between the two Fridays")} points={5}
          onToggle={(e) => update((d) => { d.bonus = d.bonus ?? blankBonus(); d.bonus.kahf = !d.bonus.kahf; d.jumua = d.jumua ?? blank(); }, e, false, { noConfirm: true })} />
        <CheckRow on={j.duaHour} title={tr("Duʿāʾ in the last hour")} sub={hourStart && mg ? `‎${fmtTime(hourStart, prefs.prayerLoc.tz)}–${fmtTime(mg, prefs.prayerLoc.tz)}` : tr("Before Maghrib")} points={JUMUA_PTS.duaHour} onToggle={(e) => set((x) => { x.duaHour = !x.duaHour; }, e)} />
      </div>
      <div className="salawat">
        <div className="sw-top">
          <div><b>{tr("Ṣalawāt on the Prophet ﷺ")}</b><small dir="rtl" lang="ar">اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ</small></div>
          <span className="sw-n num">{num(sal)}<small>/{SALAWAT_GOAL}</small></span>
        </div>
        <div className="sw-bar"><motion.i initial={false} animate={{ width: `${Math.min(100, (sal / SALAWAT_GOAL) * 100)}%` }} /></div>
        <div className="sw-btns">
          {[1, 10, 33].map((n) => <motion.button key={n} className="pill" {...tap} onClick={(e) => addSal(n, e)}>+{n}</motion.button>)}
          <em className="pts-inline">+{JUMUA_PTS.salawat} {tr("at {n}", { n: SALAWAT_GOAL })}</em>
        </div>
        <p className="note">{tr("Send many ṣalawāt on me on Friday, for they are shown to me. (Abū Dāwūd 1047)")}</p>
      </div>
    </CardShell>
  );
}

/** Today: what's special about today (and, after ʿAsr, tomorrow) in the Sunnah. */
export function SunnahBanner() {
  const { cur, day, update } = useStore();
  const feat = useFeat();
  const t = todayKey();
  const [hide, setHide] = useState<string>("");
  useEffect(() => { try { setHide(localStorage.getItem("muhasaba-sunnah-hide") || ""); } catch { /* ignore */ } }, []);
  if (!feat("sunnah") || cur !== t) return null;
  const today = specialsOf(t)[0];
  const evening = new Date().getHours() >= 16;
  const tmr = evening ? specialsOf(addDays(t, 1))[0] : undefined;
  const show = today ?? null;
  const key = `${t}:${show?.id ?? ""}:${tmr?.id ?? ""}`;
  if ((!show && !tmr) || hide === key) return null;
  return (
    <motion.div className={`sunnahban ${show?.big || tmr?.big ? "big" : ""}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      {show && (
        <div className="sb-row">
          <span className="sb-ic">{show.icon}</span>
          <span className="sb-tx"><b>{titleOf(show, tr)}</b><small>{tr(show.sub)} <i>({show.src})</i></small></span>
          {show.fast === "sunnah" && (
            <motion.button className={`pill ${day.bonus.fast ? "on" : ""}`} {...tap} onClick={(e) => update((d) => { d.bonus.fast = !d.bonus.fast; }, e)}>
              {day.bonus.fast ? `✓ ${tr("Fasting")}` : tr("I'm fasting")}
            </motion.button>
          )}
        </div>
      )}
      {tmr && (
        <div className="sb-row tmr">
          <span className="sb-ic">{tmr.icon}</span>
          <span className="sb-tx"><b>{tr("Tomorrow: {x}", { x: titleOf(tmr, tr) })}</b><small>{tmr.fast === "sunnah" ? tr("Make the intention tonight and wake for suḥūr.") : tr(tmr.sub)}</small></span>
        </div>
      )}
      <button className="sb-x" aria-label={tr("Dismiss")} onClick={() => { setHide(key); try { localStorage.setItem("muhasaba-sunnah-hide", key); } catch { /* ignore */ } }}>✕</button>
    </motion.div>
  );
}
