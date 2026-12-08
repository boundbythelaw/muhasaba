"use client";
import { loc, tr } from "@/lib/i18n";
import { AnimatePresence, motion } from "framer-motion";
import { MUSHAF_PAGES } from "@/lib/constants";
import { addDays, parseKey, todayKey } from "@/lib/dates";
import { haptic, toast } from "@/lib/fx";
import { juzFill, juzOf, juzRange, overallDiff, pageDiffs, pagesBefore, portion } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { useFeat } from "@/lib/useFeat";
import { goalPrefs, LINES, on } from "@/lib/goals";
import type { Difficulty, QuranLog } from "@/lib/types";
import TimerBar from "./TimerBar";
import { HifzTestRow } from "./HifzTest";
import { useJuzStory } from "./Stories";
import Tadabbur from "./Tadabbur";
import { CardShell, CheckRow, Pill, Segmented, tap } from "./ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { revPlan, revPrefs, sameRange, type RevItem } from "@/lib/murajaa";
import { openSettings } from "@/lib/look";
import { shortDate } from "@/lib/dates";
import { AnimatedNumber, Disclose } from "./ui";
import { BottomSheet } from "./Sheets";
import { burst } from "@/lib/fx";

export default function QuranCard() {
  const { day, days, prefs, cur, scores, update, timers, setTimers } = useStore();
  const feat = useFeat();
  const q = day.quran;
  const po = portion(days, prefs, cur);
  const N = po.n;
  const remain = MUSHAF_PAGES - po.done;
  const finish = parseKey(cur);
  finish.setDate(finish.getDate() + Math.ceil(remain / N));
  // Points shown on each row: a part's share of the 30, scaled like the day's total.
  const g = day.g ?? { off: goalPrefs(prefs).off };
  const partsMax = (on(g, "hifz") ? 15 : 0) + (on(g, "preview") ? 5 : 0) + (on(g, "juz") ? 5 : 0) + (on(g, "mulk") ? 5 : 0) || 30;
  const outOf = Object.values(scores.max).reduce((a, b) => a + b, 0) || 100;
  const pts = (x: number) => Math.round(((x * 30) / partsMax) * (100 / outOf) * 10) / 10;
  // A goal under a page is counted in lines: the steps below move by that many lines.
  const unit = N < 1 ? N : 1;
  const eq = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const lines = (x: number) => Math.round(x * LINES);
  const memSeg = q.mem === 0 ? 0 : eq(q.mem, N) ? 2 : q.mem < N ? 1 : 3;
  const memOpts = [
    { value: 0, label: "Not yet" },
    ...(N >= 2 ? [{ value: 1, label: N === 2 ? "1 page" : tr("Some"), sub: N === 2 ? `+${pts(7)}` : undefined }] : []),
    { value: 2, label: N < 1 ? tr("{n} lines", { n: lines(N) }) : N === 1 ? "1 page" : N === 2 ? "Both pages" : tr("All {n}", { n: N }), sub: `+${pts(15)}`, tone: "top" as const },
    { value: 3, label: N < 1 ? tr("More") : `${N + 1}+`, sub: N < 1 ? tr("+{n} lines", { n: lines(N) }) : "more", tone: "top" as const },
  ];
  const setSeg = (v: number) => (d: QuranLog) => {
    d.mem = v === 0 ? 0 : v === 1 ? (d.mem > 0 && d.mem < N ? d.mem : Math.max(1, Math.floor(N / 2))) : v === 2 ? N : Math.max(N + unit, d.mem);
  };
  const stepper = (q.mem > N + 1e-6) || (N >= 3 && q.mem > 0 && q.mem < N);
  const isToday = cur === todayKey();
  const running = timers.hifz?.day === cur ? timers.hifz : null;
  const curJuz = juzOf(po.from);
  const toggle = (f: keyof Pick<QuranLog, "preview" | "juz" | "mulkSubh" | "mulkMaghrib">) => (e: React.MouseEvent) =>
    update((d) => { d.quran[f] = !d.quran[f]; }, e);

  // After pages are logged today: how did each new page feel, and (first time) music the day before?
  const [ask, setAsk] = useState<null | "music" | "pages">(null);
  const prevMem = useRef(q.mem);
  const juzStory = useJuzStory();
  useEffect(() => {
    const was = prevMem.current;
    const grew = q.mem > was;
    prevMem.current = q.mem;
    if (!grew || cur !== todayKey()) return;
    // A juz finished with these pages: celebrate it full-screen.
    for (let j = 1; j <= 30; j++) {
      const end = juzRange(j)[1];
      if (po.done + was < end && po.done + q.mem >= end) { setTimeout(() => juzStory.show(j, po.done + q.mem), 400); return; }
    }
    const unrated = pageDiffs(q).some((x) => !x);
    if (q.music == null && feat("music")) setTimeout(() => setAsk("music"), 700);
    else if (unrated) setTimeout(() => setAsk("pages"), 700);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.mem, cur]);
  const setMusic = (v: 0 | 1 | 2) => update((d) => { d.quran.music = v; }, null, true, { noConfirm: true });
  const setPageDiff = (i: number, v: Difficulty) => update((d) => {
    const cur2 = pageDiffs(d.quran);
    cur2[i] = cur2[i] === v ? null : v;
    d.quran.diffs = cur2;
    d.quran.diff = overallDiff(cur2);
  }, null, true, { noConfirm: true });
  const pages = Array.from({ length: Math.ceil(q.mem - 1e-9) }, (_, i) => po.from + i);
  const feel = pageDiffs(q);

  return (
    <>{juzStory.host}
    <CardShell id="sec-q" title={tr("Qur'an")} ar="القرآن" value={scores.q} max={scores.max.q || 30} done={scores.max.q > 0 && scores.q >= scores.max.q - 0.01} summary={tr("{x} memorised, revision done, Al-Mulk twice", { x: po.label })}>

      {feat("hifz") && <>
      <div className="portion">
        <div>
          <div className="lab">{tr("Today's ḥifẓ")}</div>
          <motion.div key={po.label} className={`big num ${po.lines ? "lines" : ""}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>{po.label}</motion.div>
          <div className="meta">{tr("Juz {j} · {n} pages memorised before today", { j: curJuz, n: Math.round(po.done * 10) / 10 })}</div>
        </div>
        <div className="ar">حفظ</div>
      </div>

      {(isToday || running) && (
        <Disclose label={running ? tr("⏱ Timer running") : tr("⏱ Time your ḥifẓ")} open={!!running}>
        <TimerBar
          start={running?.start ?? null}
          idleText="Time your memorisation. It fills in the minutes for you."
          runText={N === 2 ? tr("Memorising… tap Done when both pages are solid.") : tr("Memorising… tap Done when your pages are solid.")}
          startLabel="Start" stopLabel="Done"
          onStart={() => { setTimers((t) => ({ ...t, hifz: { day: cur, start: Date.now() } })); haptic(15); toast(tr("Bismillāh. Timer running.")); }}
          onStop={(e) => {
            const start = timers.hifz?.start ?? Date.now();
            const m = Math.max(1, Math.round((Date.now() - start) / 60000));
            setTimers((t) => { delete t.hifz; return t; });
            update((d) => { d.quran.minutes = (d.quran.minutes ?? 0) + m; if (!d.quran.mem) d.quran.mem = N; }, e, false, { noConfirm: true });
            toast(N === 2 ? tr("{m} min logged. Switch to 1 page if you only got one.", { m }) : tr("{m} min logged.", { m }));
          }}
        />
        </Disclose>
      )}

      <div className="lab">{tr("Memorised today?")}</div>
      <Segmented ariaLabel={tr("Pages memorised")} value={memSeg} options={memOpts}
        onSelect={(v, e) => update((d) => setSeg(v)(d.quran), e)} />
      <AnimatePresence initial={false}>
        {stepper && (
          <motion.div className="morepages" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            <motion.button className="sb" aria-label={tr("One page fewer")} {...tap} onClick={(e) => update((d) => { d.quran.mem = Math.max(unit, Math.round((d.quran.mem - unit) * LINES) / LINES); }, e)}>−</motion.button>
            <div className="mp-val">{N < 1
              ? <><b className="num">{lines(q.mem)}</b> <span>{tr("lines today")}</span></>
              : <><b className="num">{q.mem}</b> <span>{tr("pages today")}</span>{q.mem < N && <small className="num"> / {N}</small>}</>}</div>
            <motion.button className="sb" aria-label={tr("One page more")} {...tap} onClick={(e) => update((d) => { d.quran.mem = Math.min(40, Math.round((d.quran.mem + unit) * LINES) / LINES); }, e)}>+</motion.button>
            {q.mem > N + 1e-6 && <p className="note">{tr("Mā shāʾ Allāh. Tomorrow starts at page {p}.", { p: Math.min(Math.floor(po.done + q.mem + 1e-6) + 1, 604) })}</p>}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {(q.mem > 0 || q.minutes) && (
          <motion.div className="detail" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            <div className="lab">{tr("How long did it take?")}</div>
            <div className="row">
              {[15, 30, 45, 60, 90].map((m) => (
                <Pill key={m} on={q.minutes === m} onClick={(e) => update((d) => { d.quran.minutes = d.quran.minutes === m ? null : m; }, e, true)}>{m}m</Pill>
              ))}
              <MinutesInput value={q.minutes} onCommit={(n) => update((d) => { d.quran.minutes = n; }, null, true)} />
            </div>
            {q.mem > 0 && <>
              <div className="lab">{q.mem === 1 ? tr("How did the page feel?") : tr("How did each page feel?")}</div>
              <PageFeel pages={pages} feel={feel} onPick={(i, v) => { haptic(8); void setPageDiff(i, v); }} />
            </>}
          </motion.div>
        )}
      </AnimatePresence>

      </>}
      {feat("hifz") && <HifzTestRow />}
      {feat("tadabbur") && <Tadabbur />}
      {(feat("preview") || feat("juz")) && <div className="checks">
        {feat("preview") && <CheckRow on={q.preview} title={tr("Previewed tomorrow's pages")} sub={po.previewLabel} points={pts(5)} onToggle={toggle("preview")} />}
        {feat("juz") && <MurajaaRow pts={pts(5)} />}
      </div>}
      {feat("tathbit") && <TathbitPanel />}
      {feat("mulk") && <div className="checks">
        <CheckRow on={q.mulkSubh} title={tr("Sūrat al-Mulk after Subh")} points={pts(2.5)} onToggle={toggle("mulkSubh")} />
        <CheckRow on={q.mulkMaghrib} title={tr("Sūrat al-Mulk after Maghrib")} points={pts(2.5)} onToggle={toggle("mulkMaghrib")} />
      </div>}

      {q.mem > 0 && feat("music") && (
        <button className="musicrow" onClick={() => setAsk("music")}>
          🎧 {tr("Music the day before")}: <b>{q.music == null ? tr("not answered") : tr(["None", "A little", "Yes"][q.music])}</b>
        </button>
      )}
      <BottomSheet open={ask === "pages"} onClose={() => setAsk(null)} label={tr("Pages")}>
        <div className="sheet-body">
          <h3>{q.mem === 1 ? tr("How was the page?") : tr("How was each page?")}</h3>
          <p className="sheet-msg">{tr("Rate every page on its own: your Insights will show which kind of pages take you longer.")}</p>
          <PageFeel pages={pages} feel={feel} big onPick={(i, v) => {
            haptic(8);
            void setPageDiff(i, v).then(() => {
              const next = pageDiffs({ ...q, diffs: feel.map((x, k) => (k === i ? v : x)) });
              if (next.every(Boolean)) setTimeout(() => setAsk(null), 350);
            });
          }} />
          <div className="sheet-foot">
            <motion.button className="btn big" {...tap} onClick={() => setAsk(null)}>{tr("Done")}</motion.button>
          </div>
        </div>
      </BottomSheet>
      <BottomSheet open={ask === "music"} onClose={() => setAsk(null)} label={tr("Music")}>
        <div className="sheet-body">
          <h3>{tr("Did you listen to music yesterday?")}</h3>
          <p className="sheet-msg">{tr("Your Insights will compare how long a page takes after days with and without music.")}</p>
          <div className="musicopts">
            {([[0, "🚫", "None"], [1, "🎵", "A little"], [2, "🎧", "Yes"]] as const).map(([v, ic, l]) => (
              <motion.button key={v} {...tap} className={`focusopt ${q.music === v ? "on" : ""}`} onClick={() => { void setMusic(v).then(() => { haptic(10); setAsk(pageDiffs(q).some((x) => !x) ? "pages" : null); if (v === 0) toast(tr("Al-ḥamdu lillāh. Keep guarding your heart for the Qur'an.")); }); }}>
                <span>{ic}</span><b>{tr(l)}</b>
              </motion.button>
            ))}
          </div>
        </div>
      </BottomSheet>

      <Disclose label={`${tr("Your Mushaf")} · ${po.done}/${MUSHAF_PAGES} · ${((po.done / MUSHAF_PAGES) * 100).toFixed(1)}%`}>
      <div className="juz">
        {Array.from({ length: 30 }, (_, i) => {
          const j = i + 1, f = juzFill(j, po.done);
          return (
            <motion.button key={j} className={`${f >= 1 ? "full" : ""} ${j === curJuz && f < 1 ? "cur" : ""}`} aria-label={`Juz ${j}`}
              whileTap={{ scale: 0.85 }} whileHover={{ y: -2 }}
              onClick={() => {
                const [a, b] = juzRange(j);
                const doneAfter = pagesBefore(days, prefs, addDays(cur, 1));
                haptic(5);
                toast(tr("Juz {j} · pages {a}–{b} · {p}% memorised", { j, a, b, p: Math.round(juzFill(j, doneAfter) * 100) }));
              }}>
              <motion.div className="f" initial={{ height: 0 }} animate={{ height: `${f * 100}%` }} transition={{ delay: i * 0.015, type: "spring", stiffness: 120, damping: 20 }} />
              <span>{j}</span>
            </motion.button>
          );
        })}
      </div>
      <p className="note">
        {remain > 0
          ? <>{N < 1 ? tr("At {n} lines a day you'll complete the Mushaf around", { n: lines(N) }) : tr("At {n} pages a day you'll complete the Mushaf around", { n: N })} <b>{finish.toLocaleDateString(loc(), { month: "long", year: "numeric" })}</b>{tr(", in shāʾ Allāh.")}</>
          : tr("Mushaf complete. Al-ḥamdu lillāh.")}
      </p>
      </Disclose>
    </CardShell>
    </>
  );
}

/** Tathbīt page for a day: continue yesterday's page until it's done 10 + 10, then the next one. Baqarah starts on page 2. */
function suggestTathbit(days: Record<string, import("@/lib/types").DayLog>, date: string) {
  for (const k of Object.keys(days).sort().reverse()) {
    if (k >= date) continue;
    const t = days[k].tathbit;
    if (t?.page) return t.mem >= 10 && t.read >= 10 ? t.page + 1 : t.page;
  }
  return 2;
}

/**
 * Tathbīt (re-memorisation): one page a day, 10 times from memory and 10 times reading.
 * Two big tap counters with rings; finishing both moves tomorrow to the next page. Bonus ✦ up to +5.
 */
function TathbitPanel() {
  const { day, days, cur, update } = useStore();
  const t = day.tathbit;
  const page = t.page ?? suggestTathbit(days, cur);
  const done = t.mem >= 10 && t.read >= 10;
  const bump = (k: "mem" | "read", by: number, e?: React.MouseEvent) => update((d) => {
    d.tathbit.page = d.tathbit.page ?? page;
    d.tathbit[k] = Math.max(0, Math.min(10, d.tathbit[k] + by));
  }, e ?? null, true, { noConfirm: true }).then((ok) => {
    if (!ok) return;
    haptic(by > 0 ? 12 : 5);
    const after = { ...t, [k]: Math.max(0, Math.min(10, t[k] + by)) };
    if (by > 0 && after[k] === 10) toast(k === "mem" ? tr("10× from memory. Now read it 10×.") : tr("10× read."));
    if (!done && after.mem >= 10 && after.read >= 10 && e) { burst(e.clientX, e.clientY); toast(tr("Page {p} re-memorised. Tomorrow: page {n}, in shāʾ Allāh.", { p: page, n: page + 1 })); }
  });
  const setPage = (p: number) => update((d) => { d.tathbit.page = Math.max(1, Math.min(604, p)); d.tathbit.mem = 0; d.tathbit.read = 0; }, null, true);
  return (
    <div className={`tathbit ${done ? "done" : ""}`}>
      <div className="ch">
        <div className="tb-title"><b>{tr("Tathbīt")}</b> <span className="ar">تثبيت</span><small>{tr("re-memorising")}</small></div>
        <div className="tb-page">
          <button aria-label={tr("Previous page")} onClick={() => setPage(page - 1)}>‹</button>
          <b className="num">{tr("Page {p}", { p: page })}</b>
          <button aria-label={tr("Next page")} onClick={() => setPage(page + 1)}>›</button>
        </div>
      </div>
      <div className="tb-counters">
        {(["mem", "read"] as const).map((k) => {
          const n = t.page ? t[k] : 0;
          const pct = n / 10;
          return (
            <div className="tb-c" key={k}>
              <motion.button className={`tb-ring ${n >= 10 ? "full" : ""}`} whileTap={{ scale: 0.9 }} onClick={(e) => bump(k, 1, e)} aria-label={k === "mem" ? tr("Memorised once more") : tr("Read once more")}>
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle cx="50" cy="50" r="44" className="tb-bg" />
                  <motion.circle cx="50" cy="50" r="44" className="tb-fg" initial={false} animate={{ pathLength: pct }} transition={{ type: "spring", stiffness: 160, damping: 20 }} style={{ rotate: -90, transformOrigin: "50% 50%" }} />
                </svg>
                <span className="num"><AnimatedNumber value={n} /><small>/10</small></span>
              </motion.button>
              <span className="tb-lab">{k === "mem" ? tr("From memory") : tr("Reading")}</span>
              <button className="tb-minus" onClick={() => bump(k, -1)} disabled={!n} aria-label={tr("Undo one")}>−1</button>
            </div>
          );
        })}
      </div>
      <p className="note">{done ? tr("Done for today. Bārak Allāhu fīk. ✦ +5") : tr("Tap a circle each time. 10 + 10 = ✦ +5 bonus.")}</p>
    </div>
  );
}

/**
 * Murājaʿa (or plain reading), following the settings: everything memorised once every N days (the heavier days
 * first), N juz or pages a day carrying on from the last day, or N minutes a day. Each portion is ticked on its own;
 * all of them = the full +5, some of them = their share.
 */
function MurajaaRow({ pts = 5 }: { pts?: number }) {
  const { day, days, prefs, cur, update } = useStore();
  const plan = useMemo(() => revPlan(days, prefs, cur), [days, prefs, cur]);
  const r = revPrefs(prefs);
  const [pick, setPick] = useState(false);
  const q = day.quran;
  const reading = r.src === "all";
  const name = reading ? tr("Reading") : tr("Murājaʿa");
  const edit = <button className="linkbtn" onClick={() => openSettings("goals")}>{tr("Change your plan")}</button>;

  if (plan.kind === "min" || plan.kind === "empty") {
    const sub = plan.kind === "min"
      ? (reading ? tr("Anywhere in the Mushaf") : tr("From what you've memorised"))
      : tr("Nothing memorised yet. You can read the whole Qur'an instead in your plan.");
    return (
      <div className="murajaa2">
        <CheckRow on={q.juz} title={plan.kind === "min" ? `${name} · ${tr("{n} min", { n: plan.min! })}` : name} sub={sub} points={pts}
          onToggle={(e) => update((d) => { d.quran.juz = !d.quran.juz; delete d.quran.revPart; }, e)} />
        {edit}
      </div>
    );
  }

  const isDone = (it: RevItem) => day.rev.some((x) => sameRange(x, it));
  const each = Math.round((pts / plan.items.length) * 10) / 10;
  const toggle = (it: RevItem, e: React.MouseEvent) => update((d) => {
    const had = d.rev.some((x) => sameRange(x, it));
    d.rev = had ? d.rev.filter((x) => !sameRange(x, it)) : [...d.rev, { from: it.from, to: it.to }];
    const doneItems = plan.items.filter((x) => d.rev.some((y) => sameRange(x, y)));
    d.quran.juz = doneItems.length === plan.items.length;
    if (doneItems.length && !d.quran.juz) d.quran.revPart = doneItems.length / plan.items.length; else delete d.quran.revPart;
    // Where tomorrow carries on from: the last portion ticked, in reading order.
    const last = doneItems[doneItems.length - 1];
    if (last) { d.quran.revEnd = last.to; if (last.juz) d.quran.revJuz = last.juz; } else { delete d.quran.revEnd; delete d.quran.revJuz; }
  }, e);
  const pickJuz = (j: number, e: React.MouseEvent) => update((d) => {
    d.quran.revStart = j; d.rev = []; d.quran.juz = false; delete d.quran.revPart; delete d.quran.revEnd; delete d.quran.revJuz;
  }, e);

  const c = plan.cycle;
  const lastJuzOf = juzOf(plan.scope);
  const head = c
    ? tr("{w} · day {d} of {n}", { w: name, d: c.day, n: c.of })
    : r.by === "juz" ? tr("{w} · {n} juz a day", { w: name, n: r.n }) : tr("{w} · {n} pages a day", { w: name, n: r.n });

  return (
    <div className="murajaa2">
      <div className="rev-head">
        <b>{head}</b>
        {c && (
          <div className="cyc" aria-hidden="true">
            {Array.from({ length: c.of }, (_, i) => {
              const k = addDays(c.start, i), dq = days[k]?.quran;
              const st = dq?.juz ? "full" : dq?.revPart ? "part" : "";
              return <i key={k} className={`${st} ${k === cur ? "now" : ""}`} />;
            })}
          </div>
        )}
      </div>
      {plan.items.map((it) => {
        const [a, b] = it.juz ? juzRange(it.juz) : [0, 0];
        const whole = !!it.juz && it.from === a && (it.to === b || !!it.partial);
        const title = whole ? tr("Juz {j}", { j: it.juz! }) : it.from === it.to ? tr("Juz {j} · page {p}", { j: it.juz!, p: it.from }) : tr("Juz {j} · pages {a}–{b}", { j: it.juz!, a: it.from, b: it.to });
        const sub = whole
          ? `${it.surahs?.[0] ?? ""}${it.partial ? "" : ` → ${it.surahs?.[1] ?? ""}`} · ${tr("pages {a}–{b}", { a: it.from, b: it.to })}${it.partial ? ` (${tr("memorised part")})` : ""}`
          : it.surahs?.[0];
        return <CheckRow key={`${it.from}-${it.to}`} on={isDone(it)} title={title} sub={sub} points={each} onToggle={(e) => toggle(it, e)} />;
      })}
      {c && (
        <p className="note">{reading
          ? tr("The whole Qur'an in {n} days. Next khatm starts {d}.", { n: c.of, d: shortDate(c.next) })
          : tr("Everything you've memorised (juz 1–{j}) every {n} days, the longer days first. Next round starts {d}.", { j: lastJuzOf, n: c.of, d: shortDate(c.next) })}</p>
      )}
      <div className="rev-links">
        {r.by === "juz" && plan.lastJuz && plan.lastJuz > 1 && (
          <button className="linkbtn" onClick={() => setPick((x) => !x)}>{pick ? tr("Close") : tr("Start from a different juz?")}</button>
        )}
        {edit}
      </div>
      <AnimatePresence initial={false}>
        {pick && plan.lastJuz && (
          <motion.div className="juzpick" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            {Array.from({ length: plan.lastJuz }, (_, i) => i + 1).map((j) => (
              <motion.button key={j} {...tap} className={j === plan.juz ? "on" : ""} onClick={(e) => { void pickJuz(j, e); setPick(false); haptic(8); }}>{j}</motion.button>
            ))}
            <p className="note">{tr("Tomorrow continues from where you stop. Your round: juz 1 to {n}, then again.", { n: plan.lastJuz })}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Typed minutes are saved when you leave the box, so the change popup never interrupts typing. */
function MinutesInput({ value, onCommit }: { value: number | null; onCommit: (n: number | null) => void }) {
  const [v, setV] = useState(value == null ? "" : String(value));
  useEffect(() => setV(value == null ? "" : String(value)), [value]);
  const commit = () => {
    const n = parseInt(v, 10);
    const next = isNaN(n) ? null : Math.max(0, n);
    if (next !== value) onCommit(next);
  };
  return (
    <input className="inp" type="number" inputMode="numeric" min={0} placeholder={tr("min")} aria-label={tr("Minutes")} value={v}
      onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

const FEEL: { value: Difficulty; label: string; sub: string }[] = [
  { value: "easy", label: "Easy", sub: "Smooth" },
  { value: "normal", label: "Normal", sub: "Steady" },
  { value: "hard", label: "Hard", sub: "Fought for it" },
];

/** One row per page memorised today, each with its own Easy / Normal / Hard. */
function PageFeel({ pages, feel, onPick, big }: { pages: number[]; feel: (Difficulty | null)[]; onPick: (i: number, v: Difficulty) => void; big?: boolean }) {
  return (
    <div className={`pagefeel ${big ? "big" : ""}`}>
      {pages.map((p, i) => (
        <div className="pf-row" key={p}>
          <span className="pf-page num">{tr("Page {p}", { p })}</span>
          <Segmented<Difficulty> ariaLabel={tr("Page {p}", { p })} value={feel[i]}
            options={big ? FEEL : FEEL.map((f) => ({ value: f.value, label: f.label }))} onSelect={(v) => onPick(i, v)} />
        </div>
      ))}
    </div>
  );
}
