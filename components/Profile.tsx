"use client";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { burst, haptic, toast } from "@/lib/fx";
import { tr, type Lang } from "@/lib/i18n";
import { PRESETS } from "@/lib/prayerTimes";
import { useStore } from "@/lib/store";
import { openSettings } from "@/lib/look";
import { TOPICS } from "@/lib/constants";
import { goalPrefs, on, type Feature, type GoalPrefs } from "@/lib/goals";
import { GoogleButton, useAccount } from "./Account";
import { HifzStepper, Stepper, Switch } from "./Settings";
import type { RevPrefs } from "@/lib/murajaa";
import { BottomSheet } from "./Sheets";
import { Segmented, tap } from "./ui";

const LANGS: { value: Lang; label: string; sub: string }[] = [
  { value: "fr", label: "Français", sub: "🇫🇷" },
  { value: "en", label: "English", sub: "🇬🇧" },
];

/* ---------- Profile & language, in the Record tab ---------- */
export function ProfileCard() {
  const { prefs, setPrefs } = useStore();
  const [name, setName] = useState(prefs.name);
  return (
    <motion.section className="card" initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.15 }}>
      <div className="ch"><h2>{tr("Profile & language")}</h2></div>
      <motion.button className="btn ghost big" onClick={() => openSettings("goals")} {...tap}>⚙︎ {tr("Objectives & look")}</motion.button>
      <div className="lab">{tr("Language")}</div>
      <Segmented ariaLabel={tr("Language")} options={LANGS} value={prefs.lang} onSelect={(v) => { setPrefs({ lang: v }); haptic(8); }} />
      <div className="lab">{tr("You are")}</div>
      <Segmented ariaLabel={tr("You are")} value={prefs.gender || undefined}
        options={[{ value: "m", label: "A brother" }, { value: "f", label: "A sister", sub: tr("shows the menstruation excuse") }]}
        onSelect={(v) => { setPrefs({ gender: prefs.gender === v ? "" : (v as "m" | "f") }); haptic(8); }} />
      <div className="settings">
        <label>{tr("Your name")}
          <input className="inp" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => setPrefs({ name: name.trim() })} />
        </label>
        <label>{tr("Birthday (optional)")}
          <input className="inp" type="date" value={prefs.birth} onChange={(e) => setPrefs({ birth: e.target.value })} />
        </label>
      </div>
    </motion.section>
  );
}

/* ---------- Your projects (the chips under "What was productive today?") ---------- */

export function TopicsEditor() {
  const { prefs, setPrefs } = useStore();
  const list = prefs.topics?.length ? prefs.topics : TOPICS;
  const [add, setAdd] = useState("");
  const save = (next: string[]) => setPrefs({ topics: next });
  const push = () => { const t = add.trim().slice(0, 30); if (t && !list.includes(t)) save([...list, t]); setAdd(""); haptic(8); };
  return (
    <div className="topics-ed">
      <div className="row">
        {list.map((t) => (
          <span key={t} className="pill on tchip">{tr(t)}<button type="button" aria-label={tr("Remove")} onClick={() => { save(list.filter((x) => x !== t)); haptic(6); }}>✕</button></span>
        ))}
      </div>
      <div className="tadd">
        <input className="inp" value={add} maxLength={30} placeholder={tr("Add a project, e.g. My shop, Arabic, Law school")} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); push(); } }} />
        <motion.button type="button" className="btn ghost" disabled={!add.trim()} onClick={push} {...tap}>{tr("Add")}</motion.button>
      </div>
    </div>
  );
}

/* ---------- First-run welcome: Google first, then a few quick questions ---------- */

const STEPS = 5;

