"use client";
import { useEffect, useRef } from "react";
import { useStore } from "@/lib/store";
import type { BgKind } from "@/lib/types";
import { accentCss, LOOK_DEFAULT } from "@/lib/look";


/* One full-screen shader, four scenes. Colours come from the theme, so light and dark both look right. */
const FRAG = `
precision highp float;
uniform vec2 R; uniform float T; uniform vec2 P; uniform vec3 TAP; uniform float D; uniform float S; uniform float M;
uniform vec3 C1; uniform vec3 C2; uniform vec3 C3; uniform vec3 C4; uniform vec3 BG; uniform vec3 SKY;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(h(i), h(i + vec2(1., 0.)), u.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1., 1.)), u.x), u.y); }
float fbm(vec2 p){ float v = 0., a = .5; mat2 r = mat2(.8, -.6, .6, .8);
  for (int i = 0; i < OCT; i++) { v += a * n(p); p = r * p * 2.02 + .13; a *= .5; } return v; }

vec3 starfield(vec2 uv, float dens){
  vec3 c = vec3(0.);
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    vec2 g = (uv + (P - .5) * .03 * (fl + 1.) + vec2(0., S * .00012 * (fl + 1.))) * (22. + fl * 18.);
    vec2 id = floor(g), f = fract(g) - .5;
    float r = h(id + fl * 17.);
    if (r > 1. - dens) {
      vec2 o = vec2(h(id + 3.1), h(id + 7.7)) - .5;
      float d = length(f - o * .7);
      float tw = .55 + .45 * sin(T * (1. + r * 3.) + r * 40.);
      float sz = .035 + .05 * h(id + 9.);
      c += mix(vec3(1., .93, .8), vec3(.8, .88, 1.), h(id + 2.)) * (smoothstep(sz, 0., d) + .25 * smoothstep(sz * 4., 0., d)) * tw * (1. - fl * .22);
    }
  }
  return c;
}

vec3 aurora(vec2 uv){
  float t = T * .05;
  vec3 col = mix(BG, SKY, smoothstep(-.2, 1.2, uv.y) * (D > .5 ? .55 : .9));
  if (D > .5) col += starfield(uv, .07) * .7;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float x = uv.x * 2.4 + fk * 1.7 + (P.x - .5) * .5 + .35 * fbm(vec2(uv.y * 2. + fk, t * 2.));
    // the curtain folds: its foot wanders up and down along the sky
    float base = .42 + fk * .16 + .4 * (fbm(vec2(x * .7, t * 1.6 + fk * 4.)) - .5) + .06 * sin(x * 2.3 + t * 4. + fk) - S * .00004;
    float y = uv.y - base;
    float curtain = y > 0. ? exp(-y * (3.2 + fk * 1.2)) : exp(y * 38.);
    float rays = .25 + .75 * fbm(vec2(x * 7., t * 4. + fk * 3.));
    rays *= .86 + .14 * sin(x * 90. + fbm(vec2(x * 4., t * 3.)) * 14.);
    float pulse = .75 + .25 * sin(t * 9. + x * 1.3 + fk * 2.);
    vec3 c = fk < .5 ? C3 : fk < 1.5 ? C2 : C1;
    // greener at the foot, warmer above, like the real thing
    c = mix(c, C4, smoothstep(.05, .45, y) * .35);
    float a = curtain * rays * pulse * (D > .5 ? .9 : 1.1);
    col = D > .5 ? col + c * a * .7 : mix(col, c * .92, clamp(a * .8, 0., 1.));
  }
  return col;
}

vec3 stars(vec2 uv){
  vec3 top = D > .5 ? BG * .6 : SKY;
  vec3 col = mix(SKY * (D > .5 ? .55 : 1.), top, smoothstep(0., 1.3, uv.y));
  float neb = fbm(uv * 2.2 + vec2(T * .01, 0.) + (P - .5) * .1);
  col = mix(col, C2, smoothstep(.45, .9, neb) * (D > .5 ? .22 : .18));
  if (D > .5) {
    col += starfield(uv, .16);
    // a shooting star every few seconds
    float cyc = floor(T / 7.), ph = fract(T / 7.);
    vec2 a0 = vec2(h(vec2(cyc, 1.)) * 1.4, .8 + h(vec2(cyc, 2.)) * .4);
    vec2 dir = normalize(vec2(-.8, -.45));
    vec2 head = a0 + dir * ph * 1.6;
    vec2 v = uv - head; float along = dot(v, -dir); float across = length(v + dir * along);
    float tail = step(0., along) * smoothstep(.35, 0., along) * smoothstep(.006, 0., across);
    col += vec3(1., .95, .85) * tail * smoothstep(0., .1, ph) * smoothstep(.6, .3, ph) * 1.5;
  } else {
    // dawn: a warm glow rising behind, and soft drifting light
    vec2 sun = vec2(.75 * R.x / R.y + (P.x - .5) * .1, 1.05 - S * .0002);
    col = mix(col, C1 * 1.1 + .15, exp(-length(uv - sun) * 2.2) * .55);
    for (int l = 0; l < 2; l++) {
      float fl = float(l);
      vec2 g = (uv + vec2(T * .006 * (fl + 1.), -T * .01 * (fl + 1.)) + (P - .5) * .05) * (5. + fl * 4.);
      vec2 id = floor(g), f = fract(g) - .5;
      vec2 o = vec2(h(id), h(id + 4.)) - .5;
      float d = length(f - o * .6);
      col = mix(col, vec3(1.), smoothstep(.22, .05, d) * .22 * step(.55, h(id + 9.)));
    }
  }
  return col;
}

float khatam(vec2 c){
  float d1 = abs(max(abs(c.x), abs(c.y)) - .3);
  vec2 c2 = mat2(.7071, -.7071, .7071, .7071) * c;
  float d2 = abs(max(abs(c2.x), abs(c2.y)) - .3);
  float m = max(abs(c.x), abs(c.y));
  float d3 = m > .424 ? min(abs(c.x), abs(c.y)) : 1.;
  float d4 = m > .3 ? abs(abs(c.x) - abs(c.y)) * .7071 : 1.;
  return min(min(d1, d2), min(d3, d4));
}

vec3 geometry(vec2 uv, vec2 px){
  float cell = 96.;
  vec2 p = (px - R * .5) / cell + vec2(0., S / cell * .35);
  float ang = T * .01;
  p = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p;
  vec2 c = fract(p) - .5;
  float d = khatam(c) * cell;
  vec3 col = mix(BG, SKY, .25 + .25 * fbm(uv * 1.5 + T * .02));
  float r = length(p);
  float wave = exp(-pow(r - mod(T * 1.3, 16.), 2.) * .8);
  vec2 pp = P * R;
  float near = exp(-length(px - pp) / (R.y * .22));
  float tapR = (T - TAP.z) * 700.;
  float ring = TAP.z > 0. ? exp(-pow((length(px - TAP.xy) - tapR) / 40., 2.)) * exp(-(T - TAP.z) * 1.4) : 0.;
  float glow = .09 + .55 * wave + .8 * near + 1.2 * ring;
  float line = smoothstep(1.6, 0., d);
  float halo = exp(-d / 6.) * .3;
  vec3 lc = mix(C1, C2, .5 + .5 * sin(r * .6 - T * .4));
  // little lights where lines meet
  float node = smoothstep(.06, 0., length(c)) + smoothstep(.05, 0., length(abs(c) - .5));
  float a = (line + halo) * glow + node * (.3 + glow * .5);
  return D > .5 ? col + lc * a * .75 : mix(col, lc, clamp(a * .7, 0., 1.));
}

vec3 nebula(vec2 uv){
  float t = T * .025;
  vec2 p = uv * 1.6 + (P - .5) * .35 + vec2(0., S * .0003);
  vec2 q = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p + 4. * q + vec2(1.7, 9.2) + t * 1.5), fbm(p + 4. * q + vec2(8.3, 2.8) - t));
  float f = fbm(p + 4. * r);
  vec3 col = D > .5 ? BG * .6 : mix(BG, SKY, .45);
  float w = D > .5 ? 1. : .65;
  col = mix(col, C2 * (D > .5 ? 1.15 : 1.), clamp(f * f * 2.4, 0., 1.) * w);
  col = mix(col, C4, clamp(length(q) * .8 - .25, 0., 1.) * .6 * w);
  col = mix(col, C1, clamp(r.x * r.x * 1.6 - .35, 0., 1.) * .5 * w);
  col *= D > .5 ? .2 + 1.25 * f : .82 + .3 * f;
  if (D > .5) col += starfield(uv, .09) * .8;
  return col;
}

void main(){
  vec2 px = gl_FragCoord.xy;
  px.y = R.y - px.y;
  vec2 uv = vec2(px.x, R.y - px.y) / R.y;
  vec3 col = M < .5 ? aurora(uv) : M < 1.5 ? stars(uv) : M < 2.5 ? geometry(uv, px) : nebula(uv);
  if (M != 2.) {
    float tapR = (T - TAP.z) * .9;
    float ring = TAP.z > 0. ? exp(-pow((length(px / R.y - TAP.xy / R.y) - tapR) * 18., 2.)) * exp(-(T - TAP.z) * 1.6) : 0.;
    col += (D > .5 ? C1 : vec3(1.)) * ring * .35;
  }
  // vignette + a whisper of grain so gradients never band
  vec2 v = gl_FragCoord.xy / R - .5;
  col *= 1. - dot(v, v) * (D > .5 ? .55 : .18);
  col += (h(gl_FragCoord.xy + fract(T)) - .5) / 255. * 2.;
  gl_FragColor = vec4(col, 1.);
}`;

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
const MODE: Record<Exclude<BgKind, "simple">, number> = { aurora: 0, stars: 1, geometry: 2, nebula: 3 };

