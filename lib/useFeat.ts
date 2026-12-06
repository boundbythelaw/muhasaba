"use client";
import { goalPrefs, on, type Feature } from "./goals";
import { useStore } from "./store";

/** Is this part of the app shown? On in your settings, or on for the day you're looking at. */
export function useFeat() {
  const { prefs, day } = useStore();
  const g = goalPrefs(prefs);
  return (f: Feature) => on(g, f) || (!!day.g && on(day.g, f));
}
