"use client";
import { motion } from "framer-motion";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, cloudState, resetCloudState, syncRound, type CloudUser } from "@/lib/cloud";
import { haptic, toast } from "@/lib/fx";
import { getLang, tr } from "@/lib/i18n";
import { normalizeDay } from "@/lib/scoring";
import { useStore } from "@/lib/store";
import { isScriptUrl } from "@/lib/sheetSync";
import { tap } from "./ui";

/* ---------- Google Identity Services ---------- */

interface Gis { accounts: { id: { initialize(o: object): void; renderButton(el: HTMLElement, o: object): void; disableAutoSelect(): void } } }
declare global { interface Window { google?: Gis } }

let gisLoad: Promise<Gis> | null = null;
function loadGis(): Promise<Gis> {
  return (gisLoad ??= new Promise((ok, fail) => {
    if (window.google?.accounts) return ok(window.google);
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => (window.google ? ok(window.google) : fail(new Error("Google didn't load")));
    s.onerror = () => { gisLoad = null; fail(new Error("Google didn't load")); };
    document.head.appendChild(s);
  }));
}

/* ---------- account + sync, for the whole app ---------- */

type Status = "idle" | "syncing" | "ok" | "error" | "offline";
interface AccountValue { user: CloudUser | null; checked: boolean; status: Status; lastAt: number; error: string; syncNow: () => void; signedIn: (u: CloudUser) => void; signOut: () => Promise<void>; deleteCloud: () => Promise<boolean> }
const Ctx = createContext<AccountValue | null>(null);
export const useAccount = () => useContext(Ctx);
const USER_KEY = "muhasaba-user";

