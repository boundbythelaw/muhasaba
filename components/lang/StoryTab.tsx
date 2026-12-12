"use client";
import { tr } from "@/lib/i18n";
import { motion } from "framer-motion";
import { useState } from "react";
import { haptic, toast } from "@/lib/fx";
import { ai, aiErrorText, enPoint, frPoint, storyLen, type Check, type Grade100, type L } from "@/lib/lang";
import { usesWord } from "@/lib/vocab";
import { tap } from "../ui";
import { Pending, useLang } from "./Academy";
import { CheckCard, flag, Fold, GradeCard, Marked, plain, Say, WriteBox } from "./bits";
import { FinishPanel } from "./LessonTab";

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); toast(tr("Copied. You can paste it anywhere, e.g. ChatGPT.")); } catch { toast(tr("Couldn't copy on this device.")); }
}

/** Your own story in one language: the scenario, the words to use, strict grading out of 100, revisions. */
function MyStory({ lang }: { lang: L }) {
  const { log, patch, url, n } = useLang();
  const [busy, setBusy] = useState(false);
  const task = log.st?.task?.[lang] ?? "";
  const words = log.ws.filter((w) => w[1] === lang).map((w) => w[0]);
  const text = log.story?.[lang] ?? "";
  const grades = log.grades?.[lang] ?? [];
  const grammar = lang === "fr" ? frPoint(n).point : enPoint(n);
  const grade = async () => {
    if (text.trim().split(/\s+/).length < 30) { toast(tr("Write your story first (at least 30 words).")); return; }
    setBusy(true);
    const r = await ai<Grade100>(url, "grade", { lang, task, words, grammar, text, previous: grades[0]?.total });
    setBusy(false);
    if (r.ok) { void patch((l) => { l.grades = { ...(l.grades ?? {}), [lang]: [...(l.grades?.[lang] ?? []), r.data] }; }); haptic(20); } else toast(aiErrorText(r.error, tr));
  };
  return (
    <div className="la-open">
      <h3>{flag(lang)} {tr("Your turn")}</h3>
      <p className="la-instr">{task || tr("Write a story using these words.")}</p>
      <div className="v-chips">{words.map((w) => <span key={w} className={usesWord(text, w) ? "on" : ""}>{usesWord(text, w) ? "✓ " : ""}{w}</span>)}</div>
      <WriteBox value={text} rows={9} lang={lang} min={storyLen(n)[0]} max={storyLen(n)[1]} onSave={(v) => void patch((l) => { l.story = { ...(l.story ?? {}), [lang]: v }; })} />
      <div className="la-row">
        <motion.button className="btn" disabled={busy || !url} onClick={grade} {...tap}>{busy ? tr("Grading…") : grades.length ? tr("Grade my revision") : tr("Grade strictly /100")}</motion.button>
        <button className="linkbtn" onClick={() => copyText(`${tr("Task")}: ${task}\n${tr("Words to use")}: ${words.join(", ")}\n${tr("Grammar")}: ${grammar}\n\n${text}`)}>{tr("Copy task + my story")}</button>
      </div>
      {grades.length > 0 && <GradeCard list={grades} />}
      {grades.length > 0 && <p className="note">{tr("Revise your story above and grade it again: your original score is kept.")}</p>}
    </div>
  );
}

function TechniqueExercise() {
  const { log, patch, url } = useLang();
  const t = log.st?.technique;
  const [busy, setBusy] = useState(false);
  if (!t?.exercise) return null;
  const id = "tech";
  const res = log.res?.[id]?.check;
  const check = async () => {
    const answer = log.ans?.[id] ?? "";
    if (!answer.trim()) return;
    setBusy(true);
    const r = await ai<Check>(url, "check", { lang: "en", type: `storytelling technique: ${t.name}`, instruction: t.exercise, prompt: t.example ?? "", answer });
    setBusy(false);
    if (r.ok) void patch((l) => { l.res = { ...(l.res ?? {}), [id]: { check: r.data } }; }); else toast(aiErrorText(r.error, tr));
  };
  return <>
    <p className="la-instr">{t.exercise}</p>
    <WriteBox value={log.ans?.[id] ?? ""} rows={5} onSave={(v) => void patch((l) => { l.ans = { ...(l.ans ?? {}), [id]: v }; })} />
    <motion.button className="btn ghost wide" disabled={busy || !url} onClick={check} {...tap}>{busy ? tr("Checking…") : tr("Check my answer")}</motion.button>
    {res && <CheckCard c={res} />}
  </>;
}

export default function StoryTab() {
  const { log } = useLang();
  const st = log.st;
  if (!st) return <Pending part="st" label={tr("Writing today's stories…")} />;
  return (
    <div className="la-col">
      <section>
        <h2 className="la-h">📚 {tr("Model stories")}</h2>
        <p className="note">{tr("Read them (aloud if you can). The day's words are highlighted.")}</p>
        {(["en", "fr"] as L[]).map((lang) => st.model?.[lang] && (
          <div key={lang} className="la-story">
            <div className="la-sh"><b>{flag(lang)} {st.model[lang].title}</b><span className="pill">{st.model[lang].genre}</span><Say text={plain(st.model[lang].text)} lang={lang} /></div>
            <p className="la-txt">{st.model[lang].text.split(/\n+/).map((para, i) => <span key={i} className="la-para"><Marked text={para} /></span>)}</p>
          </div>
        ))}
      </section>
      {st.technique && (
        <section>
          <h2 className="la-h">🎭 {tr("Storytelling: {t}", { t: st.technique.name })}</h2>
          {st.technique.explain && <p>{st.technique.explain}</p>}
          {st.technique.example && <Fold title={tr("Example")} open><p className="la-txt">{st.technique.example}</p></Fold>}
          <TechniqueExercise />
        </section>
      )}
      <section>
        <h2 className="la-h">🪶 {tr("Your stories")}</h2>
        <p className="note">{tr("A different scenario from the model: no model answer until you've written yours.")}</p>
        <MyStory lang="en" />
        <MyStory lang="fr" />
      </section>
      <FinishPanel />
    </div>
  );
}
