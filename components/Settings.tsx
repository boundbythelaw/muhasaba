"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { PILLAR_NAME, type Pillar } from "@/lib/constants";
import { addDays, todayKey } from "@/lib/dates";
import { haptic, toast } from "@/lib/fx";
import { goalPrefs, HIFZ_STEPS, LINES, on, pagesFor, type Feature, type GoalPrefs, type HifzStep } from "@/lib/goals";
import { cycleSummary, projectPages, revPrefs, type RevPrefs } from "@/lib/murajaa";
import { num, tr } from "@/lib/i18n";
import { blankDay, pagesBefore, scoreDay } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { nextRamadan } from "@/lib/ramadan";
import type { Look } from "@/lib/types";
import { ACCENTS, LOOK_DEFAULT } from "@/lib/look";
import { BottomSheet } from "./Sheets";
import { TopicsEditor } from "./Profile";
import { Segmented, tap } from "./ui";



type Group = { title: string; items: { f: Feature; name: string; sub?: string; pts?: string }[] };
const GROUPS: Group[] = [
  { title: "Qur'an", items: [
    { f: "hifz", name: "Memorisation", sub: "New pages each day", pts: "15" },
    { f: "preview", name: "Preview tomorrow's pages", pts: "5" },
    { f: "juz", name: "Murājaʿa or daily reading", sub: "Your plan is set under Goals", pts: "5" },
    { f: "mulk", name: "Sūrat al-Mulk ×2", pts: "5" },
    { f: "tathbit", name: "Tathbīt (re-memorising)", sub: "No points" },
    { f: "music", name: "Music question", sub: "Asked after you log pages" },
  ] },
  { title: "Health", items: [
    { f: "walk", name: "Steps", pts: "5" },
    { f: "workout", name: "Home workout", pts: "5" },
  ] },
  { title: "Productivity", items: [{ f: "work", name: "Productive time", pts: "20" }] },
  { title: "Learning", items: [{ f: "words", name: "Words of the day", sub: "French & English: 3 + 3 a day, writing, a big story on Sundays" }] },
  { title: "Salah", items: [{ f: "khushu", name: "Khushūʿ questions", sub: "After each prayer" }] },
  { title: "Sunnah", items: [
    { f: "jumua", name: "Jumuʿah card", sub: "Fridays: ghusl, al-Kahf, ṣalawāt, the last hour" },
    { f: "sunnah", name: "Sunnah days", sub: "ʿArafah, ʿĀshūrāʾ, white days, Mondays & Thursdays…" },
    { f: "ramadan", name: "Ramadan mode", sub: "Turns on by itself on 1 Ramaḍān" },
  ] },
  { title: "Other cards", items: [
    { f: "bonus", name: "Bonus deeds" },
    { f: "dhikr", name: "Dhikr counter" },
    { f: "checkin", name: "Evening check-in" },
    { f: "sc", name: "Self-control" },
    { f: "shukr", name: "Gratitude" },
  ] },
];

export function Stepper({ value, onChange, min, max, step = 1, fmt = (n: number) => num(n), unit }: { value: number; onChange: (n: number) => void; min: number; max: number; step?: number; fmt?: (n: number) => string; unit?: string }) {
  const set = (n: number) => { const v = Math.max(min, Math.min(max, Math.round(n / step) * step)); if (v !== value) { onChange(v); haptic(6); } };
  return (
    <div className="stp">
      <motion.button type="button" className="sb" aria-label={tr("Less")} onClick={() => set(value - step)} disabled={value <= min} {...tap}>−</motion.button>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.b key={value} className="num" initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ duration: 0.16 }}>{fmt(value)}{unit && <small> {tr(unit)}</small>}</motion.b>
      </AnimatePresence>
      <motion.button type="button" className="sb" aria-label={tr("More")} onClick={() => set(value + step)} disabled={value >= max} {...tap}>+</motion.button>
    </div>
  );
}

/** The ḥifẓ amount: 3, 5, 7 or 10 lines, then 1 to 10 pages. */
export const hifzAmount = (n: number) => (n < 1 ? tr("{n} lines", { n: Math.round(n * LINES) }) : n === 1 ? tr("1 page") : tr("{n} pages", { n }));
export function HifzStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const i = HIFZ_STEPS.reduce((best, v, k) => (Math.abs(v - value) < Math.abs(HIFZ_STEPS[best] - value) ? k : best), 0);
  const go = (k: number) => { const v = HIFZ_STEPS[Math.max(0, Math.min(HIFZ_STEPS.length - 1, k))]; if (v !== value) { onChange(v); haptic(6); } };
  return (
    <div className="stp">
      <motion.button type="button" className="sb" aria-label={tr("Less")} onClick={() => go(i - 1)} disabled={i <= 0} {...tap}>−</motion.button>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.b key={value} className="num amt" initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ duration: 0.16 }}>{hifzAmount(value)}</motion.b>
      </AnimatePresence>
      <motion.button type="button" className="sb" aria-label={tr("More")} onClick={() => go(i + 1)} disabled={i >= HIFZ_STEPS.length - 1} {...tap}>+</motion.button>
    </div>
  );
}