export function AccountProvider({ children }: { children: ReactNode }) {
  const { hydrated, days, prefs, applyRemote, sheet } = useStore();
  const sheetRef = useRef(sheet.url);
  sheetRef.current = sheet.url;
  const fresh = useRef(false);
  const [user, setUser] = useState<CloudUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [lastAt, setLastAt] = useState(0);
  const [error, setError] = useState("");
  const daysRef = useRef(days), prefsRef = useRef(prefs);
  daysRef.current = days; prefsRef.current = prefs;
  const running = useRef(false), again = useRef(false);

  // Who's signed in (remembered for offline starts, then checked with the server).
  useEffect(() => {
    try { const u = JSON.parse(localStorage.getItem(USER_KEY) || "null"); if (u?.id) setUser(u); } catch { /* ignore */ }
    setLastAt(cloudState().at);
    void api<{ user: CloudUser }>("/api/me").then((r) => {
      if (r.ok && r.user) { setUser(r.user); try { localStorage.setItem(USER_KEY, JSON.stringify(r.user)); } catch { /* ignore */ } }
      else if (r.status === 401) { setUser(null); try { localStorage.removeItem(USER_KEY); } catch { /* ignore */ } }
      setChecked(true);
    });
  }, []);

  const run = useCallback(async () => {
    if (!user || !hydrated) return;
    if (running.current) { again.current = true; return; }
    running.current = true;
    setStatus("syncing");
    try {
      const r = await syncRound(daysRef.current, prefsRef.current, normalizeDay);
      if (!r.ok) {
        if (r.error === "signed out") { setUser(null); try { localStorage.removeItem(USER_KEY); } catch { /* ignore */ } }
        setStatus(r.error === "offline" ? "offline" : "error");
        setError(r.error ?? "");
      } else {
        applyRemote(r.patch, r.prefs);
        setStatus("ok"); setError(""); setLastAt(Date.now());
        // Just signed in on a device with no sheet: set up the Sheet in your Drive straight away.
        if (fresh.current) {
          fresh.current = false;
          // During the first-run welcome, the welcome itself asks at the end.
          if (!sheetRef.current && prefsRef.current.welcomed && (r.prefs?.welcomed ?? true)) {
            const st = await api<{ connected: boolean }>("/api/drive/status");
            if (st.ok && !st.connected) { toast(tr("Now allow Muhasaba to create your Sheet in your Google Drive…")); setTimeout(() => { location.href = "/api/auth/drive/start"; }, 1200); }
          }
        }
        if (r.pulled && r.pushed === 0) { /* quiet */ }
      }
    } finally {
      running.current = false;
      if (again.current) { again.current = false; setTimeout(() => void run(), 500); }
    }
  }, [user, hydrated, applyRemote]);

  // Sync soon after any change, when the app comes back, and every minute while open.
  useEffect(() => { if (!user) return; const t = setTimeout(() => void run(), 2500); return () => clearTimeout(t); }, [days, prefs, user, run]);
  useEffect(() => {
    if (!user) return;
    const v = () => { if (document.visibilityState === "visible") void run(); };
    document.addEventListener("visibilitychange", v);
    addEventListener("online", v);
    const t = setInterval(v, 60_000);
    return () => { document.removeEventListener("visibilitychange", v); removeEventListener("online", v); clearInterval(t); };
  }, [user, run]);

  const signedIn = useCallback((u: CloudUser) => {
    resetCloudState();
    fresh.current = true;
    setUser(u);
    try { localStorage.setItem(USER_KEY, JSON.stringify(u)); } catch { /* ignore */ }
  }, []);
  const signOut = useCallback(async () => {
    await api("/api/auth/logout", {});
    try { window.google?.accounts.id.disableAutoSelect(); } catch { /* ignore */ }
    resetCloudState();
    setUser(null); setStatus("idle");
    try { localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
  }, []);
  const deleteCloud = useCallback(async () => {
    const r = await api("/api/account", {}, "DELETE");
    if (r.ok) { resetCloudState(); setUser(null); try { localStorage.removeItem(USER_KEY); } catch { /* ignore */ } }
    return r.ok;
  }, []);

  return <Ctx.Provider value={{ user, checked, status, lastAt, error, syncNow: () => void run(), signedIn, signOut, deleteCloud }}>{children}</Ctx.Provider>;
}

/* ---------- the button ---------- */

export function GoogleButton({ onDone }: { onDone?: () => void }) {
  const acc = useAccount();
  const ref = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      const cfg = await api<{ clientId: string }>("/api/config");
      if (!cfg.ok || !cfg.clientId) { if (live) setErr(tr("Google sign-in isn't ready on the server yet.")); return; }
      const g = await loadGis();
      if (!live || !ref.current) return;
      g.accounts.id.initialize({
        client_id: cfg.clientId, ux_mode: "popup", use_fedcm_for_button: true, itp_support: true,
        callback: async (resp: { credential: string }) => {
          setBusy(true); setErr("");
          const r = await api<{ user: CloudUser }>("/api/auth/google", { credential: resp.credential });
          setBusy(false);
          if (r.ok && r.user) { acc?.signedIn(r.user); haptic([10, 30, 10]); toast(tr("Signed in. Syncing your days…")); onDone?.(); }
          else setErr(r.error ?? tr("Sign-in failed."));
        },
      });
      const dark = document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
      g.accounts.id.renderButton(ref.current, { theme: dark ? "filled_black" : "outline", size: "large", shape: "pill", text: "continue_with", logo_alignment: "left", locale: getLang(), width: Math.min(360, ref.current.offsetWidth || 320) });
    })().catch((e) => live && setErr(String(e.message || e)));
    return () => { live = false; };
  }, [acc, onDone]);
  return (
    <div className="gbtn">
      <div ref={ref} className="gbtn-slot" />
      {busy && <p className="note center">{tr("Signing in…")}</p>}
      {err && <p className="ht-err">{err}</p>}
    </div>
  );
}

/* ---------- your own Sheet + Docs in your Drive ---------- */

const CLOUD_URL = "/api/gs";
interface DriveSt { connected: boolean; sheet?: string; folder?: string }
const WHY: Record<string, string> = { setup: "The server isn't fully set up for this yet.", access_denied: "You didn't allow it, so nothing was created.", scope: "Tick the Google Drive box on Google's screen to allow it.", refresh: "Google didn't give lasting access. Try again." };

