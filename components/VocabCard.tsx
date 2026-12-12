"use client";
import { tr } from "@/lib/i18n";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { todayKey } from "@/lib/dates";
import { haptic, toast } from "@/lib/fx";
import { useStore } from "@/lib/store";
import {
  cachedLesson, dictUrl, fetchLesson, gradeWriting, isSunday, loadVocab, markReview, reviewPick, speak, tenseFor,
  usesWord, vocabDayNum, weekWords, type VocabDay, type VocabGrade, type VocabLog, type WordInfo,
} from "@/lib/vocab";
import { CardShell, tap } from "./ui";

/** A word: how it's said, a button to hear it, a dictionary link, and the AI's explanation once asked for. */
function WordRow({ w, ipa, lang, info }: { w: string; ipa: string; lang: "en" | "fr"; info?: WordInfo }) {
  return (
    <div className="vw">
      <div className="vw-top">
        <b>{w}</b>
        <span className="ipa">/{ipa}/</span>
        <motion.button className="vw-say" aria-label={tr("Hear it")} onClick={() => { speak(w, lang); haptic(6); }} {...tap}>🔊</motion.button>
        <a className="vw-dict" href={dictUrl(w, lang)} target="_blank" rel="noreferrer" aria-label={tr("Dictionary")}>↗</a>
      </div>
      {info && (
        <motion.div className="vw-info" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}>
          <p><i>{info.pos}</i>{info.pos && " · "}{info.meaning}{info.translation && <span className="vw-tr"> ({info.translation})</span>}</p>
          {info.example && <p className="vw-ex">“{info.example}”</p>}
          {info.forms && <p className="vw-forms">{info.forms}</p>}
        </motion.div>
      )}
    </div>
  );
}

/** Which of these words a text uses, as ticked chips. */
function UsedChips({ text, words }: { text: string; words: { w: string; lang: string }[] }) {
  return (
    <div className="v-chips">
      {words.map((x) => <span key={x.lang + x.w} className={usesWord(text, x.w) ? "on" : ""}>{usesWord(text, x.w) ? "✓ " : ""}{x.w}</span>)}
    </div>
  );
}

