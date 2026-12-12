"use client";
import { tr } from "@/lib/i18n";
import { motion } from "framer-motion";
import { useState } from "react";
import { haptic, toast } from "@/lib/fx";
import { useStore } from "@/lib/store";
import { ai, aiErrorText, enPoint, frPoint, ipaOf, type ConjTable, type Concept, type Entry, type L } from "@/lib/lang";
import { dictUrl } from "@/lib/vocab";
import { tap } from "../ui";
import { Pending, useLang } from "./Academy";
import { flag, Fold, Say } from "./bits";

const isVerb = (e: Entry) => /verb|verbe/i.test(e.pos ?? "") || !!e.verb?.aux || !!e.verb?.forms;

/** The full conjugation of a French verb, written once on demand and kept. */
function ConjFold({ verb }: { verb: string }) {
  const { log, patch, url } = useLang();
  const t = log.conj?.[verb];
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (t || busy || !url) return;
    setBusy(true);
    const r = await ai<ConjTable>(url, "conj", { verb });
    setBusy(false);
    if (r.ok) void patch((l) => { l.conj = { ...(l.conj ?? {}), [verb]: r.data }; }); else toast(aiErrorText(r.error, tr));
  };
  return (
    <div onClick={load}>
      <Fold title={tr("Full conjugation")} sub={t ? tr("{n} tenses", { n: t.tenses.length }) : busy ? tr("Writing…") : tr("Tap to open")}>
        {t ? <>
          <div className="la-conj">
            {t.tenses.map((x) => (
              <div key={x.name} className="la-tense">
                <b>{x.name}</b>{x.use && <small>{x.use}</small>}
                <ul>{x.forms.map((f, i) => <li key={i}>{f}</li>)}</ul>
              </div>
            ))}
          </div>
          {!!t.contrast?.length && <><div className="lab">{tr("Tenses side by side")}</div><ul className="la-ul">{t.contrast.map((c, i) => <li key={i}>{c}</li>)}</ul></>}
        </> : <p className="note">{busy ? tr("Writing the tables…") : tr("Opening writes all the tables once, then they stay here.")}</p>}
      </Fold>
    </div>
  );
}

