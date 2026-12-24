import { bus, events } from "../bus";
import { SECTIONS, type ScrollState, type SectionName, type SectionState } from "./types";

type MutableSection = { -readonly [K in keyof SectionState]: SectionState[K] };

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * The scroll model, computed once per frame from DOM markers:
 * - zones: elements with `data-section="<name>"` (see SECTIONS), measured in document pixels;
 * - camera stops: elements with `data-scene-stop` (hero, experience, work, contact), for the original camera stage.
 * Layout is re-measured on resize and every 45 frames; the per-frame cost is one read of window.scrollY.
 */
export class ScrollModel implements ScrollState {
  y = 0;
  vh = 1;
  maxY = 1;
  progress = 0;
  velocity = 0;
  section: SectionName = "hero";
  sectionProgress = 0;
  stage = 0;
  stageTarget = 0;
  readonly sections: Record<SectionName, MutableSection>;
  private stops: number[] = [];
  private lastY = -1;
  private started = false;
  private readonly reduced: boolean;

  constructor(reduced: boolean) {
    this.reduced = reduced;
    const sections = {} as Record<SectionName, MutableSection>;
    for (const name of SECTIONS) {
      sections[name] = { name, el: null, top: 0, height: 0, progress: 0, pinned: 0, through: 0, visible: 0, active: name === "hero" };
    }
    this.sections = sections;
  }

  /** Re-read layout. Cheap enough to call on resize and every 45 frames; never per frame. */
  measure() {
    const vh = Math.max(1, window.innerHeight);
    const sy = window.scrollY;
    this.vh = vh;
    this.maxY = Math.max(1, document.documentElement.scrollHeight - vh);
    for (const name of SECTIONS) {
      const s = this.sections[name];
      const el = document.querySelector<HTMLElement>(`[data-section="${name}"]`);
      s.el = el;
      if (el) {
        const r = el.getBoundingClientRect();
        s.top = r.top + sy;
        s.height = r.height;
      } else {
        s.height = 0;
      }
    }
    this.stops = Array.from(document.querySelectorAll<HTMLElement>("[data-scene-stop]")).map((el) => el.getBoundingClientRect().top + sy);
  }

  /** Top of a zone in document pixels plus `p` of its scrollable length, e.g. for tweening window.scrollTo. */
  scrollYFor(name: SectionName, pinned: number) {
    const s = this.sections[name];
    return s.top + Math.max(0, s.height - this.vh) * clamp01(pinned);
  }

  /** The original stage: piecewise linear between the camera stops, each stop reached when its top is 45% down the viewport. */
  private stageFromScroll(y: number) {
    const a = this.stops;
    if (a.length < 2) return 0;
    const vh = this.vh;
    const maxY = this.maxY;
    const last = a.length - 1;
    const pt = (i: number) => (i === 0 ? 0 : Math.min(Math.max(a[i] - vh * 0.45, 1), maxY));
    for (let i = last; i > 0; i--) {
      if (y >= pt(i)) return Math.min(i, 3);
    }
    for (let i = 0; i < last; i++) {
      const p1 = pt(i + 1);
      if (y < p1) {
        const p0 = pt(i);
        return i + (y - p0) / Math.max(p1 - p0, 1);
      }
    }
    return 0;
  }

  update(realDt: number) {
    const y = window.scrollY;
    const vh = this.vh;
    this.y = y;
    this.progress = clamp01(y / this.maxY);
    if (this.lastY >= 0 && realDt > 0) {
      const raw = (y - this.lastY) / realDt;
      this.velocity += (raw - this.velocity) * (1 - Math.exp(-realDt * 8));
    }
    this.lastY = y;

    const centre = y + vh * 0.5;
    let current: SectionName | null = null;
    let lastAbove: SectionName = "hero";
    for (const name of SECTIONS) {
      const s = this.sections[name];
      if (!s.el || s.height <= 0) {
        s.progress = s.pinned = s.through = s.visible = 0;
        s.active = false;
        continue;
      }
      const top = s.top;
      const h = s.height;
      s.progress = clamp01((centre - top) / h);
      s.pinned = clamp01((y - top) / Math.max(1, h - vh));
      s.through = clamp01((y + vh - top) / (h + vh));
      s.visible = Math.max(0, Math.min(y + vh, top + h) - Math.max(y, top)) / vh;
      s.active = centre >= top && centre < top + h;
      if (s.active) current = name;
      if (top <= centre) lastAbove = name;
    }
    const next = current ?? lastAbove;
    this.sectionProgress = this.sections[next].progress;
    if (!this.started) {
      this.started = true;
      this.section = next;
      bus.section.set(next);
    } else if (next !== this.section) {
      const prev = this.section;
      this.section = next;
      bus.section.set(next);
      events.emit("sectionChange", { name: next, prev });
    }

    this.stageTarget = this.stageFromScroll(y);
    if (this.reduced) this.stage = 0;
    else this.stage += (this.stageTarget - this.stage) * (1 - Math.exp(-realDt * 3.2));
  }
}
