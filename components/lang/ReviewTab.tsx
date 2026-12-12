"use client";
import { tr } from "@/lib/i18n";
import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import { haptic, toast } from "@/lib/fx";
import { useStore } from "@/lib/store";
import { ai, aiErrorText, checkAnswer, mastered, skillFor, srs, type Check, type ExResult, type Skill, type WordState } from "@/lib/lang";
import { speak } from "@/lib/vocab";
import { tap } from "../ui";
import { useLang } from "./Academy";
import { CheckCard, flag, Say } from "./bits";

const SKILL: Record<Skill, string> = { rec: "Do you know it?", recall: "Find the word from its meaning", spell: "Spell what you hear", use: "Use it in a sentence" };
const defOf = (s: WordState) => (s.lang === "fr" ? s.entry?.defFr || s.entry?.defEn : s.entry?.defEn || s.entry?.defFr) ?? "";

function Card({ s, onDone }: { s: WordState; onDone: (ok: boolean) => void }) {
  const { url } = useLang();
  const k = skillFor(s);
  const [shown, setShown] = useState(false);
  const [v, setV] = useState("");
  const [res, setRes] = useState<ExResult | null>(null);
  const [chk, setChk] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const typed = () => { const r = checkAnswer(v, s.w); setRes(r); haptic(r.ok ? 12 : [10, 40, 10]); };
  const use = async () => {
    if (!v.trim()) return;
    setBusy(true);
    const r = await ai<Check>(url, "check", { lang: s.lang, type: "use a word in context", instruction: `Write one sentence using « ${s.w} » correctly and naturally.`, prompt: s.w, answer: v });
    setBusy(false);
    if (r.ok) setChk(r.data); else toast(aiErrorText(r.error, tr));
  };
  return (
    <motion.div className="la-rv-card" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
      <div className="lab">{flag(s.lang)} {tr(SKILL[k])}</div>
      {k === "rec" && <>
        <div className="la-rv-w"><b>{s.w}</b><Say text={s.w} lang={s.lang} /></div>
        {shown ? <>
          <p>{defOf(s) || s.entry?.translation || tr("Look it up in your lesson of day {n}.", { n: s.n })}</p>
          <div className="la-row"><motion.button className="btn ghost" onClick={() => onDone(false)} {...tap}>{tr("I didn't know")}</motion.button><motion.button className="btn" onClick={() => onDone(true)} {...tap}>{tr("I knew it")}</motion.button></div>
        </> : <motion.button className="btn wide" onClick={() => setShown(true)} {...tap}>{tr("Say the meaning, then show it")}</motion.button>}
      </>}
      {(k === "recall" || k === "spell") && <>
        {k === "recall" ? <p className="la-rv-def">{defOf(s)}</p> : <div className="la-rv-w"><motion.button className="btn ghost" onClick={() => speak(s.w, s.lang)} {...tap}>🔊 {tr("Play")}</motion.button></div>}
        <form className="la-in" onSubmit={(e) => { e.preventDefault(); if (!res) typed(); }}>
          <input value={v} onChange={(e) => setV(e.target.value)} disabled={!!res} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={tr("Type the word")} onFocus={() => k === "spell" && !v && speak(s.w, s.lang)} />
          {!res && <motion.button className="btn" type="submit" disabled={!v.trim()} {...tap}>{tr("Check")}</motion.button>}
        </form>
        {res && <>
          <p className={res.ok ? "la-ok" : "la-bad"}>{res.ok ? `✓ ${tr("Correct")}` : <>✗ {res.almost ? tr("Almost: check the accents.") : tr("Answer:")} <b>{s.w}</b></>}</p>
          <motion.button className="btn wide" onClick={() => onDone(!!res.ok)} {...tap}>{tr("Next")}</motion.button>
        </>}
      </>}
      {k === "use" && <>
        <div className="la-rv-w"><b>{s.w}</b><Say text={s.w} lang={s.lang} /></div>
        <textarea className="v-text" rows={3} value={v} onChange={(e) => setV(e.target.value)} disabled={!!chk} lang={s.lang} />
        {!chk ? <motion.button className="btn wide" disabled={busy || !v.trim() || !url} onClick={use} {...tap}>{busy ? tr("Checking…") : tr("Check my sentence")}</motion.button> : <>
          <CheckCard c={chk} />
          <motion.button className="btn wide" onClick={() => onDone(chk.score >= 7)} {...tap}>{tr("Next")}</motion.button>
        </>}
      </>}
    </motion.div>
  );
}

export default function ReviewTab() {
  const { days } = useStore();
  const { today, patchDay } = useLang();
  const states = useMemo(() => srs(days), [days]);
  const due = useMemo(() => states.filter((s) => s.due <= today).sort((a, b) => (a.due < b.due ? -1 : 1) || b.misses - a.misses), [states, today]);
  const [queue, setQueue] = useState<WordState[] | null>(null);
  const [done, setDone] = useState(0);
  const start = () => { setQueue(due.slice(0, 20)); setDone(0); };
  const answer = (s: WordState, ok: boolean) => {
    void patchDay((d) => { d.vocab!.rev = [...(d.vocab!.rev ?? []), { w: s.w, lang: s.lang, k: skillFor(s), ok }]; });
    setQueue((q) => (q ? q.slice(1) : q)); setDone((x) => x + 1);
  };
  const m = states.filter(mastered).length;
  return (
    <div className="la-col">
      <div className="la-stats">
        <div><b className="num">{due.length}</b><small>{tr("due today")}</small></div>
        <div><b className="num">{states.length}</b><small>{tr("studied")}</small></div>
        <div><b className="num">{m}</b><small>{tr("mastered")}</small></div>
      </div>
      <p className="note">{tr("Words come back after 1, 3, 7, 14, 30, 60 and 90 days, sooner if you miss them. A word is only mastered when you can recall it, spell it and use it, and it has lasted 60 days.")}</p>
      {!queue ? (
        due.length ? <motion.button className="btn wide" onClick={start} {...tap}>{tr("Review {n} words", { n: Math.min(20, due.length) })}</motion.button>
          : <p className="la-finish">{states.length ? tr("Nothing due. Come back tomorrow.") : tr("Finish your first lesson and its words start coming back here.")}</p>
      ) : queue.length ? (
        <>
          <p className="note num">{tr("{a} done · {b} to go", { a: done, b: queue.length })}</p>
          <AnimatePresence mode="wait"><Card key={queue[0].lang + queue[0].w + done} s={queue[0]} onDone={(ok) => answer(queue[0], ok)} /></AnimatePresence>
        </>
      ) : (
        <div className="la-finish done"><b>✓ {tr("Review done: {n} words", { n: done })}</b>{due.length > 0 && <motion.button className="btn ghost wide" onClick={start} {...tap}>{tr("Review {n} more", { n: Math.min(20, due.length) })}</motion.button>}</div>
      )}
    </div>
  );
}