const REV_N: Record<RevPrefs["by"], { min: number; max: number; step: number; def: number; unit: string }> = {
  days: { min: 1, max: 60, step: 1, def: 10, unit: "days" },
  juz: { min: 1, max: 10, step: 1, def: 1, unit: "juz" },
  pages: { min: 1, max: 60, step: 1, def: 10, unit: "pages" },
  min: { min: 5, max: 120, step: 5, def: 10, unit: "min" },
};

/** Murājaʿa or reading: what (memorised pages or the whole Mushaf) and the pace. */
export function RevPlanEditor() {
  const { prefs, setPrefs, days } = useStore();
  const g = goalPrefs(prefs);
  const r = revPrefs(prefs);
  const t = todayKey();
  const memorised = Math.floor(pagesBefore(days, prefs, t));
  // Any change starts a new round today, from juz 1.
  const set = (p: Partial<RevPrefs>) => { setPrefs({ goals: { ...g, rev: { ...r, ...p, start: t } } }); haptic(8); };
  const lim = REV_N[r.by];
  // A round starting today covers what the ḥifẓ plan takes you to by its last day.
  const fc = r.by === "days" && r.src === "mem" ? projectPages(days, prefs, t, Math.max(1, r.n)) : null;
  const scope = r.src === "all" ? 604 : fc ? fc.reach : memorised;
  return (
    <div className="revplan">
      <div className="lab">{tr("What you read")}</div>
      <Segmented ariaLabel={tr("What you read")} value={r.src} onSelect={(v) => set({ src: v })}
        options={[{ value: "mem", label: "What I've memorised" }, { value: "all", label: "The whole Qur'an" }]} />
      <div className="lab">{tr("Pace")}</div>
      <Segmented ariaLabel={tr("Pace")} value={r.by} onSelect={(v) => set({ by: v, n: REV_N[v].def })}
        options={[{ value: "days", label: "Every N days" }, { value: "juz", label: "Juz a day" }, { value: "pages", label: "Pages a day" }, { value: "min", label: "Minutes" }]} />
      <div className="sgoal">
        <div><b>{r.by === "days" ? (r.src === "all" ? tr("Finish the Qur'an every") : tr("Revise all of it every")) : r.by === "min" ? tr("Minutes a day") : r.by === "juz" ? tr("Juz a day") : tr("Pages a day")}</b>
          <small>{r.by === "days" ? (fc && fc.reach > fc.at ? `${tr("At your ḥifẓ pace you'll reach page {p} by the end of the round.", { p: fc.reach })} ${cycleSummary(scope, r.n)}` : cycleSummary(scope, r.n)) : r.by === "min" ? tr("Tick it once you've read") : tr("Carries on from where you stopped")}</small></div>
        <Stepper value={Math.max(lim.min, Math.min(lim.max, r.n))} min={lim.min} max={lim.max} step={lim.step} unit={r.by === "days" ? "days" : r.by === "min" ? "min" : undefined} onChange={(n) => set({ n })} />
      </div>
      {r.by === "days" && <button type="button" className="linkbtn" onClick={() => { set({}); toast(tr("New round from today, starting at juz 1.")); }}>{tr("Restart the round today")}</button>}
    </div>
  );
}

