"use client";
import { getLang, tr } from "@/lib/i18n";
import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { addDays, shortDate } from "@/lib/dates";
import { useStore } from "@/lib/store";
import { allLessons, behind, mastered, srs, weaknesses, type L } from "@/lib/lang";
import { tap } from "../ui";
import { useLang } from "./Academy";
import { flag } from "./bits";

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

function Bars({ pts }: { pts: { d: string; v: number }[] }) {
  if (!pts.length) return <p className="note">{tr("No graded stories yet.")}</p>;
  const last = pts.slice(-20);
  return <div className="la-bars">{last.map((p, i) => <i key={i} title={`${shortDate(p.d)} · ${p.v}`} style={{ height: `${Math.max(6, p.v)}%` }} className={p.v >= 80 ? "good" : p.v >= 55 ? "mid" : "low"} />)}</div>;
}

export default function ProgressTab() {
  const { days, prefs, setPrefs } = useStore();
  const { today, n, startNext } = useLang();
  const [lang, setLang] = useState<L>("fr");
  const start = prefs.vocabStart || today;
  const lessons = useMemo(() => allLessons(days), [days]);
  const done = useMemo(() => new Map(lessons.filter((x) => x.log.done).map((x) => [x.n, x])), [lessons]);
  const states = useMemo(() => srs(days), [days]);
  const weak = useMemo(() => weaknesses(days), [days]);
  const late = behind(days, start, today);

  const stats = useMemo(() => {
    let conjOk = 0, conjAll = 0, fixOk = 0, fixAll = 0;
    const story: Record<L, { d: string; v: number; g: number }[]> = { en: [], fr: [] };
    for (const { date, log } of lessons) {
      for (const c of log.ex?.conj ?? []) { const r = log.res?.[c.id]; if (r?.ok !== undefined) { conjAll++; if (r.ok) conjOk++; } }
      for (const c of [...(log.ex?.recall ?? []), ...(log.ex?.blanks ?? [])]) { const r = log.res?.[c.id]; if (r?.ok !== undefined) { fixAll++; if (r.ok) fixOk++; } }
      for (const l of ["en", "fr"] as L[]) { const g = log.grades?.[l]?.[0]; if (g) story[l].push({ d: date, v: g.total, g: g.cats?.grammar ?? 0 }); }
    }
    const exams = Object.entries(days).filter(([, d]) => d.vocab?.exam?.grades).map(([k, d]) => ({ d: k, en: d.vocab!.exam!.grades!.en?.[0]?.total, fr: d.vocab!.exam!.grades!.fr?.[0]?.total, w: d.vocab!.exam!.week })).sort((a, b) => (a.d < b.d ? -1 : 1));
    const speak = Object.values(days).reduce((a, d) => a + (d.vocab?.speakMin ?? 0), 0);
    // Streak: days in a row (to today or yesterday) with lesson work or reviews.
    const active = (k: string) => { const v = days[k]?.vocab; return !!v && (Object.values(v.lessons ?? {}).some((l) => l.done) || !!v.rev?.length || !!v.exam?.done); };
    let streak = 0, k = active(today) ? today : addDays(today, -1);
    while (active(k)) { streak++; k = addDays(k, -1); }
    const month = today.slice(0, 7), prevMonth = addDays(today.slice(0, 7) + "-01", -1).slice(0, 7);
    const mAvg = (l: L, m: string) => avg(story[l].filter((x) => x.d.startsWith(m)).map((x) => x.v));
    return { conjOk, conjAll, fixOk, fixAll, story, exams, speak, streak, mAvg: (l: L) => [mAvg(l, prevMonth), mAvg(l, month)] as const };
  }, [lessons, days, today]);

  const pct = Math.round((done.size / 365) * 100);
  const due = states.filter((s) => s.due <= today).length;
  const gram = (l: L) => { const g = stats.story[l].map((x) => x.g); const a = avg(g); return a == null ? "–" : `${Math.round((a / 25) * 100)}%`; };
  const [pm, cm] = stats.mAvg(lang);

  // Calendar: the last three weeks, this week and next, Monday first.
  const wd = (new Date(today + "T12:00:00").getDay() + 6) % 7; // Monday = 0
  const first = addDays(today, -wd - 21);
  const cal = Array.from({ length: 35 }, (_, i) => addDays(first, i));
  const dayState = (k: string) => {
    if (k < start) return "pre";
    const v = days[k]?.vocab;
    if (v && Object.values(v.lessons ?? {}).some((l) => l.done)) return "done";
    if (v && Object.keys(v.lessons ?? {}).length) return "part";
    if (k === today) return "today";
    return k < today ? "missed" : "up";
  };

  const exportAll = () => {
    const rows = [["lesson", "date", "language", "word", "story score", "grammar /25"]];
    for (const { date, n: ln, log } of lessons) for (const [w, l] of log.ws ?? []) rows.push([String(ln), date, l, w, String(log.grades?.[l]?.[0]?.total ?? ""), String(log.grades?.[l]?.[0]?.cats?.grammar ?? "")]);
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const subs = lessons.map(({ date, n: ln, log }) => ({ lesson: ln, date, stories: log.story, grades: log.grades, answers: log.ans })).filter((x) => x.stories || x.answers);
    const exams = Object.entries(days).filter(([, d]) => d.vocab?.exam).map(([k, d]) => ({ date: k, ...d.vocab!.exam }));
    const dl = (name: string, data: string, type: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    dl("muhasaba-vocabulary.csv", csv, "text/csv");
    dl("muhasaba-writing-and-exams.json", JSON.stringify({ submissions: subs, exams, mistakes: weak }, null, 2), "application/json");
  };

  return (
    <div className="la-col">
      <div className="la-stats">
        <div><b className="num">{n}</b><small>{tr("current lesson")}</small></div>
        <div><b className="num">{pct}%</b><small>{tr("of the year")}</small></div>
        <div><b className="num">{stats.streak}</b><small>{tr("day streak")}</small></div>
      </div>
      <div className="la-yearbar"><i style={{ width: `${pct}%` }} /></div>
      {late > 0 && (
        <div className="la-finish"><b>{tr("{n} lessons behind the calendar", { n: late })}</b>
          <p className="note">{tr("Missed days are never lost: finish today's lesson, then start the next one to catch up.")}</p>
          {done.has(n) && <motion.button className="btn ghost wide" onClick={startNext} {...tap}>{tr("Start lesson {n}", { n: n + 1 })}</motion.button>}
        </div>
      )}
      <div className="la-stats">
        <div><b className="num">{states.length}</b><small>{tr("words studied")}</small></div>
        <div><b className="num">{states.filter(mastered).length}</b><small>{tr("mastered")}</small></div>
        <div><b className="num">{due}</b><small>{tr("due for review")}</small></div>
        <div><b className="num">{stats.conjAll ? Math.round((stats.conjOk / stats.conjAll) * 100) : "–"}{stats.conjAll ? "%" : ""}</b><small>{tr("conjugation")}</small></div>
        <div><b className="num">{stats.fixAll ? Math.round((stats.fixOk / stats.fixAll) * 100) : "–"}{stats.fixAll ? "%" : ""}</b><small>{tr("recall & blanks")}</small></div>
        <div><b className="num">{Math.round(stats.speak)}</b><small>{tr("min speaking")}</small></div>
      </div>

      <section>
        <div className="la-langsw">{(["fr", "en"] as L[]).map((l) => <button key={l} className={lang === l ? "on" : ""} onClick={() => setLang(l)}>{flag(l)} {l === "fr" ? "Français" : "English"}</button>)}</div>
        <div className="la-stats">
          <div><b className="num">{avg(stats.story[lang].map((x) => x.v)) ?? "–"}</b><small>{tr("average story /100")}</small></div>
          <div><b className="num">{gram(lang)}</b><small>{tr("grammar")}</small></div>
          <div><b className="num">{cm ?? "–"}</b><small>{pm != null && cm != null ? tr("this month ({d})", { d: `${cm - pm >= 0 ? "+" : ""}${cm - pm}` }) : tr("this month")}</small></div>
        </div>
        <div className="lab">{tr("Story scores")}</div>
        <Bars pts={stats.story[lang]} />
        {stats.exams.length > 0 && <><div className="lab">{tr("Sunday exams")}</div>
          <ul className="la-ul">{stats.exams.map((e) => <li key={e.d}>{tr("Week {w}", { w: e.w })} · {shortDate(e.d)}: <b className="num">{e[lang] ?? "–"}</b>/100</li>)}</ul></>}
      </section>

      <section>
        <div className="lab">{tr("Calendar")}</div>
        <div className="la-cal">{(getLang() === "fr" ? ["L", "M", "M", "J", "V", "S", "D"] : ["M", "T", "W", "T", "F", "S", "S"]).map((d, i) => <b key={i}>{d}</b>)}{cal.map((k) => <i key={k} className={dayState(k)} title={shortDate(k)}>{Number(k.slice(8))}</i>)}</div>
        <p className="note"><span className="la-key done" /> {tr("done")} <span className="la-key part" /> {tr("started")} <span className="la-key missed" /> {tr("missed")}</p>
      </section>

      <section>
        <div className="lab">{tr("Mistakes notebook")}</div>
        {weak.length ? <ul className="la-mist">{weak.slice(0, 40).map((w, i) => (
          <li key={i}>{w.what && w.what !== w.right && <><s>{w.what}</s> → </>}<b>{w.right}</b>{w.times > 1 && <span className="pill">×{w.times}</span>}{w.why && <small>{w.why}</small>}</li>
        ))}</ul> : <p className="note">{tr("Your mistakes collect here, and the ones you repeat come back in your next exercises.")}</p>}
      </section>

      <section>
        <div className="lab">{tr("Settings")}</div>
        <label className="la-set">{tr("Start date (day 1)")} <input type="date" value={start} onChange={(e) => e.target.value && setPrefs({ vocabStart: e.target.value })} /></label>
        {Object.keys(prefs.vocabSwap ?? {}).length > 0 && <p className="note">{tr("Words swapped because you already master them: {w}", { w: Object.entries(prefs.vocabSwap ?? {}).map(([a, b]) => `${a} → ${b}`).join(", ") })}</p>}
        <motion.button className="btn ghost wide" onClick={exportAll} {...tap}>{tr("Export vocabulary, writing, scores and exams")}</motion.button>
      </section>
    </div>
  );
}
