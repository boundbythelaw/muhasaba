"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { todayKey } from "@/lib/dates";
import { haptic, toast } from "@/lib/fx";
import { getLang, tr } from "@/lib/i18n";
import { postToSheet } from "@/lib/sheetSync";
import { useStore } from "@/lib/store";
import { titleOf, upcoming } from "@/lib/sunnah";
import type { Partner } from "@/lib/types";
import { Switch } from "./Settings";
import { tap } from "./ui";

const hashOf = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
const once = (key: string, value: string) => {
  try { if (localStorage.getItem(key) === value) return false; } catch { /* ignore */ }
  return true;
};
const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* ignore */ } };

/** Keeps the sheet up to date with the coming Sunnah days (for its heads-up emails) and your partner settings. */
export function useSheetExtras() {
  const { sheet, prefs } = useStore();
  const t = todayKey();
  useEffect(() => {
    if (!sheet.url || prefs.goals?.off?.includes("sunnah")) return;
    const special = upcoming(t).map((s) => ({ k: s.k, id: s.id, title: titleOf(s, tr), sub: tr(s.sub), src: s.src, fast: s.fast, icon: s.icon }));
    const body = JSON.stringify({ special, lang: getLang(), name: prefs.name ?? "" });
    const h = hashOf(body);
    if (!once("muhasaba-special-sent", h)) return;
    void postToSheet(sheet.url, { special: { days: special, lang: getLang() } }, true).then((r) => { if (r.ok) remember("muhasaba-special-sent", h); });
  }, [sheet.url, t, prefs.goals, prefs.name]);
  useEffect(() => {
    if (!sheet.url || !prefs.partner) return;
    const body = JSON.stringify({ ...prefs.partner, me: prefs.name ?? "", lang: getLang() });
    const h = hashOf(body);
    if (!once("muhasaba-partner-sent", h)) return;
    void postToSheet(sheet.url, { partner: JSON.parse(body) }, true).then((r) => { if (r.ok) remember("muhasaba-partner-sent", h); });
  }, [sheet.url, prefs.partner, prefs.name]);
}

const SHARE: { id: Partner["share"][number]; name: string }[] = [
  { id: "score", name: "Average score & green days" },
  { id: "salah", name: "Prayers at the mosque" },
  { id: "quran", name: "Pages memorised" },
  { id: "body", name: "Steps & productive hours" },
];

/** A friend gets your week every Sunday evening, by email, from your own Gmail. */
export function PartnerCard() {
  const { prefs, setPrefs, sheet } = useStore();
  const p: Partner = prefs.partner ?? { on: false, name: "", email: "", share: ["score", "salah", "quran"] };
  const [name, setName] = useState(p.name);
  const [email, setEmail] = useState(p.email);
  const [busy, setBusy] = useState(false);
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const save = (x: Partial<Partner>) => setPrefs({ partner: { ...p, name: name.trim(), email: email.trim(), ...x } });
  const test = async () => {
    if (!sheet.url) { toast(tr("Connect your Google Sheet first.")); return; }
    setBusy(true);
    save({});
    const r = await postToSheet(sheet.url, { partner: { ...p, name: name.trim(), email: email.trim(), me: prefs.name ?? "", lang: getLang() }, partnerTest: true }, true);
    setBusy(false);
    toast(r.ok ? tr("Sent to {e}.", { e: email.trim() }) : r.error === "unreachable" ? tr("Paste the new Code.gs in your sheet first.") : String(r.error));
  };
  return (
    <section className="card partner">
      <div className="ch"><h2>{tr("Accountability partner")}<span className="ar">الصاحب</span></h2></div>
      <p className="sub">{tr("Someone you trust gets a short summary of your week every Sunday evening, sent from your Gmail. They can reply to encourage you. Your journal and anything private are never shared.")}</p>
      <div className="pt-fields">
        <input className="inp" placeholder={tr("Their name")} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => p.on && save({})} />
        <input className="inp" type="email" inputMode="email" placeholder={tr("Their email")} value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => p.on && valid && save({})} />
      </div>
      <div className="lab">{tr("What they see")}</div>
      <div className="row">
        {SHARE.map((s) => {
          const on = p.share.includes(s.id);
          return <motion.button key={s.id} className={`pill ${on ? "on" : ""}`} {...tap} onClick={() => { save({ share: on ? p.share.filter((x) => x !== s.id) : [...p.share, s.id] }); haptic(6); }}>{tr(s.name)}</motion.button>;
        })}
      </div>
      <div className="frow on">
        <span><b>{tr("Send every Sunday")}</b><small>{p.on && p.email ? tr("To {n} · {e}", { n: p.name || "—", e: p.email }) : tr("Off")}</small></span>
        <Switch on={p.on} label={tr("Send every Sunday")} onChange={() => { if (!p.on && !valid) { toast(tr("Enter their email first.")); return; } save({ on: !p.on }); haptic(10); }} />
      </div>
      <motion.button className="btn ghost" disabled={!valid || busy} onClick={test} {...tap}>{busy ? tr("Sending…") : tr("Send them a preview now")}</motion.button>
    </section>
  );
}