export function Switch({ on: v, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return <button type="button" className={`switch ${v ? "on" : ""}`} role="switch" aria-checked={v} aria-label={label} onClick={onChange}><i /></button>;
}

/** Objectives: what counts, how much of it, and when the pace changes. */
function Objectives() {
  const { prefs, setPrefs, days } = useStore();
  const g = goalPrefs(prefs);
  const set = (p: Partial<GoalPrefs>) => setPrefs({ goals: { ...g, ...p } });
  const flip = (f: Feature) => {
    const off = on(g, f) ? [...g.off, f] : g.off.filter((x) => x !== f);
    // The Qur'an can't lose all its scoring parts silently: that just drops the pillar, which is fine, but say so.
    set({ off });
    haptic(10);
  };
  const t = todayKey();
  const done = pagesBefore(days, prefs, t);
  const nowPages = pagesFor(g, t, done + 1);
  const [adding, setAdding] = useState<null | "page" | "date">(null);
  const [draft, setDraft] = useState<{ page: number; date: string; pages: number }>({ page: Math.min(604, Math.max(done + 2, 200)), date: addDays(t, 7), pages: g.pages < 1 ? 1 : Math.min(10, g.pages + 2) });
  const addStep = () => {
    if (adding === "page" && !(draft.page >= 2)) { toast(tr("Enter a page between 2 and 604.")); return; }
    const s: HifzStep = adding === "page" ? { page: draft.page, pages: draft.pages } : { date: draft.date, pages: draft.pages };
    set({ plan: [...g.plan, s] });
    setAdding(null);
    haptic([10, 30, 10]);
    toast(tr("Plan saved. The app switches by itself."));
  };
  // What today's 100 is made of, with the current switches.
  const share = useMemo(() => {
    const s = scoreDay({ ...blankDay(), g: { off: g.off, pages: nowPages, steps: g.steps, hours: g.hours } });
    const tot = Object.values(s.max).reduce((a, b) => a + b, 0);
    return (Object.keys(s.max) as Pillar[]).map((k) => ({ k, pct: tot ? (s.max[k] / tot) * 100 : 0 }));
  }, [g.off, nowPages, g.steps, g.hours]);

  return (
    <div className="set-sec">
      <div className="mix" aria-label={tr("What your 100 is made of")}>
        {share.map(({ k, pct }) => (
          <motion.i key={k} className={`seg-${k}`} initial={false} animate={{ flexGrow: pct, opacity: pct ? 1 : 0 }} transition={{ type: "spring", stiffness: 200, damping: 26 }} />
        ))}
      </div>
      <div className="mixlab">
        {share.filter((s) => s.pct > 0).map(({ k, pct }) => <span key={k}><i className={`dot seg-${k}`} />{tr(PILLAR_NAME[k])} <b className="num">{Math.round(pct)}%</b></span>)}
      </div>
      <p className="note">{tr("Changes count from today. Past days keep the score they had.")}</p>

      <h4>{tr("Goals")}</h4>
      {on(g, "hifz") && (
        <div className="sgoal">
          <div><b>{tr("Memorise each day")}</b><small>{nowPages !== g.pages ? tr("Today: {n}, from your plan", { n: hifzAmount(nowPages) }) : tr("From 3 lines to 10 pages")}</small></div>
          <HifzStepper value={g.pages} onChange={(n) => set({ pages: n })} />
        </div>
      )}
      {on(g, "hifz") && (
        <div className="plan">
          {g.plan.map((s, i) => {
            const live = (s.page != null && done + 1 >= s.page) || (!!s.date && t >= s.date);
            return (
              <motion.div key={i} className={`planrow ${live ? "live" : ""}`} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                <span className="pi">{live ? "✓" : "→"}</span>
                <span className="pt">{s.page != null ? tr("From page {p}", { p: s.page }) : tr("From {d}", { d: new Date(s.date + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) })}
                  <b> · {tr("{x} a day", { x: hifzAmount(s.pages) })}</b>{!live && s.page != null && <small> · {tr("{n} pages to go", { n: s.page - done - 1 })}</small>}</span>
                <button type="button" className="px" aria-label={tr("Remove")} onClick={() => { set({ plan: g.plan.filter((_, j) => j !== i) }); haptic(8); }}>✕</button>
              </motion.div>
            );
          })}
          <AnimatePresence initial={false}>
            {adding ? (
              <motion.div className="planadd" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                <Segmented ariaLabel={tr("Change pace")} value={adding} onSelect={(v) => setAdding(v)}
                  options={[{ value: "page", label: "When I reach a page" }, { value: "date", label: "On a date" }]} />
                {adding === "page"
                  ? <div className="sgoal"><div><b>{tr("From page")}</b><small>{tr("You're on page {p}", { p: done + 1 })}</small></div><input className="inp big num pageinp" type="number" inputMode="numeric" min={2} max={604} value={draft.page || ""} onChange={(e) => setDraft({ ...draft, page: Math.max(0, Math.min(604, parseInt(e.target.value, 10) || 0)) })} aria-label={tr("From page")} /></div>
                  : <div className="sgoal"><div><b>{tr("From")}</b></div><input className="inp" type="date" min={t} value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></div>}
                <div className="sgoal"><div><b>{tr("Each day")}</b><small>{tr("from then on")}</small></div><HifzStepper value={draft.pages} onChange={(n) => setDraft({ ...draft, pages: n })} /></div>
                <div className="sheet-actions">
                  <motion.button className="btn ghost" onClick={() => setAdding(null)} {...tap}>{tr("Cancel")}</motion.button>
                  <motion.button className="btn" onClick={addStep} {...tap}>{tr("Add to plan")}</motion.button>
                </div>
              </motion.div>
            ) : (
              <motion.button className="addstep" onClick={() => setAdding("page")} {...tap} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>＋ {tr("Change pace later (e.g. 4 pages from page 200)")}</motion.button>
            )}
          </AnimatePresence>
        </div>
      )}
      {on(g, "juz") && <>
        <div className="lab">{tr("Murājaʿa or reading")}</div>
        <RevPlanEditor />
      </>}
      {on(g, "walk") && (
        <div className="sgoal"><div><b>{tr("Steps")}</b><small>{tr("Daily minimum")}</small></div>
          <Stepper value={g.steps} min={1000} max={30000} step={500} onChange={(n) => set({ steps: n })} /></div>
      )}
      {on(g, "work") && (
        <div className="sgoal"><div><b>{tr("Productive hours")}</b><small>{tr("For the full 20")}</small></div>
          <Stepper value={g.hours} min={0.5} max={12} step={0.5} unit="h" fmt={(n) => String(n)} onChange={(n) => set({ hours: n })} /></div>
      )}

      <h4>{tr("What you track")}</h4>
      {GROUPS.map((gr) => (
        <div key={gr.title} className="fgroup">
          <div className="lab">{tr(gr.title)}</div>
          {gr.items.map((it) => {
            const v = on(g, it.f);
            return (
              <motion.div key={it.f} className={`frow ${v ? "on" : ""}`} layout>
                <span><b>{tr(it.name)}</b>{(it.sub || it.pts) && <small>{it.pts ? tr("{n} pts", { n: it.pts }) : ""}{it.pts && it.sub ? " · " : ""}{it.sub ? tr(it.sub) : ""}</small>}</span>
                <Switch on={v} label={tr(it.name)} onChange={() => flip(it.f)} />
              </motion.div>
            );
          })}
        </div>
      ))}
      <h4>{tr("Your projects")}</h4>
      <TopicsEditor />
      {on(g, "ramadan") && (
        <div className="frow on">
          <span><b>{tr("Try Ramadan mode today")}</b><small>{tr("Next Ramadan starts {d}", { d: new Date(nextRamadan(t) + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) })}</small></span>
          <Switch on={!!prefs.ramPreview} label={tr("Try Ramadan mode today")} onChange={() => { setPrefs({ ramPreview: !prefs.ramPreview }); haptic(10); }} />
        </div>
      )}
    </div>
  );
}

/** Background, motion and colour. */
function LookPanel() {
  const { prefs, setPrefs } = useStore();
  const look: Look = { ...LOOK_DEFAULT, ...(prefs.look ?? {}) };
  const set = (p: Partial<Look>) => setPrefs({ look: { ...look, ...p } });
  return (
    <div className="set-sec">
      <h4>{tr("Colour")}</h4>
      <div className="accents">
        {ACCENTS.map((a) => (
          <motion.button key={a.id || "theme"} type="button" className={`acc ${(look.accent ?? "") === a.id ? "on" : ""}`} aria-pressed={(look.accent ?? "") === a.id}
            style={{ ["--a" as string]: a.light, ["--ad" as string]: a.dark }} onClick={() => { set({ accent: a.id || undefined }); haptic(8); }} {...tap}>
            <i /><span>{tr(a.name)}</span>
          </motion.button>
        ))}
      </div>
    </div>
  );
}

export function SettingsSheet({ open, onClose, start = "goals" }: { open: boolean; onClose: () => void; start?: "goals" | "look" }) {
  const [tab, setTab] = useState<"goals" | "look">(start);
  useEffect(() => { if (open) setTab(start); }, [open, start]);
  return (
    <BottomSheet open={open} onClose={onClose} label="Settings">
      <div className="sheet-body settings-sheet">
        <h3>{tr("Make it yours")}</h3>
        <Segmented ariaLabel={tr("Settings")} value={tab} onSelect={(v) => { setTab(v); haptic(6); }}
          options={[{ value: "goals", label: "Objectives" }, { value: "look", label: "Colour" }]} />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={tab} initial={{ opacity: 0, x: tab === "look" ? 24 : -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: tab === "look" ? -24 : 24 }} transition={{ duration: 0.18 }}>
            {tab === "goals" ? <Objectives /> : <LookPanel />}
          </motion.div>
        </AnimatePresence>
        <div className="sheet-foot"><motion.button className="btn big" onClick={onClose} {...tap}>{tr("Done")}</motion.button></div>
      </div>
    </BottomSheet>
  );
}

export function SettingsIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2.2" /><circle cx="10" cy="17" r="2.2" /></svg>;
}
