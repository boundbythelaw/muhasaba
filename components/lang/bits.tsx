"use client";
import { tr } from "@/lib/i18n";
import { AnimatePresence, motion } from "framer-motion";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { haptic, toast } from "@/lib/fx";
import { postToSheet } from "@/lib/sheetSync";
import { RUBRIC, type Check, type ExResult, type Grade100, type L, type Mistake, type SpeechFeedback } from "@/lib/lang";
import { speak } from "@/lib/vocab";
import { tap } from "../ui";

export const flag = (l: L) => (l === "fr" ? "🇫🇷" : "🇬🇧");

/** Text with **target words** highlighted. */
export function Marked({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i} className="la-mark">{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>;
}
export const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1");

export function Say({ text, lang, label }: { text: string; lang: L; label?: string }) {
  return <motion.button className="la-say" aria-label={tr("Hear it")} onClick={() => { speak(plain(text), lang); haptic(6); }} {...tap}>🔊{label && <span> {label}</span>}</motion.button>;
}

/** Folding section. */
export function Fold({ title, sub, children, open: start = false, right }: { title: ReactNode; sub?: ReactNode; children: ReactNode; open?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <div className={`la-fold ${open ? "open" : ""}`}>
      <button className="la-fold-h" onClick={() => setOpen((x) => !x)}>
        <span><b>{title}</b>{sub && <small>{sub}</small>}</span>{right}<i aria-hidden="true">{open ? "−" : "+"}</i>
      </button>
      <AnimatePresence initial={false}>
        {open && <motion.div className="la-fold-b" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>{children}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

/** A typed answer with one right answer: checked on the spot, spelling and accents included. */
export function TypedItem({ q, sub, value, result, onAnswer, answer, lang }: {
  q: ReactNode; sub?: ReactNode; value: string; result?: ExResult; answer: string; lang?: L;
  onAnswer: (v: string) => void;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const st = result?.ok ? "ok" : result?.ok === false ? "bad" : "";
  return (
    <div className={`la-item ${st}`}>
      <div className="la-q">{q}{sub && <small>{sub}</small>}</div>
      <form className="la-in" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onAnswer(v); }}>
        <input value={v} onChange={(e) => setV(e.target.value)} disabled={!!st} autoCapitalize="off" autoCorrect="off" spellCheck={false} lang={lang} placeholder={tr("Type your answer")} />
        {!st && <motion.button className="btn" type="submit" disabled={!v.trim()} {...tap}>{tr("Check")}</motion.button>}
      </form>
      {st && (
        <div className="la-fb">
          {result?.ok ? <span>✓ {tr("Correct")}</span> : <span>✗ {result?.almost ? tr("Almost: check the accents.") : tr("Answer:")} <b>{answer}</b></span>}
          {lang && <Say text={answer} lang={lang} />}
        </div>
      )}
    </div>
  );
}

export function MistakeList({ list }: { list?: Mistake[] }) {
  if (!list?.length) return null;
  const errs = list.filter((m) => m.kind !== "style"), style = list.filter((m) => m.kind === "style");
  return <>
    {!!errs.length && <ul className="la-mist">{errs.map((m, i) => <li key={i}><s>{m.wrong}</s> → <b>{m.right}</b>{m.why && <small>{m.why}</small>}</li>)}</ul>}
    {!!style.length && <><div className="lab">{tr("Optional improvements")}</div><ul className="la-mist style">{style.map((m, i) => <li key={i}>{m.wrong} → <b>{m.right}</b>{m.why && <small>{m.why}</small>}</li>)}</ul></>}
  </>;
}

export function CheckCard({ c }: { c: Check }) {
  return (
    <motion.div className={`la-check ${c.score >= 8 ? "good" : c.score >= 5 ? "mid" : "low"}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
      <div className="la-score"><b className="num">{c.score}</b><small>/10</small></div>
      {c.explain && <p>{c.explain}</p>}
      <MistakeList list={c.mistakes} />
      {c.corrected && <><div className="lab">{tr("Corrected")}</div><p className="la-txt">{c.corrected}</p></>}
      {c.better && <><div className="lab">{tr("More natural")}</div><p className="la-txt good">{c.better}</p></>}
    </motion.div>
  );
}

/** A /100 grade with its rubric, mistakes, alternatives, polished version, weaknesses and follow-ups. */
export function GradeCard({ list }: { list: Grade100[] }) {
  const [i, setI] = useState(list.length - 1);
  useEffect(() => setI(list.length - 1), [list.length]);
  const g = list[i];
  if (!g) return null;
  return (
    <motion.div className={`la-grade ${g.total >= 80 ? "good" : g.total >= 55 ? "mid" : "low"}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="la-gh">
        <div className="la-score big"><b className="num">{g.total}</b><small>/100</small></div>
        <p>{g.verdict}</p>
      </div>
      {list.length > 1 && (
        <div className="la-revs">{list.map((x, k) => <button key={k} className={k === i ? "on" : ""} onClick={() => setI(k)}>{k === 0 ? tr("Original") : tr("Revision {n}", { n: k })} · <b className="num">{x.total}</b></button>)}</div>
      )}
      <div className="la-cats">
        {RUBRIC.map((r) => {
          const v = g.cats?.[r.k] ?? 0;
          return <div key={r.k}><span>{tr(r.label)}</span><i><em style={{ width: `${(v / r.max) * 100}%` }} /></i><b className="num">{v}/{r.max}</b></div>;
        })}
      </div>
      {!!g.words?.length && <div className="v-chips">{g.words.map((w) => <span key={w.w} className={w.ok ? "on" : "bad"} title={w.note}>{w.ok ? "✓" : "✗"} {w.w}</span>)}</div>}
      {!!g.mistakes?.length && <Fold title={tr("Mistakes ({n})", { n: g.mistakes.filter((m) => m.kind !== "style").length })} open><MistakeList list={g.mistakes} /></Fold>}
      {(!!g.natural?.length || !!g.sophisticated?.length) && (
        <Fold title={tr("Better ways to say it")}>
          {!!g.natural?.length && <><div className="lab">{tr("More natural")}</div><ul className="la-ul">{g.natural.map((x, k) => <li key={k}>{x}</li>)}</ul></>}
          {!!g.sophisticated?.length && <><div className="lab">{tr("More sophisticated")}</div><ul className="la-ul">{g.sophisticated.map((x, k) => <li key={k}>{x}</li>)}</ul></>}
        </Fold>
      )}
      {g.polished && <Fold title={tr("Polished version (your meaning kept)")}><p className="la-txt good">{g.polished}</p></Fold>}
      {!!g.weaknesses?.length && <><div className="lab">{tr("Recurring weaknesses")}</div><ul className="la-ul">{g.weaknesses.map((x, k) => <li key={k}>{x}</li>)}</ul></>}
      {!!g.followUp?.length && <><div className="lab">{tr("Follow-up exercises")}</div><ol className="la-ul">{g.followUp.map((x, k) => <li key={k}>{x}</li>)}</ol></>}
    </motion.div>
  );
}

export function SpeechCard({ f }: { f: SpeechFeedback }) {
  return (
    <div className="la-check mid">
      <div className="lab">{tr("What you said (transcript)")}</div>
      <p className="la-txt">{f.transcript}</p>
      {f.summary && <p><b>{f.summary}</b></p>}
      {!!f.fillers?.length && <p><span className="lab">{tr("Fillers")}</span> {f.fillers.join(", ")}</p>}
      {!!f.repeated?.length && <p><span className="lab">{tr("Repeated")}</span> {f.repeated.join(", ")}</p>}
      <MistakeList list={f.errors} />
      {!!f.unnatural?.length && <><div className="lab">{tr("Unnatural phrasing")}</div><ul className="la-ul">{f.unnatural.map((x, k) => <li key={k}>{x}</li>)}</ul></>}
      {f.hesitations && <p><span className="lab">{tr("Hesitations")}</span> {f.hesitations}</p>}
      <p className="note">{tr("Judged from the transcript only: pronunciation itself isn't assessed.")}</p>
    </div>
  );
}

function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) if (MediaRecorder.isTypeSupported?.(m)) return m;
  return "";
}
const toBase64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] ?? "");
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

