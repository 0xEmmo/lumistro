export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function isCoarsePointer() {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}

export function capDpr() {
  const mobile = typeof window !== "undefined" && window.innerWidth < 768;
  const cap = mobile ? 1.5 : 2;
  return Math.min(window.devicePixelRatio || 1, cap);
}

export function watchVisibility(onChange: (hidden: boolean) => void) {
  const handler = () => onChange(document.hidden);
  document.addEventListener("visibilitychange", handler);
  return () => document.removeEventListener("visibilitychange", handler);
}
