import { postToSheet } from "./sheetSync";

/**
 * Fast video upload: the script only opens a Google Drive upload link (made for this app's address), then the
 * phone sends the video straight to Drive in big pieces. No base64, no detour through Apps Script for every
 * piece, so it is several times faster. If a piece fails, Drive is asked how far it got and it carries on.
 *
 * Returns { drive } when done, { fallback: true } when direct upload isn't available (old script),
 * or { error } to retry later.
 */
const MB = 1024 * 1024;
const SIZES = [16 * MB, 4 * MB, 1 * MB]; // all multiples of 256 KB, as Drive requires

type Base = { id: string; date: string; mime: string; total: number; future?: boolean };
type Out = { drive?: string; fallback?: boolean; error?: string; at?: number };

function send(session: string, body: Blob | null, range: string, onProgress?: (loaded: number) => void): Promise<{ status: number; range: string | null; text: string }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("PUT", session);
    x.setRequestHeader("Content-Range", range);
    x.timeout = 15 * 60 * 1000;
    if (onProgress) x.upload.onprogress = (e) => onProgress(e.loaded);
    const end = () => resolve({ status: x.status, range: x.getResponseHeader("Range"), text: x.responseText || "" });
    x.onload = end;
    x.onerror = () => resolve({ status: 0, range: null, text: "" });
    x.ontimeout = () => resolve({ status: 0, range: null, text: "" });
    x.send(body);
  });
}
const rangeNext = (r: string | null) => { const m = r && /bytes=0-(\d+)/.exec(r); return m ? Number(m[1]) + 1 : 0; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function directVideoUpload(url: string, base: Base, blob: Blob, onProgress: (f: number) => void): Promise<Out> {
  const open = async () => postToSheet(url, { video: { ...base, direct: true, origin: location.origin } }, true);
  let res = await open();
  if (!res.ok) return { error: res.error || "upload" };
  if (res.drive) return { drive: res.drive };
  if (!res.session || typeof res.next !== "number") return { fallback: true }; // the script doesn't know direct uploads yet
  let session = res.session;
  let next = res.next;
  const total = base.total;
  let size = 0, misses = 0, everSent = next > 0;
  while (next < total) {
    const end = Math.min(total, next + SIZES[size]);
    onProgress(next / total);
    const r = await send(session, blob.slice(next, end), `bytes ${next}-${end - 1}/${total}`, (l) => onProgress((next + l) / total));
    if (r.status === 200 || r.status === 201) {
      try { const id = JSON.parse(r.text).id as string; if (id) { void open(); return { drive: id }; } } catch { /* fall through */ }
      return { error: "upload" };
    }
    if (r.status === 308) { next = rangeNext(r.range); everSent = true; misses = 0; continue; }
    if (r.status === 404 || r.status === 410) {
      // The upload link expired (about a week): open a new one and start again.
      res = await open();
      if (!res.ok || !res.session) return { error: res.error || "upload", at: next / total };
      session = res.session; next = res.next ?? 0; continue;
    }
    // Cut off or refused: if nothing ever got through, this phone can't upload directly; use the old way.
    if (r.status === 0 && !everSent && misses >= 1 && navigator.onLine !== false) return { fallback: true };
    if (navigator.onLine === false) return { error: "offline", at: next / total };
    misses++;
    if (misses > 6) return { error: "unreachable", at: next / total };
    size = Math.min(SIZES.length - 1, size + 1);
    await wait(Math.min(30000, 2000 * misses));
    const q = await send(session, null, `bytes */${total}`); // how far did Drive get?
    if (q.status === 308) next = rangeNext(q.range);
    else if (q.status === 200 || q.status === 201) {
      try { const id = JSON.parse(q.text).id as string; if (id) return { drive: id }; } catch { /* ignore */ }
    }
  }
  const q = await send(session, null, `bytes */${total}`);
  if (q.status === 200 || q.status === 201) { try { const id = JSON.parse(q.text).id as string; if (id) return { drive: id }; } catch { /* ignore */ } }
  return { error: "upload" };
}
