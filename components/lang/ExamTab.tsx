"use client";
import { tr } from "@/lib/i18n";
import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { addDays, shortDate } from "@/lib/dates";
import { haptic, toast } from "@/lib/fx";
import { useStore } from "@/lib/store";
import {
  ai, aiErrorText, checkAnswer, enPoint, examLen, frPoint, isSun, techniqueOf, weaknesses, weekLessons, weekNo,
  type Check, type Exam, type ExamLog, type Grade100, type L, type SpeechFeedback,
} from "@/lib/lang";
import { usesWord } from "@/lib/vocab";
import { tap } from "../ui";
import { useLang } from "./Academy";
import { CheckCard, flag, GradeCard, Recorder, SpeechCard, TypedItem, WriteBox } from "./bits";
import { copyText } from "./StoryTab";

const daysToSunday = (date: string) => { const d = new Date(date + "T12:00:00").getDay(); return d === 0 ? 0 : 7 - d; };

export default function ExamTab() {
  const { days, prefs } = useStore();
  const { today, url, patchDay, n, all } = useLang();
  const sunday = isSun(today);
  const exam: ExamLog | undefined = days[today]?.vocab?.exam;
  const start = prefs.vocabStart || today;
  const [busy, setBusy] = useState("");
  const asked = useRef(false);

  // The week's material: lessons finished in the last 7 days (or the last 7 lessons if none were).
  const wk = weekLessons(days, today);
  const nums = wk.length ? wk.map((x) => x.n) : Array.from({ length: Math.min(7, n) }, (_, i) => n - i).filter((x) => x > 0);
  const words = (lang: L) => nums.flatMap((k) => (wk.find((x) => x.n === k)?.log.ws ?? (all[k - 1] ? (lang === "en" ? all[k - 1].en : all[k - 1].fr).map((w) => [w[0], lang] as [string, L]) : [])).filter((w) => w[1] === lang).map((w) => w[0]));
  const save = (fn: (e: ExamLog) => void) => patchDay((d) => { const e = (d.vocab!.exam = d.vocab!.exam ?? { week: weekNo(start, today) }); fn(e); });

  useEffect(() => {
    if (!sunday || !url || exam?.content || asked.current) return;
    asked.current = true;
    setBusy("make");
    void ai<Exam>(url, "exam", {
      week: weekNo(start, today), en: words("en"), fr: words("fr"),
      frPoints: [...new Set(nums.map((k) => frPoint(k).point))], enPoints: [...new Set(nums.map((k) => enPoint(k)))],
      techniques: [...new Set(nums.map((k) => techniqueOf(k)))], len: examLen(n), weak: weaknesses(days).slice(0, 6).map((w) => w.right),
    }).then((r) => { setBusy(""); if (r.ok) void save((e) => { e.content = r.data; }); else toast(aiErrorText(r.error, tr)); });
  }, [sunday, url, exam?.content]); // eslint-disable-line react-hooks/exhaustive-deps

  const past = Object.entries(days).filter(([k, d]) => k < today && d.vocab?.exam?.content).sort((a, b) => (a[0] < b[0] ? 1 : -1));

  if (!sunday) {
    const next = addDays(today, daysToSunday(today));
    return (
      <div className="la-col">
        <div className="la-finish"><b>🏛 {tr("The Sunday exam unlocks on {d}", { d: shortDate(next) })}</b>
          <p className="note">{tr("Vocabulary recall, conjugation, sentence building, grammar correction, a long story in each language ({a}–{b} words) and an oral storytelling challenge, all on this week's lessons.", { a: examLen(n)[0], b: examLen(n)[1] })}</p></div>
        {past.length > 0 && <section><h2 className="la-h">{tr("Past exams")}</h2>
          {past.map(([k, d]) => {
            const e = d.vocab!.exam!;
            const s = (["en", "fr"] as L[]).map((l) => e.grades?.[l]?.[0]?.total).filter((x) => x != null);
            return <div key={k} className="la-pastx"><b>{tr("Week {w}", { w: e.week })}</b> · {shortDate(k)} {s.length > 0 && <span className="num">· {s.join(" / ")} /100</span>}</div>;
          })}
        </section>}
      </div>
    );
  }
  const c = exam?.content;
  if (!c) return <div className="la-pend"><i /><i /><i /> {busy ? tr("Writing this week's exam…") : tr("Waiting…")}</div>;

  const answer = (id: string, given: string, right: string, alts?: string[]) => {
    const r = checkAnswer(given, right, alts);
    haptic(r.ok ? 12 : [10, 40, 10]);
    void save((e) => { e.ans = { ...(e.ans ?? {}), [id]: given }; e.res = { ...(e.res ?? {}), [id]: r }; });
  };
  const checkOpen = async (id: string, lang: L, prompt: string) => {
    const a = exam?.ans?.[id] ?? "";
    if (!a.trim()) return;
    setBusy(id);
    const r = await ai<Check>(url, "check", { lang, type: "sentence building (exam)", instruction: prompt, prompt, answer: a });
    setBusy("");
    if (r.ok) void save((e) => { e.res = { ...(e.res ?? {}), [id]: { check: r.data } }; }); else toast(aiErrorText(r.error, tr));
  };
  const grade = async (lang: L) => {
    const s = c.story[lang], text = exam?.story?.[lang] ?? "";
    if (text.trim().split(/\s+/).length < 80) { toast(tr("Write your story first (at least 80 words).")); return; }
    setBusy(`g${lang}`);
    const prev = exam?.grades?.[lang]?.[0]?.total;
    const r = await ai<Grade100>(url, "grade", { lang, task: s.prompt, words: s.words, grammar: s.grammar.join(", "), text, previous: prev });
    setBusy("");
    if (r.ok) { void save((e) => { e.grades = { ...(e.grades ?? {}), [lang]: [...(e.grades?.[lang] ?? []), r.data] }; }); haptic(20); } else toast(aiErrorText(r.error, tr));
  };
  const oral = async (lang: L, transcript: string, secs: number) => {
    void patchDay((d) => { d.vocab!.speakMin = Math.round(((d.vocab!.speakMin ?? 0) + secs / 60) * 10) / 10; });
    setBusy(`o${lang}`);
    const r = await ai<Omit<SpeechFeedback, "transcript">>(url, "speech", { lang, task: c.oral[lang], transcript, secs });
    setBusy("");
    void save((e) => { e.oral = { ...(e.oral ?? {}), [lang]: { transcript, ...(r.ok ? r.data : {}) } }; });
  };
  const exportAll = () => {
    const L = (l: L) => (l === "fr" ? "French" : "English");
    const lines = [`Muhasaba · Week ${exam?.week} Sunday exam`, "",
      ...(["en", "fr"] as L[]).flatMap((l) => [`## ${L(l)} story`, `Prompt: ${c.story[l].prompt}`, `Required words: ${c.story[l].words.join(", ")}`, `Grammar: ${c.story[l].grammar.join(", ")}`, `Length: ${c.story[l].min}–${c.story[l].max} words`, "", "My story:", exam?.story?.[l] ?? "", ""]),
      "## Grading rubric (out of 100)", "Grammar and conjugation 25, vocabulary 20, sentence construction 20, narrative structure and buildup 15, coherence and transitions 10, style and originality 5, spelling and punctuation 5. Grade strictly; do not inflate."];
    void copyText(lines.join("\n"));
  };
  const sc = (ids: string[]) => `${ids.filter((id) => exam?.res?.[id]?.ok).length}/${ids.length}`;

  return (
    <div className="la-col">
      <div className="la-finish"><b>🏛 {tr("Week {w} exam", { w: exam?.week ?? 1 })}</b><p className="note">{tr("Take your time. Everything is saved as you go.")}</p></div>
      <section><h2 className="la-h">1 · {tr("Vocabulary recall")} <small className="num">{sc(c.recall.map((x) => x.id))}</small></h2>
        {c.recall.map((x) => <TypedItem key={x.id} q={<>{flag(x.lang)} {x.def}</>} value={exam?.ans?.[x.id] ?? ""} result={exam?.res?.[x.id]} answer={x.answer} lang={x.lang} onAnswer={(v) => answer(x.id, v, x.answer, x.alts)} />)}
      </section>
      <section><h2 className="la-h">2 · {tr("Conjugation")} <small className="num">{sc(c.conj.map((x) => x.id))}</small></h2>
        {c.conj.map((x) => <TypedItem key={x.id} q={<>🇫🇷 <b>{x.verb}</b> · {x.person} · <i>{x.tense}</i></>} sub={x.context} value={exam?.ans?.[x.id] ?? ""} result={exam?.res?.[x.id]} answer={x.answer} lang="fr" onAnswer={(v) => answer(x.id, v, x.answer, x.alts)} />)}
      </section>
      <section><h2 className="la-h">3 · {tr("Grammar correction")} <small className="num">{sc(c.correction.map((x) => x.id))}</small></h2>
        <p className="note">{tr("Type the whole sentence, corrected.")}</p>
        {c.correction.map((x) => <TypedItem key={x.id} q={<>{flag(x.lang)} <s className="la-wrong">{x.wrong}</s></>} value={exam?.ans?.[x.id] ?? ""} result={exam?.res?.[x.id]} answer={x.answer} lang={x.lang} onAnswer={(v) => answer(x.id, v, x.answer)} />)}
      </section>
      <section><h2 className="la-h">4 · {tr("Sentence building")}</h2>
        {c.building.map((x) => (
          <div key={x.id} className="la-open">
            <p className="la-instr">{flag(x.lang)} {x.prompt}</p>
            <WriteBox value={exam?.ans?.[x.id] ?? ""} rows={3} lang={x.lang} onSave={(v) => void save((e) => { e.ans = { ...(e.ans ?? {}), [x.id]: v }; })} />
            <motion.button className="btn ghost wide" disabled={busy === x.id} onClick={() => checkOpen(x.id, x.lang, x.prompt)} {...tap}>{busy === x.id ? tr("Checking…") : tr("Check my answer")}</motion.button>
            {exam?.res?.[x.id]?.check && <CheckCard c={exam.res[x.id].check!} />}
          </div>
        ))}
      </section>
      {(["en", "fr"] as L[]).map((lang) => {
        const s = c.story[lang], text = exam?.story?.[lang] ?? "";
        return (
          <section key={lang}><h2 className="la-h">5 · {flag(lang)} {tr("The story")}</h2>
            <p className="la-instr">{s.prompt}</p>
            {s.grammar.length > 0 && <p className="note">{tr("Show: {g}", { g: s.grammar.join(" · ") })}</p>}
            <div className="v-chips">{s.words.map((w) => <span key={w} className={usesWord(text, w) ? "on" : ""}>{usesWord(text, w) ? "✓ " : ""}{w}</span>)}</div>
            <WriteBox value={text} rows={14} lang={lang} min={s.min} max={s.max} onSave={(v) => void save((e) => { e.story = { ...(e.story ?? {}), [lang]: v }; })} />
            <motion.button className="btn wide" disabled={busy === `g${lang}`} onClick={() => grade(lang)} {...tap}>{busy === `g${lang}` ? tr("Grading…") : exam?.grades?.[lang]?.length ? tr("Grade my revision") : tr("Grade strictly /100")}</motion.button>
            {!!exam?.grades?.[lang]?.length && <GradeCard list={exam.grades[lang]!} />}
          </section>
        );
      })}
      <section><h2 className="la-h">6 · {tr("Oral storytelling")}</h2>
        {(["en", "fr"] as L[]).map((lang) => c.oral?.[lang] && (
          <div key={lang} className="la-speak">
            <p className="la-instr">{flag(lang)} {c.oral[lang]}</p>
            {url && <Recorder url={url} target={Math.max(2, Math.round(examLen(n)[0] / 100))} onText={(t, s) => oral(lang, t, s)} />}
            {busy === `o${lang}` && <p className="note">{tr("Reading your transcript…")}</p>}
            {exam?.oral?.[lang] && <SpeechCard f={exam.oral[lang]!} />}
          </div>
        ))}
      </section>
      <div className="la-row">
        <motion.button className="btn ghost" onClick={exportAll} {...tap}>{tr("Copy the exam + my stories (for ChatGPT)")}</motion.button>
        {!exam?.done && <motion.button className="btn" onClick={() => { void save((e) => { e.done = true; }); toast(tr("Exam finished. Bārak Allāhu fīk.")); }} {...tap}>{tr("Finish the exam")}</motion.button>}
      </div>
    </div>
  );
}