/**
 * Record yourself, with a clock (and a target), then the recording is transcribed by your sheet's voice key
 * and handed back as text with how long you spoke.
 */
export function Recorder({ url, target, onText }: { url: string; target?: number; onText: (text: string, secs: number) => void }) {
  const [phase, setPhase] = useState<"idle" | "rec" | "send">("idle");
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const t0 = useRef(0);
  useEffect(() => {
    if (phase !== "rec") return;
    const id = setInterval(() => setSecs((Date.now() - t0.current) / 1000), 250);
    return () => clearInterval(id);
  }, [phase]);
  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { toast(tr("Recording isn't supported in this browser.")); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = pickMime();
      const r = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const took = (Date.now() - t0.current) / 1000;
        const blob = new Blob(chunks.current, { type: r.mimeType || mime || "audio/webm" });
        if (blob.size < 2000) { setPhase("idle"); toast(tr("That was too short to transcribe.")); return; }
        setPhase("send");
        const res = await postToSheet(url, { transcribe: { audio: await toBase64(blob), mime: blob.type } }, true) as { ok: boolean; text?: string; error?: string };
        setPhase("idle");
        if (res.ok && res.text) onText(res.text, took);
        else toast(res.error === "unreachable" ? tr("Couldn't reach your sheet.") : res.error || tr("Couldn't transcribe."));
      };
      rec.current = r;
      t0.current = Date.now(); setSecs(0);
      r.start(1000); setPhase("rec"); haptic(15);
    } catch { toast(tr("Microphone access was refused.")); }
  };
  const mm = `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;
  return (
    <div className={`la-rec ${phase}`}>
      {phase === "rec"
        ? <motion.button className="btn" onClick={() => rec.current?.stop()} {...tap}>■ {tr("Stop")} · <span className="num">{mm}</span>{target ? <small className="num"> / {target}:00</small> : null}</motion.button>
        : <motion.button className="btn ghost" disabled={phase === "send"} onClick={start} {...tap}>{phase === "send" ? tr("Transcribing…") : `🎙 ${tr("Record yourself")}`}</motion.button>}
      {target && phase === "rec" && <i className="la-rec-bar"><em style={{ width: `${Math.min(100, (secs / (target * 60)) * 100)}%` }} /></i>}
    </div>
  );
}

/** A writing box that keeps what you typed, with a word count. */
export function WriteBox({ value, onSave, rows = 8, placeholder, min, max, lang }: { value: string; onSave: (v: string) => void; rows?: number; placeholder?: string; min?: number; max?: number; lang?: L }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const n = v.trim() ? v.trim().split(/\s+/).length : 0;
  return (
    <div className="la-write">
      <textarea className="v-text" rows={rows} value={v} lang={lang} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) onSave(v); }} />
      <small className="num">{tr("{n} words", { n })}{min ? ` · ${tr("aim: {a}–{b}", { a: min, b: max ?? min })}` : ""}</small>
    </div>
  );
}
