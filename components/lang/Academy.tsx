"use client";
import { tr } from "@/lib/i18n";
import { AnimatePresence, motion } from "framer-motion";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { todayKey } from "@/lib/dates";
import { haptic, toast } from "@/lib/fx";
import { useStore } from "@/lib/store";
import {
  ai, aiErrorText, allLessons, currentLesson, enPoint, findLesson, frPoint, genreOf, isSun, lessonWords, openTypes, speakMins,
  storyLen, techniqueOf, weaknesses, type Concept, type Entry, type Exercises, type L, type LessonLog, type Stories,
} from "@/lib/lang";
import { loadVocab, type VocabDay } from "@/lib/vocab";
import type { DayLog } from "@/lib/types";
import { tap } from "../ui";
import LessonTab from "./LessonTab";
import PracticeTab from "./PracticeTab";
import StoryTab from "./StoryTab";
import SpeakTab from "./SpeakTab";
import ExamTab from "./ExamTab";
import ReviewTab from "./ReviewTab";
import ProgressTab from "./ProgressTab";

export type Part = "wordsEn" | "wordsFr" | "grammarFr" | "grammarEn" | "ex" | "st";
interface Ctx {
  n: number; log: LessonLog; all: VocabDay[]; url: string; today: string;
  patch: (fn: (l: LessonLog) => void) => Promise<boolean>;
  patchDay: (fn: (d: DayLog) => void) => Promise<boolean>;
  busy: Partial<Record<Part, boolean>>; failed: Partial<Record<Part, string>>; regen: (p: Part) => void;
  go: (t: Tab) => void;
  /** Catch up: start the next lesson today. */
  startNext: () => void;
}
const LangCtx = createContext<Ctx | null>(null);
export const useLang = () => { const c = useContext(LangCtx); if (!c) throw new Error("no lang ctx"); return c; };

export type Tab = "lesson" | "practice" | "story" | "speak" | "exam" | "review" | "progress";
const TABS: { k: Tab; label: string; icon: string }[] = [
  { k: "lesson", label: "Lesson", icon: "📖" }, { k: "practice", label: "Practice", icon: "✍️" }, { k: "story", label: "Story", icon: "🪶" },
  { k: "speak", label: "Speak", icon: "🎙" }, { k: "exam", label: "Sunday", icon: "🏛" }, { k: "review", label: "Review", icon: "🔁" }, { k: "progress", label: "Progress", icon: "📈" },
];

/**
 * The language academy, full screen. Opens on today's lesson; each part (word entries, grammar, exercises,
 * stories and speaking) is written once by the AI in your sheet and saved on the day.
 */
