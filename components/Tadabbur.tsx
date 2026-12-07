"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { haptic, toast } from "@/lib/fx";
import { pageAyahs } from "@/lib/hifzTest";
import { getLang, tr } from "@/lib/i18n";
import { portion } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { tap } from "./ui";

interface Pick { n: number; ar: string; tr: string; where: string }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

async function fetchPick(pages: number[], k: string, lang: string): Promise<Pick | null> {
  const ck = `muhasaba-tadabbur-${k}-${lang}`;
  try { const c = localStorage.getItem(ck); if (c) return JSON.parse(c); } catch { /* ignore */ }
  const all = (await Promise.all(pages.map((p) => pageAyahs(p)))).flat();
  if (!all.length) return null;
  const a = all[hash(k) % all.length];
  const ed = lang === "fr" ? "fr.hamidullah" : "en.sahih";
  const j = await fetch(`https://api.alquran.cloud/v1/ayah/${a.n}/${ed}`).then((r) => r.json());
  const pick = { n: a.n, ar: a.text, tr: j.data.text as string, where: `${j.data.surah.englishName} ${a.s}:${a.a}` };
  try { localStorage.setItem(ck, JSON.stringify(pick)); } catch { /* ignore */ }
  return pick;
}

/** One ayah from today's pages, with its meaning, and a line to write what it says to you. */
export default function Tadabbur() {
  const { days, prefs, cur, day, update } = useStore();
  const po = portion(days, prefs, cur);
  const [pick, setPick] = useState<Pick | null>(null);
  const [err, setErr] = useState(false);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const lang = getLang();
  useEffect(() => {
    let live = true;
    setPick(null); setErr(false);
    const pages = Array.from({ length: Math.max(1, po.to - po.from + 1) }, (_, i) => po.from + i);
    fetchPick(pages, cur, lang).then((p) => live && setPick(p)).catch(() => live && setErr(true));
    return () => { live = false; };
  }, [cur, po.from, po.to, lang]);
  if (err || !pick) return err ? null : <div className="tadab loading">{tr("Loading an ayah to reflect on…")}</div>;
  const done = day.journal.some((e) => e.text.startsWith(`📖 ${pick.where}`));
  const save = () => {
    const t = text.trim();
    if (!t) return;
    const now = new Date();
    update((d) => { d.journal.push({ id: newId(), t: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`, text: `📖 ${pick.where} — ${t}` }); }, null, true, { noConfirm: true });
    setWriting(false); setText(""); haptic([10, 30, 10]);
    toast(tr("Saved in today's journal."));
  };
  return (
    <div className={`tadab ${done ? "done" : ""}`}>
      <div className="td-head"><span>📖 {tr("Ayah to reflect on")}</span><small>{pick.where}</small></div>
      <p className="td-ar" dir="rtl" lang="ar">{pick.ar}</p>
      <p className="td-tr">{pick.tr}</p>
      <AnimatePresence initial={false}>
        {writing ? (
          <motion.div key="w" className="td-w" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            <textarea className="inp" rows={3} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={tr("What does this ayah tell you today?")} />
            <div className="sheet-actions">
              <motion.button className="btn ghost" {...tap} onClick={() => setWriting(false)}>{tr("Cancel")}</motion.button>
              <motion.button className="btn" {...tap} disabled={!text.trim()} onClick={save}>{tr("Save to journal")}</motion.button>
            </div>
          </motion.div>
        ) : (
          <motion.button key="b" className="td-btn" {...tap} onClick={() => setWriting(true)}>{done ? `✓ ${tr("Reflected · write more")}` : `✍️ ${tr("Write what it tells you")}`}</motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
