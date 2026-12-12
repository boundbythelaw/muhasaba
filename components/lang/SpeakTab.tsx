"use client";
import { tr } from "@/lib/i18n";
import { motion } from "framer-motion";
import { useState } from "react";
import { haptic, toast } from "@/lib/fx";
import { ai, aiErrorText, speakMins, type L, type SpeechFeedback } from "@/lib/lang";
import { tap } from "../ui";
import { Pending, useLang } from "./Academy";
import { flag, Fold, Recorder, Say, SpeechCard } from "./bits";

/** Speak on a task, get the transcript back with fillers, repetitions, errors and unnatural phrasing. */
export function SpeakTask({ k, lang, task, target, hideText }: { k: string; lang: L; task: string; target?: number; hideText?: boolean }) {
  const { log, patch, patchDay, url } = useLang();
  const [busy, setBusy] = useState(false);
  const fb = log.speech?.[k];
  const onText = async (transcript: string, secs: number) => {
    void patchDay((d) => { d.vocab!.speakMin = Math.round(((d.vocab!.speakMin ?? 0) + secs / 60) * 10) / 10; });
    setBusy(true);
    const r = await ai<Omit<SpeechFeedback, "transcript">>(url, "speech", { lang, task, transcript, secs });
    setBusy(false);
    if (r.ok) { void patch((l) => { l.speech = { ...(l.speech ?? {}), [k]: { transcript, ...r.data } }; }); haptic(12); }
    else { void patch((l) => { l.speech = { ...(l.speech ?? {}), [k]: { transcript } }; }); toast(aiErrorText(r.error, tr)); }
  };
  return (
    <div className="la-speak">
      {!hideText && <p className="la-instr">{task}</p>}
      {url ? <Recorder url={url} target={target} onText={onText} /> : null}
      {busy && <p className="note">{tr("Reading your transcript…")}</p>}
      {fb && <SpeechCard f={fb} />}
    </div>
  );
}

export default function SpeakTab() {
  const { log, n } = useLang();
  const [mins] = useState(speakMins(n));
  const [shadowed, setShadowed] = useState<Record<string, boolean>>({});
  const sp = log.st?.speak;
  return (
    <div className="la-col">
      <p className="note">{tr("Recording needs the voice key in your sheet (an OpenAI key, Muhasaba menu → Set AI key…). The feedback comes from the transcript: it can spot fillers, repetitions, grammar and hesitations, not your accent.")}</p>
      {(["en", "fr"] as L[]).map((lang) => (
        <section key={lang}>
          <h2 className="la-h">{flag(lang)} {lang === "en" ? "English" : "Français"}</h2>
          <div className="lab">{tr("1 · Say the words")}</div>
          <div className="la-words">{log.ws.filter((w) => w[1] === lang).map(([w]) => <Say key={w} text={w} lang={lang} label={w} />)}</div>
          {!sp ? <Pending part="st" label={tr("Writing today's speaking practice…")} /> : <>
            {!!sp.shadow?.[lang]?.length && <>
              <div className="lab">{tr("2 · Shadowing: listen, then repeat straight away, matching the rhythm")}</div>
              {sp.shadow[lang]!.map((s, i) => {
                const key = `${lang}${i}`;
                return (
                  <div key={key} className={`la-shadow ${shadowed[key] ? "ok" : ""}`}>
                    <Say text={s} lang={lang} />
                    <span>{s}</span>
                    <motion.button className="pill" onClick={() => { setShadowed((x) => ({ ...x, [key]: true })); haptic(6); }} {...tap}>{shadowed[key] ? "✓" : tr("Done")}</motion.button>
                  </div>
                );
              })}
            </>}
            {sp.readAloud?.[lang] && <>
              <div className="lab">{tr("3 · Read aloud")}</div>
              <div className="la-story"><div className="la-sh"><Say text={sp.readAloud[lang]!} lang={lang} label={tr("Hear it first")} /></div><p className="la-txt">{sp.readAloud[lang]}</p></div>
              <SpeakTask k={`${lang}-read`} lang={lang} task={sp.readAloud[lang]!} hideText />
            </>}
            {sp.topic?.[lang] && <>
              <div className="lab">{tr("4 · Speak spontaneously ({a}–{b} min)", { a: mins[0], b: mins[1] })}</div>
              <SpeakTask k={`${lang}-topic`} lang={lang} task={sp.topic[lang]!} target={mins[0]} />
            </>}
            {sp.challenge?.[lang] && <>
              <div className="lab">{tr("5 · Timed storytelling challenge")}</div>
              <SpeakTask k={`${lang}-challenge`} lang={lang} task={sp.challenge[lang]!} target={mins[1]} />
            </>}
            {log.st?.model?.[lang] && <>
              <div className="lab">{tr("6 · Retell the model story without looking at it")}</div>
              <Fold title={tr("Read it once first")}><p className="la-txt">{log.st.model[lang].text.replace(/\*\*/g, "")}</p></Fold>
              <SpeakTask k={`${lang}-retell`} lang={lang} task={tr("Retell this story from memory, in your own words: {t}", { t: log.st.model[lang].title ?? "" })} target={mins[0]} />
            </>}
          </>}
        </section>
      ))}
    </div>
  );
}