export default function Academy({ open, onClose, start: startTab = "lesson" }: { open: boolean; onClose: () => void; start?: Tab }) {
  const { days, prefs, update, sheet, goTo, cur } = useStore();
  const today = todayKey();
  const [all, setAll] = useState<VocabDay[] | null>(null);
  const [tab, setTab] = useState<Tab>(startTab);
  useEffect(() => { if (open) setTab(startTab); }, [open, startTab]);
  useEffect(() => { if (open && !all) loadVocab().then(setAll).catch(() => toast(tr("Couldn't load the word list. Check your connection."))); }, [open, all]);
  // Everything is written on today's page.
  useEffect(() => { if (open && cur !== today) goTo(today); }, [open, cur, today, goTo]);

  const [nextReq, setNextReq] = useState(0);
  const base = currentLesson(days, today);
  const doneHere = !!days[today]?.vocab?.lessons?.[base]?.done || !!findLesson(days, base)?.log.done;
  const n = nextReq > base && doneHere ? Math.min(365, nextReq) : base;
  const found = findLesson(days, n);
  const log: LessonLog | undefined = days[today]?.vocab?.lessons?.[n] ?? found?.log;
  const url = sheet.url ?? "";

  const patchDay = useCallback((fn: (d: DayLog) => void) => update((d) => { d.vocab = d.vocab ?? {}; fn(d); }, null, true, { noConfirm: true }), [update]);
  const patch = useCallback((fn: (l: LessonLog) => void) => patchDay((d) => {
    const ls = (d.vocab!.lessons = d.vocab!.lessons ?? {});
    // A lesson started another day carries on here, with everything already written and answered.
    if (!ls[n]) ls[n] = found?.log ? JSON.parse(JSON.stringify(found.log)) : { ws: all ? lessonWords(all, n, prefs) : [] };
    if (!ls[n].ws?.length && all) ls[n].ws = lessonWords(all, n, prefs);
    fn(ls[n]);
  }), [patchDay, n, found, all, prefs]);

  // Start today's lesson as soon as the words are known.
  useEffect(() => { if (open && all && cur === today && !days[today]?.vocab?.lessons?.[n]) void patch(() => {}); }, [open, all, cur, today, n]); // eslint-disable-line react-hooks/exhaustive-deps

  const [busy, setBusy] = useState<Partial<Record<Part, boolean>>>({});
  const [failed, setFailed] = useState<Partial<Record<Part, string>>>({});
  const asked = useRef(new Set<string>());
  const weak = useMemo(() => weaknesses(days).slice(0, 8).map((w) => `${w.right}${w.why ? ` (${w.why})` : ""}`), [days]);

  const run = useCallback(async (p: Part) => {
    if (!url || !log?.ws?.length) return;
    const ws = log.ws;
    const en = ws.filter((w) => w[1] === "en").map((w) => w[0]), fr = ws.filter((w) => w[1] === "fr").map((w) => w[0]);
    const fp = frPoint(n), ep = enPoint(n);
    setBusy((b) => ({ ...b, [p]: true })); setFailed((f) => ({ ...f, [p]: undefined }));
    let ok = true, err = "";
    if (p === "wordsEn" || p === "wordsFr") {
      const lang: L = p === "wordsEn" ? "en" : "fr";
      const r = await ai<{ entries: Entry[] }>(url, "words", { lang, words: lang === "en" ? en : fr, n, focus: lang === "fr" ? fp.point : ep });
      if (r.ok) await patch((l) => { l.words = { ...(l.words ?? {}), [lang]: (r.data.entries ?? []).map((e) => ({ ...e, lang })) }; }); else { ok = false; err = r.error; }
    } else if (p === "grammarFr" || p === "grammarEn") {
      const lang: L = p === "grammarEn" ? "en" : "fr";
      const r = await ai<Concept>(url, "grammar", { lang, theme: fp.theme, point: lang === "fr" ? fp.point : ep, words: lang === "fr" ? fr : en });
      if (r.ok) await patch((l) => { l.grammar = { ...(l.grammar ?? {}), [lang]: r.data }; }); else { ok = false; err = r.error; }
    } else if (p === "ex") {
      const r = await ai<Exercises>(url, "exercises", { en, fr, frPoint: fp.point, enPoint: ep, weak, open: openTypes(n) });
      if (r.ok) await patch((l) => { l.ex = r.data; }); else { ok = false; err = r.error; }
    } else if (p === "st") {
      const old = all ? all.slice(Math.max(0, n - 15), n - 1).flatMap((d) => [d.en[0][0], d.fr[0][0]]).slice(-6) : [];
      const r = await ai<Stories>(url, "stories", { en, fr, genre: genreOf(n), len: storyLen(n), frPoint: fp.point, enPoint: ep, technique: techniqueOf(n), mins: speakMins(n), old });
      if (r.ok) await patch((l) => { l.st = r.data; }); else { ok = false; err = r.error; }
    }
    setBusy((b) => ({ ...b, [p]: false }));
    if (!ok) setFailed((f) => ({ ...f, [p]: aiErrorText(err, tr) }));
  }, [url, log?.ws, n, patch, weak, all]);

  // Ask for whatever part of today's lesson isn't written yet, once each.
  useEffect(() => {
    if (!open || !url || !log?.ws?.length || cur !== today) return;
    const need: Part[] = [];
    if (!log.words?.en) need.push("wordsEn");
    if (!log.words?.fr) need.push("wordsFr");
    if (!log.grammar?.fr) need.push("grammarFr");
    if (!log.grammar?.en) need.push("grammarEn");
    if (!log.ex) need.push("ex");
    if (!log.st) need.push("st");
    for (const p of need) { const k = `${n}:${p}`; if (!asked.current.has(k)) { asked.current.add(k); void run(p); } }
  }, [open, url, log, n, run, cur, today]);

  const regen = useCallback((p: Part) => { asked.current.add(`${n}:${p}`); void run(p); }, [n, run]);
  const ctx = useMemo<Ctx | null>(() => (all && log ? { n, log, all, url, today, patch, patchDay, busy, failed, regen, go: setTab, startNext: () => { setNextReq(base + 1); setTab("lesson"); } } : null), [all, log, n, url, today, patch, patchDay, busy, failed, regen, base]);

  if (typeof document === "undefined") return null;
  const lessonsDone = allLessons(days).filter((x) => x.log.done).length;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="la" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }} transition={{ type: "spring", stiffness: 380, damping: 36 }}>
          <div className="la-top">
            <motion.button className="iconbtn" aria-label={tr("Close")} onClick={onClose} {...tap}>✕</motion.button>
            <div className="la-title"><b>{tr("Lesson {n}", { n })}</b><small className="num">{tr("{d} of 365 done", { d: lessonsDone })}</small></div>
            {isSun(today) && <span className="pill on">{tr("Sunday exam")}</span>}
          </div>
          <div className="la-tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.k} role="tab" aria-selected={tab === t.k} className={tab === t.k ? "on" : ""} onClick={() => { setTab(t.k); haptic(5); }}>
                <span aria-hidden="true">{t.icon}</span>{tr(t.label)}
              </button>
            ))}
          </div>
          <div className="la-body">
            {!url && <p className="la-warn">{tr("Lessons, exercises and grading are written by the AI key in your Google Sheet. Connect your sheet under Record, and set your key in the sheet (Muhasaba menu → Set AI key…).")}</p>}
            {!ctx ? <p className="note center">{tr("Loading…")}</p> : (
              <LangCtx.Provider value={ctx}>
                <AnimatePresence mode="wait">
                  <motion.div key={tab} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.15 }}>
                    {tab === "lesson" && <LessonTab />}
                    {tab === "practice" && <PracticeTab />}
                    {tab === "story" && <StoryTab />}
                    {tab === "speak" && <SpeakTab />}
                    {tab === "exam" && <ExamTab />}
                    {tab === "review" && <ReviewTab />}
                    {tab === "progress" && <ProgressTab />}
                  </motion.div>
                </AnimatePresence>
              </LangCtx.Provider>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** "Writing…" placeholder or retry for a part of the lesson. */
export function Pending({ part, label }: { part: Part; label: string }) {
  const { busy, failed, regen, url } = useLang();
  if (!url) return null;
  if (failed[part]) return <div className="la-pend bad"><span>{failed[part]}</span><button className="linkbtn" onClick={() => regen(part)}>{tr("Try again")}</button></div>;
  return <div className="la-pend"><i /><i /><i /> {busy[part] ? label : tr("Waiting…")}</div>;
}