export function Welcome() {
  const { prefs, setPrefs, sheet } = useStore();
  const acc = useAccount();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [page, setPage] = useState("");
  const [memo, setMemo] = useState(true);
  // Revision (for those memorising) or daily reading (for everyone else).
  const [revPick, setRevPick] = useState<"juz1" | "d10" | "min10" | "k30" | "off">("juz1");
  const [loc, setLoc] = useState(prefs.prayerLoc.id);
  const open = !prefs.welcomed;
  const g = goalPrefs(prefs);
  const setGoals = (p: Partial<GoalPrefs>) => setPrefs({ goals: { ...g, ...p } });
  const flip = (f: Feature) => setGoals({ off: on(g, f) ? [...g.off, f] : g.off.filter((x) => x !== f) });
  // The name comes from Google; you can still change it.
  useEffect(() => { if (acc?.user && !name) setName((acc.user.name || "").split(" ")[0] || ""); }, [acc?.user, name]);
  const next = () => { setStep((s) => Math.min(STEPS - 1, s + 1)); haptic(6); };
  const back = () => { setStep((s) => Math.max(0, s - 1)); haptic(6); };
  const finish = (e: React.MouseEvent) => {
    const p = PRESETS.find((x) => x.id === loc) ?? prefs.prayerLoc;
    const n = parseInt(page, 10);
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    let off = memo ? g.off.filter((x) => x !== "hifz") : [...new Set([...g.off, "hifz", "preview", "tathbit", "music"] as Feature[])];
    off = revPick === "off" ? [...new Set([...off, "juz" as Feature])] : off.filter((x) => x !== "juz");
    const REV: Record<string, RevPrefs> = {
      juz1: { src: "mem", by: "juz", n: 1 }, d10: { src: "mem", by: "days", n: 10 },
      min10: { src: "all", by: "min", n: 10 }, k30: { src: "all", by: "days", n: 30 },
    };
    const rev = REV[revPick] ? { ...REV[revPick], start: key } : g.rev;
    setPrefs({ name: name.trim(), basePage: memo && !isNaN(n) ? Math.max(0, Math.min(604, n)) : 0, baseDate: key, prayerLoc: p, welcomed: true,
      topics: prefs.topics?.length ? prefs.topics : [...TOPICS], goals: { ...g, off, rev } });
    burst(e.clientX, e.clientY, true);
    haptic([15, 30, 15]);
    toast(name.trim() ? tr("Welcome, {name}.", { name: name.trim() }) : tr("Welcome."));
    // Signed in, no sheet yet: Google asks once to let Muhasaba create your Sheet in your Drive.
    if (acc?.user && !sheet.url) setTimeout(() => { location.href = "/api/auth/drive/start"; }, 1400);
  };
  return (
    <BottomSheet open={open} onClose={() => {}} label="Welcome">
      <div className="sheet-body welcome">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" className="wlogo" />
        {step === 0 && (
          <>
            <h3>Bienvenue · Welcome</h3>
            <p className="sheet-msg">Muhasaba — مُحاسبة. {tr("Hold yourself to account each day: salah, Qur'an, productive time and health, in one score.")}</p>
            <div className="lab">Langue · Language</div>
            <Segmented ariaLabel="Language" options={LANGS} value={prefs.lang} onSelect={(v) => { setPrefs({ lang: v }); haptic(8); }} />
            {acc?.user ? (
              <div className="wme">
                {acc.user.picture ? <img src={acc.user.picture} alt="" referrerPolicy="no-referrer" /> : null}
                <span><b>{acc.user.name}</b><small>{acc.user.email}</small></span>
              </div>
            ) : (
              <>
                <p className="sheet-msg">{tr("Sign in with Google so your days are saved and synced, with your own Sheet and journal in your Google Drive.")}</p>
                <GoogleButton onDone={() => setTimeout(next, 600)} />
              </>
            )}
            <motion.button className={`btn big ${acc?.user ? "" : "ghost"}`} onClick={next} {...tap}>{acc?.user ? tr("Continue") : tr("Continue without an account")}</motion.button>
            {!acc?.user && <p className="note center">{tr("Without an account everything stays on this phone. You can sign in later from Record.")}</p>}
          </>
        )}
        {step === 1 && (
          <>
            <h3>{tr("About you")}</h3>
            <div className="lab">{tr("Your first name")}</div>
            <input className="inp big" value={name} maxLength={40} placeholder={tr("Your first name")} onChange={(e) => setName(e.target.value)} />
            <Segmented ariaLabel={tr("You are")} value={prefs.gender || undefined}
              options={[{ value: "m", label: "A brother" }, { value: "f", label: "A sister" }]}
              onSelect={(v) => { setPrefs({ gender: v as "m" | "f" }); haptic(8); }} />
            <div className="lab">{tr("Birthday (optional)")}</div>
            <input className="inp" type="date" value={prefs.birth} onChange={(e) => setPrefs({ birth: e.target.value })} />
            <div className="lab">{tr("Where do you pray?")}</div>
            <div className="locgrid">
              {PRESETS.map((p) => (
                <motion.button key={p.id} className={`loccity ${loc === p.id ? "on" : ""}`} onClick={() => setLoc(p.id)} {...tap}><b>{p.label}</b></motion.button>
              ))}
            </div>
            <p className="sheet-msg">{tr("You can use your exact location and your mosque's times later from the Salah card.")}</p>
          </>
        )}
        {step === 2 && (
          <>
            <h3>{tr("Are you memorising the Qur'an?")}</h3>
            <Segmented ariaLabel={tr("Memorising")} value={memo ? "y" : "n"} options={[{ value: "y", label: "Yes" }, { value: "n", label: "Not now" }]}
              onSelect={(v) => { setMemo(v === "y"); setRevPick(v === "y" ? "juz1" : "min10"); haptic(8); }} />
            {memo && (
              <>
                <div className="lab">{tr("Last page you have memorised (1–604)")}</div>
                <input className="inp big num" type="number" inputMode="numeric" min={0} max={604} value={page} placeholder="0" onChange={(e) => setPage(e.target.value)} />
                <div className="sgoal"><div><b>{tr("Memorise each day")}</b><small>{tr("From 3 lines to 10 pages. You can plan a change later.")}</small></div>
                  <HifzStepper value={g.pages} onChange={(n) => setGoals({ pages: n })} /></div>
              </>
            )}
            <div className="lab">{memo ? tr("Revision (murājaʿa)") : tr("Reading the Qur'an")}</div>
            <Segmented ariaLabel={memo ? tr("Revision (murājaʿa)") : tr("Reading the Qur'an")} value={revPick} onSelect={(v) => { setRevPick(v); haptic(8); }}
              options={memo
                ? [{ value: "juz1", label: "1 juz a day" }, { value: "d10", label: "All of it every 10 days" }, { value: "off", label: "Not now" }]
                : [{ value: "min10", label: "10 min a day" }, { value: "k30", label: "Whole Qur'an in 30 days" }, { value: "off", label: "Not now" }]} />
            <p className="sheet-msg">{tr("Every amount and pace can be changed in the settings.")}</p>
          </>
        )}
        {step === 3 && (
          <>
            <h3>{tr("What do you want to track?")}</h3>
            <p className="sheet-msg">{tr("Salah is always counted. Switch off what isn't for you: the score adapts.")}</p>
            {([["work", "Productive time", "Work, studies, learning the dīn"], ["walk", "Steps", "Daily walking"], ["workout", "Home workout", "A few minutes a day"], ["checkin", "Evening check-in", "Sleep, phone, energy, mood"], ["dhikr", "Dhikr counter", ""]] as [Feature, string, string][]).map(([f, n, sub]) => (
              <div key={f} className={`frow ${on(g, f) ? "on" : ""}`}>
                <span><b>{tr(n)}</b>{sub && <small>{tr(sub)}</small>}</span>
                <Switch on={on(g, f)} label={tr(n)} onChange={() => { flip(f); haptic(8); }} />
              </div>
            ))}
            {on(g, "walk") && <div className="sgoal"><div><b>{tr("Steps")}</b><small>{tr("Daily minimum")}</small></div><Stepper value={g.steps} min={1000} max={30000} step={500} onChange={(n) => setGoals({ steps: n })} /></div>}
            {on(g, "work") && <div className="sgoal"><div><b>{tr("Productive hours")}</b><small>{tr("For the full 20")}</small></div><Stepper value={g.hours} min={0.5} max={12} step={0.5} unit="h" fmt={(n) => String(n)} onChange={(n) => setGoals({ hours: n })} /></div>}
          </>
        )}
        {step === 4 && (
          <>
            <h3>{tr("Your projects")}</h3>
            <p className="sheet-msg">{tr("What you spend your productive time on. You tick them each day; change them any time in the settings.")}</p>
            <TopicsEditor />
            {acc?.user && !sheet.url && <p className="note">{tr("Next, Google asks once to let Muhasaba create your Sheet and journal in your Google Drive.")}</p>}
          </>
        )}
        {step > 0 && (
          <div className="sheet-actions">
            <motion.button className="btn ghost big" onClick={back} {...tap}>{tr("Back")}</motion.button>
            {step < STEPS - 1
              ? <motion.button className="btn big" onClick={next} {...tap}>{tr("Continue")}</motion.button>
              : <motion.button className="btn big" onClick={finish} {...tap}>{tr("Start")}</motion.button>}
          </div>
        )}
        <div className="dots" aria-hidden="true">{Array.from({ length: STEPS }, (_, i) => <i key={i} className={i === step ? "on" : ""} />)}</div>
      </div>
    </BottomSheet>
  );
}