function GradeView({ g }: { g: VocabGrade }) {
  const [better, setBetter] = useState(false);
  const pct = g.out ? g.score / g.out : 0;
  return (
    <motion.div className={`v-grade ${pct >= 0.8 ? "good" : pct >= 0.5 ? "mid" : "low"}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="vg-head"><b className="num">{g.score}<small>/{g.out}</small></b><span>{g.verdict}</span></div>
      {!!g.used?.length && (
        <div className="v-chips">{g.used.map((u) => <span key={u.w} className={u.ok ? "on" : "bad"} title={u.note}>{u.ok ? "✓" : "✗"} {u.w}</span>)}</div>
      )}
      {g.used?.some((u) => !u.ok && u.note) && <ul className="vg-notes">{g.used.filter((u) => !u.ok && u.note).map((u) => <li key={u.w}><b>{u.w}</b>: {u.note}</li>)}</ul>}
      {!!g.corrections?.length && (
        <div className="vg-sec"><div className="lab">{tr("Corrections")}</div>
          <ul className="vg-corr">{g.corrections.map((c, i) => <li key={i}><s>{c.wrong}</s> → <b>{c.right}</b>{c.why && <small>{c.why}</small>}</li>)}</ul>
        </div>
      )}
      {g.tenses && <div className="vg-sec"><div className="lab">{tr("French tenses")}</div><p>{g.tenses}</p></div>}
      {g.structure && <div className="vg-sec"><div className="lab">{tr("Structure")}</div><p>{g.structure}</p></div>}
      {g.tip && <p className="vg-tip">🎯 {g.tip}</p>}
      {g.better && <>
        <button className="linkbtn" onClick={() => setBetter((x) => !x)}>{better ? tr("Hide the better version") : tr("See how a great writer would put it")}</button>
        <AnimatePresence>{better && <motion.p className="vg-better" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>{g.better}</motion.p>}</AnimatePresence>
      </>}
    </motion.div>
  );
}

/**
 * Words of the day: 3 English and 3 French words from the year-long list, with pronunciation, explanations,
 * sentence building in the French tense of the day, a short story graded strictly, a big story on Sundays,
 * and earlier words coming back for review.
 */
export default function VocabCard() {
  const { day, cur, prefs, setPrefs, update, sheet } = useStore();
  const [all, setAll] = useState<VocabDay[] | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { loadVocab().then(setAll).catch(() => setErr(true)); }, []);
  // Day 1 is the first day the card is opened.
  useEffect(() => { if (!prefs.vocabStart) setPrefs({ vocabStart: todayKey() }); }, [prefs.vocabStart, setPrefs]);
  const start = prefs.vocabStart || todayKey();
  const n = day.vocab?.n ?? vocabDayNum(start, cur);
  const d = all?.[n - 1];
  const tense = tenseFor(n);
  const sunday = isSunday(cur);
  const log: VocabLog = day.vocab ?? { n };

  const [lesson, setLesson] = useState<WordInfo[] | null>(null);
  useEffect(() => setLesson(cachedLesson(n)), [n]);
  const [sent, setSent] = useState(log.sentences ?? "");
  const [story, setStory] = useState(log.story ?? "");
  const [big, setBig] = useState(log.big ?? "");
  useEffect(() => { setSent(day.vocab?.sentences ?? ""); setStory(day.vocab?.story ?? ""); setBig(day.vocab?.big ?? ""); }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState<"" | "lesson" | "daily" | "big">("");
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});

  const save = (patch: Partial<VocabLog>) => update((x) => { x.vocab = { ...(x.vocab ?? { n }), n: x.vocab?.n ?? n, ...patch }; }, null, false, { noConfirm: true });
  const words = useMemo(() => (d ? [...d.en.map((w) => ({ w: w[0], lang: "en" })), ...d.fr.map((w) => ({ w: w[0], lang: "fr" }))] : []), [d]);
  const week = useMemo(() => (all && sunday ? weekWords(all, n) : []), [all, sunday, n]);
  const review = useMemo(() => (all ? reviewPick(all, n, cur) : []), [all, n, cur]);
  const info = (w: string) => lesson?.find((x) => x.w.toLowerCase() === w.toLowerCase());
  const noSheet = !sheet.url;

  const explain = async () => {
    if (!d || !sheet.url) return;
    setBusy("lesson");
    const r = await fetchLesson(sheet.url, n, d);
    setBusy("");
    if (r.ok) { setLesson(r.data); haptic(10); } else toast(aiError(r.error));
  };
  const grade = async (mode: "daily" | "big") => {
    if (!sheet.url) return;
    const text = mode === "big" ? big : story;
    if (text.trim().split(/\s+/).length < (mode === "big" ? 60 : 15)) { toast(mode === "big" ? tr("Write a longer story first (at least 60 words).") : tr("Write your story first (at least a few sentences).")); return; }
    setBusy(mode);
    const r = await gradeWriting(sheet.url, mode, { words: mode === "big" ? week : words, tense: tense.fr, sentences: mode === "daily" ? sent : undefined, story: text });
    setBusy("");
    if (r.ok) {
      const g = { ...r.data, out: r.data.out || (mode === "big" ? 20 : 10) };
      void save(mode === "big" ? { big, bigGrade: g } : { sentences: sent, story, grade: g });
      haptic(20);
    } else toast(aiError(r.error));
  };

  const g = log.grade, bg = log.bigGrade;
  const done = !!g && (!sunday || !!bg);
  const badge = <span className="v-badge num">{tr("Day {n}", { n })}<small>/365</small></span>;

  return (
    <CardShell id="sec-v" title={tr("Words")} value={0} max={0} done={done} badge={badge}
      pending={sunday ? tr("Sunday: big story of the week") : tr("3 English + 3 French words")}
      summary={g ? tr("Day {n} · story {s}/{o}", { n, s: g.score, o: g.out }) : undefined}>
      {err && <p className="note">{tr("Couldn't load the word list. Check your connection.")}</p>}
      {d && <>
        <div className="v-meta"><span className="pill">{tr("French tense today: {t}", { t: tense.fr })}</span>{d.w && <span className="pill">{tr("Review day")}</span>}</div>

        <div className="v-cols">
          <div><div className="lab">English</div>{d.en.map(([w, ipa]) => <WordRow key={w} w={w} ipa={ipa} lang="en" info={info(w)} />)}</div>
          <div><div className="lab">Français</div>{d.fr.map(([w, ipa]) => <WordRow key={w} w={w} ipa={ipa} lang="fr" info={info(w)} />)}</div>
        </div>
        {!lesson && (
          <motion.button className="btn ghost wide" disabled={busy === "lesson" || noSheet} onClick={explain} {...tap}>
            {busy === "lesson" ? tr("Explaining…") : tr("✨ Explain them: meaning, example, tenses")}
          </motion.button>
        )}
        {noSheet && <p className="note">{tr("Explanations and grading use the AI key in your Google Sheet (Muhasaba menu → Set AI key…). Connect your sheet under Record.")}</p>}

        <div className="v-ex">
          <div className="lab">{tr("1 · One sentence per word")}</div>
          <p className="note">{tr("Six sentences, one for each word. Put the French verbs in the {t} ({e}).", { t: tense.fr, e: tense.en })}</p>
          <textarea className="v-text" rows={5} value={sent} placeholder={tr("1. …\n2. …")} onChange={(e) => setSent(e.target.value)} onBlur={() => { if (sent !== (log.sentences ?? "")) void save({ sentences: sent }); }} />
          <UsedChips text={sent} words={words} />
        </div>

        <div className="v-ex">
          <div className="lab">{tr("2 · Short story")}</div>
          <p className="note">{tr("Tell a short story (5–8 sentences) that uses all six words. English, French, or one paragraph of each.")}</p>
          <textarea className="v-text" rows={7} value={story} onChange={(e) => setStory(e.target.value)} onBlur={() => { if (story !== (log.story ?? "")) void save({ story }); }} />
          <UsedChips text={story} words={words} />
          <motion.button className="btn wide" disabled={!!busy || noSheet} onClick={() => grade("daily")} {...tap}>{busy === "daily" ? tr("Grading…") : g ? tr("Grade again") : tr("Grade my writing")}</motion.button>
          {g && <GradeView g={g} />}
        </div>

        {sunday && (
          <div className="v-ex v-sunday">
            <div className="lab">{tr("Sunday · Big story of the week")}</div>
            <p className="note">{tr("A real story (setting, tension, turning point, ending) using as many of this week's {k} words as you can. Graded strictly out of 20.", { k: week.length })}</p>
            <textarea className="v-text" rows={12} value={big} onChange={(e) => setBig(e.target.value)} onBlur={() => { if (big !== (log.big ?? "")) void save({ big }); }} />
            <p className="note num">{tr("{a} of {b} words used · {w} words written", { a: week.filter((x) => usesWord(big, x.w)).length, b: week.length, w: big.trim() ? big.trim().split(/\s+/).length : 0 })}</p>
            <UsedChips text={big} words={week} />
            <motion.button className="btn wide" disabled={!!busy || noSheet} onClick={() => grade("big")} {...tap}>{busy === "big" ? tr("Grading…") : bg ? tr("Grade again") : tr("Grade it strictly")}</motion.button>
            {bg && <GradeView g={bg} />}
          </div>
        )}

        {review.length > 0 && (
          <div className="v-ex">
            <div className="lab">{tr("3 · Earlier words")}</div>
            <p className="note">{tr("Say what each one means, out loud, then be honest. The ones you miss come back more often.")}</p>
            <div className="v-review">
              {review.map((x) => {
                const k = x.w[0], st = reviewed[k];
                return (
                  <motion.div key={k} className={`v-rv ${st === undefined ? "" : st ? "ok" : "miss"}`} layout>
                    <div><b>{k}</b> <span className="ipa">/{x.w[1]}/</span><small> · {tr("day {n}", { n: x.day })}</small></div>
                    <div className="v-rv-btns">
                      <motion.button className="vw-say" onClick={() => speak(k, x.lang)} {...tap}>🔊</motion.button>
                      {st === undefined ? <>
                        <motion.button className="pill" onClick={() => { markReview(k, false, cur); setReviewed((r) => ({ ...r, [k]: false })); haptic(6); }} {...tap}>{tr("Again")}</motion.button>
                        <motion.button className="pill on" onClick={() => { markReview(k, true, cur); setReviewed((r) => ({ ...r, [k]: true })); haptic(10); }} {...tap}>{tr("I know it")}</motion.button>
                      </> : <span className="v-rv-st">{st ? "✓" : "↺"}</span>}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        )}
      </>}
    </CardShell>
  );
}

function aiError(e: string) {
  if (e === "unreachable") return tr("Paste the new Code.gs in your sheet first, then try again.");
  if (e === "offline") return tr("You're offline.");
  return tr("The AI couldn't answer: {e}", { e });
}
