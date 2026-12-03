"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { CAL_DEFAULT, planFor, type CalPrefs } from "@/lib/calendarPlan";
import { todayKey } from "@/lib/dates";
import { haptic, toast } from "@/lib/fx";
import { tr } from "@/lib/i18n";
import { fmtTime } from "@/lib/prayerTimes";
import { postToSheet } from "@/lib/sheetSync";
import { useStore } from "@/lib/store";
import { tap } from "./ui";

const KEY = "muhasaba-cal";
type Status = { hash?: string; at?: number; error?: string };
const readStatus = (): Status => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } };
const writeStatus = (s: Status) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } dispatchEvent(new Event(KEY)); };
const hashOf = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };

/**
 * Keeps today's and tomorrow's plan in your Google Calendar (a "Muhasaba" calendar your sheet manages).
 * Sends only when something changed: new day, new mosque times, new settings.
 */
export function useCalendarSync() {
  const { prefs, sheet } = useStore();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 30 * 60 * 1000);
    const v = () => { if (document.visibilityState === "visible") setTick((x) => x + 1); };
    document.addEventListener("visibilitychange", v);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, []);
  useEffect(() => {
    const cal = prefs.cal;
    if (!cal?.on || !sheet.url) return;
    let days;
    try { days = planFor(todayKey(), prefs, cal); } catch { return; }
    const body = JSON.stringify(days);
    const hash = hashOf(body);
    const st = readStatus();
    if (st.hash === hash && !st.error) return;
    void postToSheet(sheet.url, { calendar: { days } }, true).then((r) => {
      if (r.ok) writeStatus({ hash, at: Date.now() });
      else writeStatus({ ...st, error: r.error === "unreachable" ? "update" : r.error || "error" });
    });
  }, [prefs, sheet.url, tick]);
}

function TimeRow({ label, icon, v, onChange, defAt, defMin }: { label: string; icon: string; v?: { at: string; min: number } | null; onChange: (x: { at: string; min: number } | null) => void; defAt: string; defMin: number }) {
  return (
    <div className={`calrow ${v ? "on" : ""}`}>
      <button className="calchk" aria-pressed={!!v} onClick={() => { onChange(v ? null : { at: defAt, min: defMin }); haptic(6); }}>
        <i>{v ? "✓" : ""}</i><span>{icon} {tr(label)}</span>
      </button>
      {v && (
        <div className="calt">
          <input type="time" value={v.at} onChange={(e) => onChange({ ...v, at: e.target.value })} aria-label={tr(label)} />
          <select value={v.min} onChange={(e) => onChange({ ...v, min: Number(e.target.value) })} aria-label={tr("Duration")}>
            {[15, 20, 30, 45, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}

export default function CalendarCard() {
  const { prefs, setPrefs, sheet } = useStore();
  const cal: CalPrefs = { ...CAL_DEFAULT, ...(prefs.cal ?? {}) };
  const set = (p: Partial<CalPrefs>) => setPrefs({ cal: { ...cal, ...p } });
  const [st, setSt] = useState<Status>({});
  useEffect(() => { setSt(readStatus()); const f = () => setSt(readStatus()); addEventListener(KEY, f); return () => removeEventListener(KEY, f); }, []);
  const preview = useMemo(() => { try { return planFor(todayKey(), prefs, cal)[1].events; } catch { return []; } }, [prefs, cal]);
  const tz = prefs.prayerLoc.tz;
  return (
    <section className="card calcard">
      <div className="ch"><h2>{tr("Google Calendar")}<span className="ar">التقويم</span></h2>
        <button className={`switch ${cal.on ? "on" : ""}`} role="switch" aria-checked={cal.on} aria-label={tr("Google Calendar plan")}
          onClick={() => { if (!sheet.url) { toast(tr("Connect your Google Sheet first.")); return; } set({ on: !cal.on }); haptic(10); }}><i /></button>
      </div>
      <p className="sub">{tr("Your sheet writes today and tomorrow into a “Muhasaba” calendar in your Google Calendar, with reminders: prayers (at the iqāma when your mosque's times are set), the adhkār windows, and your own blocks.")}</p>
      <AnimatePresence initial={false}>
        {cal.on && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} style={{ overflow: "hidden" }}>
            <div className="calrows">
              <div className={`calrow ${cal.prayers ? "on" : ""}`}><button className="calchk" aria-pressed={cal.prayers} onClick={() => set({ prayers: !cal.prayers })}><i>{cal.prayers ? "✓" : ""}</i><span>🕌 {tr("The five prayers")}</span></button></div>
              <div className={`calrow ${cal.adhkar ? "on" : ""}`}><button className="calchk" aria-pressed={cal.adhkar} onClick={() => set({ adhkar: !cal.adhkar })}><i>{cal.adhkar ? "✓" : ""}</i><span>☀️ {tr("Morning & evening adhkār")}</span></button></div>
              <TimeRow label="Ḥifẓ" icon="📖" v={cal.hifz} defAt="06:30" defMin={60} onChange={(x) => set({ hifz: x })} />
              <TimeRow label="Walk" icon="🚶" v={cal.walk} defAt="17:00" defMin={60} onChange={(x) => set({ walk: x })} />
              <TimeRow label="Productive time" icon="💼" v={cal.work} defAt="09:00" defMin={180} onChange={(x) => set({ work: x })} />
            </div>
            <div className="lab">{tr("Tomorrow")}</div>
            <div className="calprev">
              {preview.map((e, i) => <div key={i}><span className="num">{fmtTime(new Date(e.s), tz)}</span><b>{e.t}</b></div>)}
            </div>
            <p className="note">
              {st.error ? (st.error === "update" ? `⚠ ${tr("Your Apps Script needs the newest version for this.")}` : `⚠ ${st.error}`)
                : st.at ? `✓ ${tr("In your calendar · updated {t}", { t: new Date(st.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}` : tr("Sending…")}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