/* ---------- Ask your days ---------- */

interface QA { q: string; a: string; at: number }
const ASKS = ["What should I focus on this week?", "Why were my scores lower recently?", "When do I memorise best?", "How is my Subh at the mosque going?", "Compare this month with last month"];
const KEY = "muhasaba-ask";

/** Tiny markdown: paragraphs, bullets and **bold**. */
function Md({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((x, i) => (x.startsWith("**") ? <b key={i}>{x.slice(2, -2)}</b> : x));
  return <>{blocks.map((b, i) => {
    const lines = b.split("\n").filter(Boolean);
    if (lines.every((l) => /^\s*[-•*]\s/.test(l))) return <ul key={i}>{lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*[-•*]\s/, ""))}</li>)}</ul>;
    return <p key={i}>{inline(b)}</p>;
  })}</>;
}

/** Ask a question about your own records; your sheet's AI answers from your days. */
export function AskCard() {
  const { sheet } = useStore();
  const [q, setQ] = useState("");
  const [list, setList] = useState<QA[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { try { setList(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch { /* ignore */ } }, []);
  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    if (!sheet.url) { toast(tr("Connect your Google Sheet first.")); return; }
    setBusy(true); setQ(""); haptic(8);
    const history = list.slice(0, 3).map((x) => ({ q: x.q, a: x.a.slice(0, 600) }));
    const r = await postToSheet(sheet.url, { ask: { q: text, lang: getLang(), today: todayKey(), history } }, true);
    setBusy(false);
    const ans = (r as unknown as { answer?: string }).answer;
    const a = r.ok && typeof ans === "string" ? ans
      : r.error === "unreachable" ? tr("Paste the new Code.gs in your sheet first, then ask again.") : tr("Couldn't get an answer: {e}", { e: String(r.error ?? "") });
    const next = [{ q: text, a, at: Date.now() }, ...list].slice(0, 12);
    setList(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  return (
    <section className="card askcard">
      <div className="ch"><h2>{tr("Ask your days")}<span className="ar">اسأل</span></h2></div>
      <p className="sub">{tr("Ask anything about your records. Your sheet's AI reads your days and answers with real numbers.")}</p>
      <div className="ask-in">
        <textarea className="inp" rows={2} value={q} placeholder={tr("e.g. What's stopping me from more green days?")} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(q); } }} />
        <motion.button className="btn" disabled={busy || !q.trim()} onClick={() => ask(q)} {...tap}>{busy ? "…" : tr("Ask")}</motion.button>
      </div>
      {!list.length && <div className="ask-chips">{ASKS.map((x) => <motion.button key={x} className="pill" {...tap} onClick={() => ask(tr(x))}>{tr(x)}</motion.button>)}</div>}
      <AnimatePresence initial={false}>
        {busy && <motion.div className="ask-wait" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><i /><i /><i /> {tr("Reading your days…")}</motion.div>}
      </AnimatePresence>
      <div className="ask-list">
        {list.map((x) => (
          <motion.div key={x.at} className="qa" layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <div className="qa-q">{x.q}</div>
            <div className="qa-a"><Md text={x.a} /></div>
          </motion.div>
        ))}
      </div>
      {list.length > 0 && <button className="linkbtn" onClick={() => { setList([]); try { localStorage.removeItem(KEY); } catch { /* ignore */ } }}>{tr("Clear")}</button>}
    </section>
  );
}
