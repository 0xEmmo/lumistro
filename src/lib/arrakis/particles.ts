import { engine } from "./engine";

export function drawParticles(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.clearRect(0, 0, w, h);
  for (const p of engine.particles) {
    const alpha = Math.max(0, p.life / p.max);
    ctx.beginPath();
    ctx.fillStyle = p.spice
      ? `rgba(56, 189, 248, ${0.85 * alpha})`
      : `rgba(232, 196, 132, ${0.9 * alpha})`;
    ctx.arc(p.x * w, p.y * h, p.size * dpr, 0, Math.PI * 2);
    ctx.fill();
  }
}
