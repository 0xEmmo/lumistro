"use client";

import { useEffect, useMemo, useRef } from "react";
import { bus, useChannel } from "../../_scene/bus";
import type { ProjectInfo } from "../../_scene/core/types";
import { distanceAt, makePoint, samplePoint, type RideRoute } from "../../_scene/lanes/ride/route";
import { rideHover } from "../../_scene/lanes/ride/rideBus";
import styles from "../../desert.module.css";
import { mapGeometry, type MapGeometry } from "./mapGeometry";
import s from "../../ride.module.css";

/*
 * #13 The sand-table map: the dunes of the ride as a lit relief with contour lines, tilted like a table, the route
 * glowing as far as the rider has come, a pin standing at every stone and a marker for where you are. Pins are
 * buttons: choosing one scrolls the page there and the scene flies the camera over. On small screens the map opens
 * as a sheet from the panel's Map button.
 */

type Props = { route: RideRoute; projects: ProjectInfo[]; onGo: (stop: number) => void; open: boolean; onClose: () => void };

export default function RideMap({ route, projects, onGo, open, onClose }: Props) {
  const geo = useMemo(() => mapGeometry(route), [route]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const trailRef = useRef<SVGPathElement>(null);
  const index = useChannel(bus.rideIndex, -1);
  const hover = useChannel(rideHover, -1);
  const current = index < 0 ? -1 : Math.min(index, route.featured);

  const pins = useMemo(
    () =>
      route.stops.map((st) => {
        const m = geo.toMap(st.x, st.z, { x: 0, y: 0 });
        const name = st.kind === "ring" ? "More work" : (projects[st.project]?.name ?? "");
        return { k: st.k, x: m.x, y: m.y, name, ring: st.kind === "ring" };
      }),
    [geo, route, projects],
  );

  // The table: relief and contours, redrawn at the element's size.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => drawTerrain(canvas, geo);
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    draw();
    return () => ro.disconnect();
  }, [geo]);

  // You are here: follows the ride.
  useEffect(() => {
    const marker = markerRef.current;
    const trail = trailRef.current;
    if (!marker || !trail) return;
    const pt = makePoint();
    const a = { x: 0, y: 0 };
    const b = { x: 0, y: 0 };
    const apply = (p: number) => {
      const d = distanceAt(route, p);
      samplePoint(route, d, pt);
      geo.toMap(pt.x, pt.z, a);
      samplePoint(route, d + 40, pt);
      geo.toMap(pt.x, pt.z, b);
      marker.style.left = `${(a.x * 100).toFixed(2)}%`;
      marker.style.top = `${(a.y * 100).toFixed(2)}%`;
      marker.style.setProperty("--heading", `${Math.atan2(b.x - a.x, a.y - b.y).toFixed(3)}rad`);
      trail.style.strokeDashoffset = `${(1 - Math.min(1, d / route.end)).toFixed(4)}`;
    };
    apply(bus.rideProgress.value);
    return bus.rideProgress.subscribe(apply);
  }, [geo, route]);

  // The sheet (small screens) closes with Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <div className={s.map} data-open={open || undefined} data-scene-avoid>
      <div className={s.mapHead}>
        <p className={s.mapLabel}>Map</p>
        <button type="button" className={s.mapClose} onClick={onClose}>
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="m4 4 8 8M12 4l-8 8" />
          </svg>
          <span className={styles.srOnly}>Close the map</span>
        </button>
      </div>
      <div className={s.tableWrap}>
        <div className={s.table}>
          <canvas ref={canvasRef} className={s.terrain} aria-hidden="true" />
          <svg className={s.routeSvg} viewBox="0 0 1000 1000" aria-hidden="true" focusable="false">
            <path d={geo.path} className={s.routeAll} />
            <path ref={trailRef} d={geo.path} pathLength={1} className={s.routeDone} />
          </svg>
          <span ref={markerRef} className={s.marker} aria-hidden="true" />
          <ol className={s.pins} aria-label="Map of the work">
            {pins.map((pin) => (
              <li key={pin.k} className={s.pinItem} style={{ left: `${(pin.x * 100).toFixed(2)}%`, top: `${(pin.y * 100).toFixed(2)}%` }}>
                <button
                  type="button"
                  className={s.pin}
                  data-ring={pin.ring || undefined}
                  data-current={pin.k === current || undefined}
                  data-hover={pin.k === hover || undefined}
                  aria-current={pin.k === current ? "step" : undefined}
                  onClick={() => {
                    onGo(pin.k);
                    onClose();
                  }}
                >
                  <span className={s.pinMark} aria-hidden="true" />
                  <span className={s.pinLabel}>
                    <span className={styles.srOnly}>Go to </span>
                    {pin.name}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

/** Relief, contour lines and a faint survey grid, faded out toward the table's edge. */
function drawTerrain(canvas: HTMLCanvasElement, geo: MapGeometry) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(2.5, (window.devicePixelRatio || 1) * 1.25);
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);

  // Relief from a small shaded grid, smoothed up.
  const res = geo.res;
  const off = document.createElement("canvas");
  off.width = res;
  off.height = res;
  const octx = off.getContext("2d");
  if (octx) {
    const img = octx.createImageData(res, res);
    for (let i = 0; i < res * res; i++) {
      const v = geo.relief[i];
      img.data[i * 4] = 150 + v * 105;
      img.data[i * 4 + 1] = 98 + v * 92;
      img.data[i * 4 + 2] = 58 + v * 72;
      img.data[i * 4 + 3] = 70 + v * 120;
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(off, 0, 0, W, H);
  }

  // Survey grid.
  ctx.strokeStyle = "rgba(79, 184, 255, 0.09)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 10; i++) {
    const x = Math.round((i / 10) * W) + 0.5;
    const y = Math.round((i / 10) * H) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // Contours: fine lines, every fourth heavier.
  for (const c of geo.contours) {
    ctx.strokeStyle = c.major ? "rgba(255, 214, 160, 0.5)" : "rgba(243, 231, 211, 0.2)";
    ctx.lineWidth = (c.major ? 1.3 : 0.8) * dpr;
    ctx.beginPath();
    const sg = c.segs;
    for (let i = 0; i < sg.length; i += 4) {
      ctx.moveTo(sg[i] * W, sg[i + 1] * H);
      ctx.lineTo(sg[i + 2] * W, sg[i + 3] * H);
    }
    ctx.stroke();
  }

  // Fade toward the edge of the table.
  ctx.globalCompositeOperation = "destination-in";
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.min(W, H) * 0.62);
  g.addColorStop(0, "rgba(0,0,0,1)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
}
