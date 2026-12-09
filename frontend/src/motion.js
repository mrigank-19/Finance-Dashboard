import { useEffect, useRef, useState } from "react";

// Motion helpers. Everything here switches itself off when the person has asked their
// device to reduce motion, so nothing ever animates for them.
export function prefersReducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

// A number that counts up to `target` on first show and glides to the new value when it changes.
export function useCountUp(target, duration = 850) {
  const reduce = prefersReducedMotion();
  const [display, setDisplay] = useState(0);
  const shown = useRef(0);

  useEffect(() => {
    if (reduce || !Number.isFinite(target)) return undefined;
    const from = shown.current;
    const begin = performance.now();
    let frame = 0;
    const tick = (now) => {
      const t = Math.min(1, (now - begin) / duration);
      const value = from + (target - from) * easeOut(t);
      shown.current = value;
      setDisplay(value);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, reduce]);

  return reduce || !Number.isFinite(target) ? target : display;
}

// Fire a burst of confetti. x and y are viewport pixels (defaults to the upper middle of the screen).
export function celebrate(detail = {}) {
  haptic("success");
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fin-celebrate", { detail }));
}

// Light vibration on phones that support it: a tiny tick for taps, a small pulse for good news.
// Off when the person asked for reduced motion or switched it off in Settings.
const HAPTIC_KEY = "haptics";
export function hapticsEnabled() {
  try { return localStorage.getItem(HAPTIC_KEY) !== "off"; } catch { return true; }
}
export function setHapticsEnabled(on) {
  try { localStorage.setItem(HAPTIC_KEY, on ? "on" : "off"); } catch { /* ignore */ }
}
export function haptic(kind = "tap") {
  if (typeof navigator === "undefined" || !navigator.vibrate || prefersReducedMotion() || !hapticsEnabled()) return;
  navigator.vibrate(kind === "success" ? [12, 40, 18] : 8);
}