function DriveSection() {
  const { sheet, connectSheet, disconnectSheet } = useStore();
  const [st, setSt] = useState<DriveSt | null>(null);
  const [busy, setBusy] = useState(false);
  const own = isScriptUrl(sheet.url);
  const refresh = useCallback(() => api<DriveSt>("/api/drive/status").then((r) => r.ok && setSt(r)), []);
  useEffect(() => { void refresh(); }, [refresh]);
  // Back from Google's permission screen.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const d = q.get("drive");
    if (!d) return;
    history.replaceState(null, "", location.pathname);
    if (d === "ok") {
      setBusy(true);
      void connectSheet(CLOUD_URL).then((r) => {
        setBusy(false);
        void refresh();
        toast(r.ok ? tr("Your Muhasaba Sheet is ready in your Google Drive. Your days are being written to it.") : tr("Couldn't create it: {e}", { e: String(r.error) }));
      });
    } else {
      const why = q.get("why") || "";
      toast(tr(WHY[why] ?? "Google Drive wasn't connected: {e}", { e: why }));
    }
  }, [connectSheet, refresh]);
  // Connected on another device: use it here too.
  useEffect(() => {
    if (st?.connected && !own && sheet.url !== CLOUD_URL) void connectSheet(CLOUD_URL);
  }, [st?.connected, own, sheet.url, connectSheet]);

  if (own) return <p className="note">{tr("Your own Apps Script sheet is connected, so your Sheet, Docs and emails keep running from there.")}</p>;
  if (!st) return null;
  if (!st.connected) return (
    <div className="drive-cta">
      <b>{tr("Your own Sheet and journal, in your Google Drive")}</b>
      <small>{tr("Muhasaba creates a “Muhasaba” folder with your Sheet (every day as a row), a journal Doc per month (a tab per day), and your photos and videos. It can only see the files it creates, nothing else in your Drive.")}</small>
      <motion.button className="btn" disabled={busy} {...tap} onClick={() => { location.href = "/api/auth/drive/start"; }}>{tr("Create my Sheet in Google Drive")}</motion.button>
    </div>
  );
  return (
    <div className="drive-on">
      <div className="row">
        {st.sheet && <a className="btn ghost" href={st.sheet} target="_blank" rel="noreferrer">📊 {tr("Open my Sheet")}</a>}
        {st.folder && <a className="btn ghost" href={st.folder} target="_blank" rel="noreferrer">📁 {tr("Drive folder")}</a>}
      </div>
      <button className="linkbtn" onClick={async () => { await api("/api/drive", {}, "DELETE"); disconnectSheet(); void refresh(); toast(tr("Disconnected. Your files stay in your Drive.")); }}>{tr("Disconnect Google Drive")}</button>
    </div>
  );
}

/* ---------- Record tab card ---------- */

export function AccountCard() {
  const acc = useAccount();
  const [confirmDel, setConfirmDel] = useState(false);
  if (!acc) return null;
  const { user, status, lastAt } = acc;
  const ago = lastAt ? new Date(lastAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <section className="card account">
      <div className="ch"><h2>{tr("Account & sync")}<span className="ar">الحساب</span></h2></div>
      {!user ? (
        <>
          <p className="sub">{tr("Sign in with Google to keep your days on all your devices: phone, computer, any browser. Nothing is posted and nothing in your Google account is touched: Muhasaba only sees your name, email and picture.")}</p>
          <GoogleButton />
          <p className="note">{tr("Tip: sign in on the phone you use most first, so its days lead.")} <a href="/privacy/" className="linkbtn">{tr("Privacy")}</a></p>
        </>
      ) : (
        <>
          <div className="acc-me">
            {user.picture ? <img src={user.picture} alt="" referrerPolicy="no-referrer" /> : <span className="acc-av">{(user.name || user.email)[0]}</span>}
            <span><b>{user.name || user.email}</b><small>{user.email}</small></span>
          </div>
          <div className={`acc-st ${status}`}>
            <i />{status === "syncing" ? tr("Syncing…") : status === "error" ? tr("Sync failed: {e}", { e: acc.error }) : status === "offline" ? tr("Offline: will sync when you're back") : ago ? tr("Synced at {t}", { t: ago }) : tr("Ready")}
          </div>
          <DriveSection />
          <div className="row">
            <motion.button className="btn ghost" {...tap} onClick={() => { acc.syncNow(); haptic(8); }}>{tr("Sync now")}</motion.button>
            <motion.button className="btn ghost" {...tap} onClick={() => void acc.signOut()}>{tr("Sign out")}</motion.button>
          </div>
          {!confirmDel ? (
            <button className="linkbtn danger" onClick={() => setConfirmDel(true)}>{tr("Delete my synced copy")}</button>
          ) : (
            <div className="acc-del">
              <p>{tr("This deletes your days from Muhasaba's server and signs you out everywhere. The copy on this device and your Google Sheet stay.")}</p>
              <div className="row">
                <motion.button className="btn ghost" {...tap} onClick={() => setConfirmDel(false)}>{tr("Cancel")}</motion.button>
                <motion.button className="btn danger" {...tap} onClick={async () => { const ok = await acc.deleteCloud(); toast(ok ? tr("Deleted from the server.") : tr("Couldn't delete. Try again.")); setConfirmDel(false); }}>{tr("Delete")}</motion.button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
