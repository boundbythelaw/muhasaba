"use client";
import { tr } from "@/lib/i18n";
import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { todayKey } from "@/lib/dates";
import { useStore } from "@/lib/store";
import { allLessons, behind, currentLesson, findLesson, isSun, lessonWords, srs, type L } from "@/lib/lang";
import { loadVocab, speak, type VocabDay } from "@/lib/vocab";
import Academy, { type Tab } from "./lang/Academy";
import { CardShell, tap } from "./ui";

/**
 * Words of the day on the Today page: the lesson's six words, where you are, and the way into the academy
 * (lesson, practice, story, speaking, Sunday exam, review, progress).
 */
export default function VocabCard() {
  const { days, prefs, setPrefs } = useStore();
  const today = todayKey();
  const [all, setAll] = useState<VocabDay[] | null>(null);
  const [open, setOpen] = useState<Tab | null>(null);
  useEffect(() => { loadVocab().then(setAll).catch(() => {}); }, []);
  useEffect(() => { if (!prefs.vocabStart) setPrefs({ vocabStart: today }); }, [prefs.vocabStart, setPrefs, today]);

  const n = currentLesson(days, today);
  const log = findLesson(days, n)?.log;
  const ws: [string, L][] = log?.ws?.length ? log.ws : all ? lessonWords(all, n, prefs) : [];
  const due = useMemo(() => srs(days).filter((s) => s.due <= today).length, [days, today]);
  const done = allLessons(days).filter((x) => x.log.done).length;
  const late = behind(days, prefs.vocabStart || today, today);
  const sunday = isSun(today);
  const examDone = !!days[today]?.vocab?.exam?.done;
  const finished = !!log?.done && (!sunday || examDone);
  const graded = (["en", "fr"] as L[]).filter((l) => log?.grades?.[l]?.length).length;

  const badge = <span className="v-badge num">{tr("Lesson {n}", { n })}<small>/365</small></span>;
  return (
    <>
      <CardShell id="sec-v" title={tr("Words")} value={0} max={0} done={finished} badge={badge}
        pending={sunday && !examDone ? tr("Sunday exam today") : log?.done ? tr("Lesson done") : tr("3 English + 3 French words")}
        summary={tr("Lesson {n} done", { n })}>
        <div className="v-today">
          {(["en", "fr"] as L[]).map((lang) => (
            <div key={lang} className="v-wl">
              <span className="lab">{lang === "en" ? "English" : "Français"}</span>
              {ws.filter((w) => w[1] === lang).map(([w]) => (
                <motion.button key={w} className="v-w" onClick={() => speak(w, lang)} {...tap}>{w} <small>🔊</small></motion.button>
              ))}
            </div>
          ))}
        </div>
        <div className="v-status">
          <span>{log?.done ? `✓ ${tr("Lesson done")}` : log?.ex ? tr("In progress · {g}/2 stories graded", { g: graded }) : tr("Not started")}</span>
          <span className="num">{tr("{d} of 365 done", { d: done })}</span>
          {late > 1 && <span>{tr("{n} behind: catch up anytime", { n: late })}</span>}
        </div>
        <motion.button className="btn wide" onClick={() => setOpen("lesson")} {...tap}>{log?.done ? tr("Open the academy") : log?.ex ? tr("Continue today's lesson") : tr("Start today's lesson")}</motion.button>
        <div className="v-quick">
          {sunday && <motion.button className={`btn ${examDone ? "ghost" : ""}`} onClick={() => setOpen("exam")} {...tap}>🏛 {examDone ? tr("Exam done") : tr("Sunday exam")}</motion.button>}
          <motion.button className="btn ghost" onClick={() => setOpen("review")} {...tap}>🔁 {tr("Review")}{due ? ` · ${due}` : ""}</motion.button>
          <motion.button className="btn ghost" onClick={() => setOpen("speak")} {...tap}>🎙 {tr("Speak")}</motion.button>
          <motion.button className="btn ghost" onClick={() => setOpen("progress")} {...tap}>📈 {tr("Progress")}</motion.button>
        </div>
      </CardShell>
      <Academy open={!!open} start={open ?? "lesson"} onClose={() => setOpen(null)} />
    </>
  );
}
