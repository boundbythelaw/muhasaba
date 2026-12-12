"use client";
import { tr } from "@/lib/i18n";
import { motion } from "framer-motion";
import { useState } from "react";
import { haptic, toast } from "@/lib/fx";
import { ai, aiErrorText, checkAnswer, enPoint, frPoint, OPEN_TYPES, openTypes, type Check, type Exercises, type L } from "@/lib/lang";
import { tap } from "../ui";
import { Pending, useLang } from "./Academy";
import { CheckCard, flag, TypedItem, WriteBox } from "./bits";
import { FinishPanel } from "./LessonTab";

/** An open exercise: type your answer, the AI checks it (score, corrections, a better version). */
export function OpenTask({ o }: { o: Exercises["open"][number] }) {
  const { log, patch, url } = useLang();
  const [busy, setBusy] = useState(false);
  const res = log.res?.[o.id]?.check;
  const label = OPEN_TYPES.find((t) => t.k === o.type)?.label ?? o.type;
  const check = async () => {
    const answer = log.ans?.[o.id] ?? "";
    if (!answer.trim()) { toast(tr("Write your answer first.")); return; }
    setBusy(true);
    const r = await ai<Check>(url, "check", { lang: o.lang, type: label, instruction: o.instruction, prompt: o.prompt, answer });
    setBusy(false);
    if (r.ok) { void patch((l) => { l.res = { ...(l.res ?? {}), [o.id]: { check: r.data } }; }); haptic(12); } else toast(aiErrorText(r.error, tr));
  };
  return (
    <div className="la-open">
      <div className="la-open-h"><span className="pill">{flag(o.lang)} {tr(label)}</span></div>
      <p className="la-instr">{o.instruction}</p>
      <p className="la-txt">{o.prompt}</p>
      <WriteBox value={log.ans?.[o.id] ?? ""} rows={5} lang={o.lang} onSave={(v) => void patch((l) => { l.ans = { ...(l.ans ?? {}), [o.id]: v }; })} />
      <motion.button className="btn wide" disabled={busy || !url} onClick={check} {...tap}>{busy ? tr("Checking…") : res ? tr("Check again") : tr("Check my answer")}</motion.button>
      {res && <CheckCard c={res} />}
    </div>
  );
}

export default function PracticeTab() {
  const { log, patch, n, url } = useLang();
  const ex = log.ex;
  const [more, setMore] = useState(false);
  const answer = (id: string, given: string, right: string, alts?: string[]) => {
    const r = checkAnswer(given, right, alts);
    haptic(r.ok ? 12 : [10, 40, 10]);
    void patch((l) => { l.ans = { ...(l.ans ?? {}), [id]: given }; l.res = { ...(l.res ?? {}), [id]: r }; });
  };
  const loadMore = async () => {
    if (!ex || more) return;
    setMore(true);
    const en = log.ws.filter((w) => w[1] === "en").map((w) => w[0]), fr = log.ws.filter((w) => w[1] === "fr").map((w) => w[0]);
    const extra = openTypes(n, (log.more?.length ?? 0) / 3 + 1);
    const r = await ai<Exercises>(url, "exercises", { en, fr, frPoint: frPoint(n).point, enPoint: enPoint(n), open: extra, weak: [] });
    setMore(false);
    if (r.ok) {
      const add = (r.data.open ?? []).map((o, i) => ({ ...o, id: `m${(log.more?.length ?? 0) + i + 1}` }));
      void patch((l) => { l.more = [...(l.more ?? []), ...add]; });
    } else toast(aiErrorText(r.error, tr));
  };
  if (!ex) return <Pending part="ex" label={tr("Writing today's exercises…")} />;
  const score = (ids: string[]) => `${ids.filter((id) => log.res?.[id]?.ok).length}/${ids.length}`;
  return (
    <div className="la-col">
      <p className="note">{tr("About 45–60 minutes for both languages. Type everything: spelling, accents, conjugation and agreement all count.")}</p>
      <section>
        <h2 className="la-h">A · {tr("Find the word")} <small className="num">{score(ex.recall.map((x) => x.id))}</small></h2>
        <p className="note">{tr("Read the definition and type the word from memory.")}</p>
        {ex.recall.map((x) => <TypedItem key={x.id} q={<>{flag(x.lang)} {x.def}</>} value={log.ans?.[x.id] ?? ""} result={log.res?.[x.id]} answer={x.answer} lang={x.lang as L} onAnswer={(v) => answer(x.id, v, x.answer, x.alts)} />)}
      </section>
      <section>
        <h2 className="la-h">B · {tr("Fill in the blank")} <small className="num">{score(ex.blanks.map((x) => x.id))}</small></h2>
        {ex.blanks.map((x) => <TypedItem key={x.id} q={<>{flag(x.lang)} {x.text}</>} sub={x.hint ? `(${x.hint})` : undefined} value={log.ans?.[x.id] ?? ""} result={log.res?.[x.id]} answer={x.answer} lang={x.lang as L} onAnswer={(v) => answer(x.id, v, x.answer, x.alts)} />)}
      </section>
      <section>
        <h2 className="la-h">C · {tr("Conjugate")} <small className="num">{score(ex.conj.map((x) => x.id))}</small></h2>
        <p className="note">{tr("Write the full form with its pronoun and auxiliary, e.g. « elle s'est levée ».")}</p>
        {ex.conj.map((x) => <TypedItem key={x.id} q={<>🇫🇷 <b>{x.verb}</b> · {x.person} · <i>{x.tense}</i></>} sub={x.context} value={log.ans?.[x.id] ?? ""} result={log.res?.[x.id]} answer={x.answer} lang="fr" onAnswer={(v) => answer(x.id, v, x.answer, x.alts)} />)}
      </section>
      <section>
        <h2 className="la-h">D · {tr("Write")}</h2>
        {ex.open.map((o) => <OpenTask key={o.id} o={o} />)}
        {(log.more ?? []).map((o) => <OpenTask key={o.id} o={o} />)}
        <motion.button className="btn ghost wide" disabled={more || !url} onClick={loadMore} {...tap}>{more ? tr("Writing more…") : tr("+ More exercises (optional)")}</motion.button>
      </section>
      <FinishPanel />
    </div>
  );
}