function rgb(css: string): [number, number, number] {
  const el = document.createElement("i");
  el.style.color = css;
  document.body.appendChild(el);
  const m = getComputedStyle(el).color.match(/[\d.]+/g) ?? ["0", "0", "0"];
  el.remove();
  return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
}

/** The chosen background, drawn on the GPU behind everything. "simple" draws nothing (the current flat look). */
export default function Background() {
  const { prefs } = useStore();
  const look = { ...LOOK_DEFAULT, ...(prefs.look ?? {}) };
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (look.bg === "simple") { delete root.dataset.bg; return; }
    root.dataset.bg = look.bg;
    const cv = ref.current;
    if (!cv) return;
    const gl = cv.getContext("webgl", { antialias: false, alpha: false, powerPreference: look.quality === "low" ? "low-power" : "high-performance", preserveDrawingBuffer: false });
    if (!gl) { delete root.dataset.bg; return; }
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const oct = look.quality === "low" ? 3 : look.quality === "high" ? 6 : 5;
    const mk = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, `#define OCT ${oct}\n` + FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { delete root.dataset.bg; return; }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    const u = { R: U("R"), T: U("T"), P: U("P"), TAP: U("TAP"), D: U("D"), S: U("S"), M: U("M"), C1: U("C1"), C2: U("C2"), C3: U("C3"), C4: U("C4"), BG: U("BG"), SKY: U("SKY") };

    // Colours from the theme (re-read when the theme changes).
    const colours = () => {
      const cs = getComputedStyle(root);
      const v = (k: string) => cs.getPropertyValue(k).trim() || "#000";
      const dark = rgb(v("--bg")).reduce((a, b) => a + b, 0) < 1.2;
      gl.uniform1f(u.D, dark ? 1 : 0);
      gl.uniform3fv(u.C1, rgb(v("--gold")));
      gl.uniform3fv(u.C2, rgb(dark ? v("--seg-p") : v("--accent")));
      gl.uniform3fv(u.C3, rgb(v("--good")));
      gl.uniform3fv(u.C4, rgb(dark ? "#E0517A" : "#F08AA8"));
      gl.uniform3fv(u.BG, rgb(v("--bg")));
      gl.uniform3fv(u.SKY, rgb(v("--sky2")));
    };
    colours();
    const mo = new MutationObserver(colours);
    mo.observe(root, { attributes: true, attributeFilter: ["data-theme", "style"] });
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", colours);
    gl.uniform1f(u.M, MODE[look.bg]);

    // Resolution: "high" uses the screen's full sharpness; "auto" starts high and backs off if frames run slow.
    const dpr = Math.min(devicePixelRatio || 1, 2);
    let scale = look.quality === "high" ? dpr : look.quality === "low" ? 0.5 : Math.min(dpr, 1.5);
    const size = () => {
      const w = Math.round(innerWidth * scale), hgt = Math.round(innerHeight * scale);
      if (cv.width !== w || cv.height !== hgt) { cv.width = w; cv.height = hgt; gl.viewport(0, 0, w, hgt); }
      gl.uniform2f(u.R, w, hgt);
    };
    size();
    addEventListener("resize", size);

    // Pointer and tilt move the scene; a tap sends a ripple.
    const target = { x: 0.5, y: 0.5 }, cur = { x: 0.5, y: 0.5 };
    let tilt: { x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => { target.x = e.clientX / innerWidth; target.y = e.clientY / innerHeight; };
    const t0 = performance.now();
    const now = () => (performance.now() - t0) / 1000;
    const onDown = (e: PointerEvent) => { onMove(e); gl.uniform3f(u.TAP, e.clientX * scale, e.clientY * scale, now()); };
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      tilt = { x: 0.5 + Math.max(-1, Math.min(1, e.gamma / 35)) * 0.5, y: 0.5 + Math.max(-1, Math.min(1, (e.beta - 45) / 35)) * 0.5 };
    };
    addEventListener("pointermove", onMove, { passive: true });
    addEventListener("pointerdown", onDown, { passive: true });
    addEventListener("deviceorientation", onTilt, { passive: true });
    gl.uniform3f(u.TAP, 0, 0, -10);

    let raf = 0, last = 0, slow = 0, frames = 0;
    const fpsCap = look.quality === "low" ? 30 : 120;
    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      if (ms - last < 1000 / fpsCap - 1) return;
      const dt = ms - last;
      last = ms;
      // Auto quality: if frames keep taking too long, draw fewer pixels.
      if (look.quality === "auto" && dt < 200) {
        frames++;
        if (dt > 24) slow++;
        if (frames >= 90) {
          if (slow > 45 && scale > 0.6) { scale = Math.max(0.6, scale * 0.8); size(); }
          frames = 0; slow = 0;
        }
      }
      const tg = tilt ?? target;
      cur.x += (tg.x - cur.x) * 0.06; cur.y += (tg.y - cur.y) * 0.06;
      gl.uniform2f(u.P, cur.x, cur.y);
      gl.uniform1f(u.S, scrollY);
      gl.uniform1f(u.T, reduce ? 20 : now());
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (reduce) cancelAnimationFrame(raf);
    };
    const start = () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(frame); };
    const onVis = () => (document.hidden ? cancelAnimationFrame(raf) : start());
    const onScroll = () => { if (reduce) { gl.uniform1f(u.S, scrollY); gl.drawArrays(gl.TRIANGLES, 0, 3); } };
    document.addEventListener("visibilitychange", onVis);
    addEventListener("scroll", onScroll, { passive: true });
    start();
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      mq.removeEventListener("change", colours);
      removeEventListener("resize", size);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerdown", onDown);
      removeEventListener("deviceorientation", onTilt);
      removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVis);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [look.bg, look.quality]);

  const css = accentCss(look.accent);
  return (
    <>
      {css && <style>{css}</style>}
      {/* A new canvas per scene: a lost context can't be reused. */}
      {look.bg !== "simple" && <canvas key={look.bg + look.quality} ref={ref} className="bgfx" aria-hidden="true" />}
    </>
  );
}
