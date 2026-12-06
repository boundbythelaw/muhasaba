"use client";
import { useStore } from "@/lib/store";
import { accentCss } from "@/lib/look";

/** Applies the chosen accent colour. (No animated background: it cost too much on phones.) */
export default function Background() {
  const { prefs } = useStore();
  const css = accentCss(prefs.look?.accent);
  return css ? <style>{css}</style> : null;
}
