/**
 * Makes a big video lighter on the phone before it uploads: Full HD (1080p) H.264 at about 6 Mbps, sound
 * kept as it is. A 7-minute phone video of ~1 GB becomes ~350 MB, so it uploads about 3× faster.
 * Uses the phone's own video hardware (WebCodecs), usually a few minutes for a long video.
 * Returns null when it isn't worth it or the phone can't do it; the original is then uploaded as is.
 */
export const LIGHT_FROM_BYTES = 100 * 1024 * 1024;
const TARGET_BPS = 6_000_000;

export async function lightenVideo(file: Blob, onProgress: (f: number) => void): Promise<Blob | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") return null;
  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const duration = await input.computeDuration();
    const vt = await input.getPrimaryVideoTrack();
    if (!vt || !(duration > 0)) return null;
    // Already light enough (≤ ~8 Mbps): nothing to gain.
    if ((file.size * 8) / duration < TARGET_BPS * 1.35) return null;
    const short = Math.min(vt.displayWidth, vt.displayHeight);
    const portrait = vt.displayHeight > vt.displayWidth;
    const resize = short > 1080 ? (portrait ? { width: 1080 } : { height: 1080 }) : {};
    if (!(await mb.canEncodeVideo("avc", { bitrate: TARGET_BPS }))) return null;

    // Append-only MP4 (fragmented), collected as Blob parts so a long video doesn't sit in memory at once.
    const parts: Blob[] = [];
    let pos = 0, ok = true;
    const writable = new WritableStream<{ type: "write"; data: Uint8Array; position: number }>({
      write(c) { if (c.position !== pos) ok = false; parts.push(new Blob([c.data as BlobPart])); pos += c.data.byteLength; },
    });
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "fragmented" }), target: new mb.StreamTarget(writable, { chunked: true }) });
    const conv = await mb.Conversion.init({
      input, output,
      video: { codec: "avc", bitrate: TARGET_BPS, ...resize },
      audio: { codec: "aac" },
    });
    if (!conv.isValid) return null;
    conv.onProgress = (p) => onProgress(Math.max(0, Math.min(1, p)));
    await conv.execute();
    if (!ok) return null;
    const out = new Blob(parts, { type: "video/mp4" });
    return out.size > 0 && out.size < file.size * 0.8 ? out : null;
  } catch (err) {
    console.warn("Couldn't make the video lighter; uploading the original.", err);
    return null;
  } finally {
    try { input.dispose(); } catch { /* ignore */ }
  }
}
