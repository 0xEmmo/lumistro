/**
 * A damped spring as an easing curve for GSAP: progress 0..1 in, position out, settling at 1.
 * Lower damping overshoots more; higher stiffness settles sooner within the tween.
 */
export function spring(damping = 0.8, stiffness = 11) {
  const z = Math.min(0.99, Math.max(0.1, damping));
  const w = stiffness;
  const wd = w * Math.sqrt(1 - z * z);
  return (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const e = Math.exp(-z * w * t);
    return 1 - e * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  };
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