function EntryCard({ e, ipa }: { e: Entry; ipa?: string }) {
  const { log, patch, url, all, n } = useLang();
  const { prefs, setPrefs } = useStore();
  const [swapping, setSwapping] = useState(false);
  const orig = Object.entries(prefs.vocabSwap ?? {}).find(([, v]) => v === e.w)?.[0];
  const swap = async () => {
    if (!url || swapping || log.done) return;
    setSwapping(true);
    const others = log.ws.map((w) => w[0]).filter((w) => w !== e.w);
    const r = await ai<{ w: string; ipa?: string }>(url, "swap", { w: e.w, lang: e.lang, others, avoid: all.flatMap((d) => [...d.en, ...d.fr]).map((x) => x[0]).slice(0, 400) });
    setSwapping(false);
    if (!r.ok || !r.data.w) { toast(r.ok ? tr("No replacement found.") : aiErrorText(r.error, tr)); return; }
    const from = orig ?? e.w;
    setPrefs({ vocabSwap: { ...(prefs.vocabSwap ?? {}), [from]: r.data.w } });
    void patch((l) => {
      l.ws = l.ws.map(([w, lg]) => (w === e.w && lg === e.lang ? [r.data.w, lg] : [w, lg]));
      delete l.words; delete l.ex; delete l.st; // rewritten with the new word
    });
    haptic(12); toast(tr("“{a}” swapped for “{b}”.", { a: e.w, b: r.data.w }));
  };
  return (
    <div className="la-entry">
      <div className="la-eh">
        <div><b className="la-w">{e.w}</b> <span className="ipa">/{e.ipa || ipa}/</span>{e.say && <small className="la-say-txt"> · {e.say}</small>}</div>
        <Say text={e.w} lang={e.lang} />
      </div>
      <div className="la-tags">{e.pos && <span>{e.pos}</span>}{e.level && <span>{e.level}</span>}{e.register && <span>{e.register}</span>}{e.noun?.gender && <span>{e.noun.gender}</span>}</div>
      {e.defEn && <p><b>EN</b> {e.defEn}</p>}
      {e.defFr && <p><b>FR</b> {e.defFr}</p>}
      {e.translation && <p className="vw-tr">→ {e.translation}</p>}
      {!!e.examples?.length && <ul className="la-ul ex">{e.examples.map((x, i) => <li key={i}>{x} <Say text={x} lang={e.lang} /></li>)}</ul>}
      <Fold title={tr("Usage, nuances & mistakes")}>
        {e.conversation && <p><span className="lab">{tr("In conversation")}</span> {e.conversation}</p>}
        {e.literary && <p><span className="lab">{tr("In a story")}</span> {e.literary}</p>}
        {e.everyday && <p><span className="lab">{tr("Everyday / professional")}</span> {e.everyday}</p>}
        {!!e.synonyms?.length && <><div className="lab">{tr("Synonyms, and how they differ")}</div><ul className="la-ul">{e.synonyms.map((s) => <li key={s.w}><b>{s.w}</b>{s.nuance && `: ${s.nuance}`}</li>)}</ul></>}
        {!!e.antonyms?.length && <p><span className="lab">{tr("Antonyms")}</span> {e.antonyms.join(", ")}</p>}
        {!!e.collocations?.length && <p><span className="lab">{tr("Collocations")}</span> {e.collocations.join(" · ")}</p>}
        {!!e.family?.length && <p><span className="lab">{tr("Word family")}</span> {e.family.join(", ")}</p>}
        {e.mistakes && <p><span className="lab">{tr("Common mistakes")}</span> {e.mistakes}</p>}
        {e.noun && (e.noun.article || e.noun.plural || e.noun.fem || e.noun.agreement) && <>
          <div className="lab">{tr("Gender & agreement")}</div>
          <p>{[e.noun.article, e.noun.plural && `${tr("plural")}: ${e.noun.plural}`, e.noun.fem && `${tr("feminine")}: ${e.noun.fem}`].filter(Boolean).join(" · ")}</p>
          {e.noun.agreement && <p>{e.noun.agreement}</p>}
          {!!e.noun.examples?.length && <ul className="la-ul">{e.noun.examples.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        </>}
      </Fold>
      {e.verb && isVerb(e) && (
        <Fold title={e.lang === "fr" ? tr("Verb: group, auxiliary, participles") : tr("Verb forms & tenses")}>
          {e.lang === "fr" ? (
            <p>{[e.verb.group, e.verb.aux && `${tr("auxiliary")}: ${e.verb.aux}`, e.verb.pp && `p.p. ${e.verb.pp}`, e.verb.ppr && `p.pr. ${e.verb.ppr}`, e.verb.irregular != null && (e.verb.irregular ? tr("irregular") : tr("regular")), e.verb.reflexive, e.verb.prep].filter(Boolean).join(" · ")}</p>
          ) : <>
            {e.verb.forms && <p>{e.verb.forms}</p>}
            <p>{[e.verb.irregular != null && (e.verb.irregular ? tr("irregular") : tr("regular")), e.verb.transitive, e.verb.prep].filter(Boolean).join(" · ")}</p>
            {!!e.verb.phrasal?.length && <p><span className="lab">{tr("Phrasal verbs")}</span> {e.verb.phrasal.join(", ")}</p>}
            {!!e.verb.tenses?.length && <ul className="la-ul">{e.verb.tenses.map((t, i) => <li key={i}><b>{t.form}</b>: {t.example}{t.common && <small> ({t.common})</small>}</li>)}</ul>}
          </>}
        </Fold>
      )}
      {e.lang === "fr" && isVerb(e) && <ConjFold verb={e.w} />}
      <div className="la-erow">
        <a className="linkbtn" href={dictUrl(e.w, e.lang)} target="_blank" rel="noreferrer">{tr("Dictionary")} ↗</a>
        {!log.done && n > 0 && <button className="linkbtn" disabled={swapping} onClick={swap}>{swapping ? tr("Finding another word…") : tr("I already master this word")}</button>}
      </div>
    </div>
  );
}

function ConceptCard({ c, lang }: { c: Concept; lang: L }) {
  const fr = lang === "fr";
  const rows: [string, string | undefined][] = [
    [fr ? "Ce que c'est" : "What it means", c.meaning], [fr ? "Formation" : "How it's formed", c.form], [fr ? "Quand l'utiliser" : "When to use it", c.when],
    [fr ? "Quand ne pas l'utiliser" : "When not to use it", c.whenNot], [fr ? "Exceptions" : "Exceptions", c.exceptions], [fr ? "Erreurs fréquentes" : "Common mistakes", c.mistakes],
    [fr ? "À ne pas confondre" : "Don't confuse it with", c.versus],
  ];
  return (
    <div className="la-concept">
      <h3>{c.title}</h3>
      {rows.filter((r) => r[1]).map(([k, v]) => <p key={k}><span className="lab">{k}</span> {v}</p>)}
      {!!c.conversation?.length && <><div className="lab">{fr ? "En conversation" : "In conversation"}</div><ul className="la-ul">{c.conversation.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      {!!c.story?.length && <><div className="lab">{fr ? "Dans un récit" : "In a story"}</div><ul className="la-ul">{c.story.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      {c.en && <Fold title="In English"><p>{c.en}</p></Fold>}
    </div>
  );
}

/** What's done in today's lesson, and the button to finish it. */
export function FinishPanel() {
  const { log, patch, n, startNext } = useLang();
  const ex = log.ex;
  const fixed = ex ? [...ex.recall, ...ex.blanks, ...ex.conj] : [];
  const answered = fixed.filter((x) => log.res?.[x.id]?.ok !== undefined).length;
  const open = ex?.open.filter((o) => log.res?.[o.id]?.check).length ?? 0;
  const stories = (["en", "fr"] as L[]).filter((l) => log.grades?.[l]?.length).length;
  const items = [
    { ok: answered >= Math.min(fixed.length, 12) && fixed.length > 0, t: tr("Exercises with one answer: {a}/{b}", { a: answered, b: fixed.length }) },
    { ok: open >= (ex?.open.length ?? 3), t: tr("Open exercises: {a}/{b}", { a: open, b: ex?.open.length ?? 3 }) },
    { ok: stories === 2, t: tr("Your stories graded: {a}/2", { a: stories }) },
  ];
  if (log.done) return (
    <div className="la-finish done">
      <b>✓ {tr("Lesson {n} finished", { n })}</b>
      <p className="note">{tr("Its words now come back in Review. You can do the next lesson now if you're catching up.")}</p>
      {n < 365 && <motion.button className="btn ghost wide" onClick={startNext} {...tap}>{tr("Start lesson {n}", { n: n + 1 })}</motion.button>}
    </div>
  );
  return (
    <div className="la-finish">
      <div className="lab">{tr("Today's lesson")}</div>
      <ul>{items.map((x) => <li key={x.t} className={x.ok ? "ok" : ""}>{x.ok ? "✓" : "○"} {x.t}</li>)}</ul>
      <motion.button className="btn wide" onClick={(e) => { void patch((l) => { l.done = true; }); haptic(25); toast(tr("Lesson {n} finished. Al-ḥamdu lillāh.", { n })); e.stopPropagation(); }} {...tap}>{tr("Finish the lesson")}</motion.button>
    </div>
  );
}

export default function LessonTab() {
  const { log, n, all } = useLang();
  const fp = frPoint(n), ep = enPoint(n);
  return (
    <div className="la-col">
      {(["en", "fr"] as L[]).map((lang) => (
        <section key={lang}>
          <h2 className="la-h">{flag(lang)} {lang === "en" ? "English" : "Français"}</h2>
          {log.words?.[lang]
            ? log.words[lang]!.map((e) => <EntryCard key={e.w} e={e} ipa={ipaOf(all, e.w)} />)
            : <>
              {log.ws.filter((w) => w[1] === lang).map(([w]) => (
                <div key={w} className="la-entry slim"><div className="la-eh"><div><b className="la-w">{w}</b> <span className="ipa">/{ipaOf(all, w)}/</span></div><Say text={w} lang={lang} /></div></div>
              ))}
              <Pending part={lang === "en" ? "wordsEn" : "wordsFr"} label={tr("Writing the full entries…")} />
            </>}
        </section>
      ))}
      <section>
        <h2 className="la-h">📐 {tr("Grammar")}</h2>
        <p className="note">{tr("French, month {m}: {t}", { m: fp.month, t: fp.theme })}</p>
        {log.grammar?.fr ? <ConceptCard c={log.grammar.fr} lang="fr" /> : <Pending part="grammarFr" label={tr("Writing the French lesson…")} />}
        <p className="note">{tr("English: {t}", { t: ep })}</p>
        {log.grammar?.en ? <ConceptCard c={log.grammar.en} lang="en" /> : <Pending part="grammarEn" label={tr("Writing the English lesson…")} />}
      </section>
      <FinishPanel />
    </div>
  );
}
