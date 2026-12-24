import * as THREE from "three";
import type { ProjectInfo, SceneData, SectionName } from "./types";

type TexEntry = { tex: THREE.Texture; refs: number; loaded: boolean; waiters: ((t: THREE.Texture) => void)[] };

/**
 * Page helpers for systems: find zone elements and marked nodes, read the project list (handed over by the server
 * page, so no content module is bundled into the scene), load same-origin textures, and fade page content.
 *
 * Markers in the page:
 * - `[data-section="<zone>"]`  one element per scroll zone (see SECTIONS);
 * - `[data-scene-stop]`        camera stops of the original scroll path (hero, experience, work, contact);
 * - `[data-scene-avoid]`       text the worm must not breach behind (thumper "Call the worm" placement);
 * - `[data-sand-name]`         the hero h1 (the sand name, #8);
 * - `[data-sand-heading]`      every section heading (SandHeading, #16).
 */
export class DomService {
  /** The page root (`[data-variation="desert"]`), or null outside the page. */
  readonly root: HTMLElement | null;
  readonly canvas: HTMLCanvasElement;
  /** Featured projects first, in page order, then the rest. */
  readonly projects: readonly ProjectInfo[];
  private renderer: THREE.WebGLRenderer;
  private loader = new THREE.TextureLoader();
  private textures = new Map<string, TexEntry>();
  private fades = new Map<SectionName, Map<string, number>>();

  constructor(canvas: HTMLCanvasElement, data: SceneData | null, renderer: THREE.WebGLRenderer) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.root = canvas.closest<HTMLElement>("[data-variation]");
    this.projects = data?.projects ?? [];
  }

  /** The element of a scroll zone. */
  section(name: SectionName): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[data-section="${name}"]`);
  }

  /** First element inside the page root matching a selector. */
  query<T extends Element = HTMLElement>(selector: string): T | null {
    return (this.root ?? document).querySelector<T>(selector);
  }

  queryAll<T extends Element = HTMLElement>(selector: string): T[] {
    return Array.from((this.root ?? document).querySelectorAll<T>(selector));
  }

  /** Visible screen rects of `[data-scene-avoid]` elements (layout read: not every frame). */
  avoidRects(): DOMRect[] {
    return this.queryAll("[data-scene-avoid]")
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
  }

  /**
   * A same-origin texture (sRGB, mipmapped), cached and reference-counted. Pass literal "/work/<file>.webp" or
   * "/variations/desert/<file>" paths, or project.image.src. Call release(url) once per texture() call when done;
   * whatever is left is disposed with the scene.
   */
  texture(url: string, onLoad?: (t: THREE.Texture) => void): THREE.Texture {
    const hit = this.textures.get(url);
    if (hit) {
      hit.refs++;
      if (onLoad) {
        if (hit.loaded) onLoad(hit.tex);
        else hit.waiters.push(onLoad);
      }
      return hit.tex;
    }
    const entry: TexEntry = { tex: null as unknown as THREE.Texture, refs: 1, loaded: false, waiters: onLoad ? [onLoad] : [] };
    entry.tex = this.loader.load(
      url,
      (t) => {
        entry.loaded = true;
        const w = entry.waiters;
        entry.waiters = [];
        for (const fn of w) {
          try {
            fn(t);
          } catch (err) {
            console.error("[desert] a texture onLoad callback threw", err);
          }
        }
      },
      undefined,
      () => {
        console.error(`[desert] texture failed to load: ${url}`);
      },
    );
    entry.tex.colorSpace = THREE.SRGBColorSpace;
    entry.tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.textures.set(url, entry);
    return entry.tex;
  }

  release(url: string) {
    const hit = this.textures.get(url);
    if (!hit) return;
    hit.refs--;
    if (hit.refs <= 0) {
      hit.tex.dispose();
      this.textures.delete(url);
    }
  }

  /**
   * Fade a zone's content: opacity is the product over owners (1 removes an owner). At 0 the zone is also hidden
   * from pointer and keyboard. Use your system name as the owner. Swallow (#2) fades hero and experience; storms
   * (#10) fade the zones they cover.
   */
  setFade(owner: string, section: SectionName, opacity: number) {
    let m = this.fades.get(section);
    if (!m) {
      m = new Map();
      this.fades.set(section, m);
    }
    const v = Math.min(Math.max(opacity, 0), 1);
    if (v >= 1) m.delete(owner);
    else m.set(owner, v);
    this.applyFade(section);
  }

  /** Remove every fade an owner set (the orchestrator calls this when a system is disabled). */
  dropOwner(owner: string) {
    for (const [section, m] of this.fades) {
      if (m.delete(owner)) this.applyFade(section);
    }
  }

  private applyFade(section: SectionName) {
    const el = this.section(section);
    if (!el) return;
    let o = 1;
    for (const v of this.fades.get(section)?.values() ?? []) o *= v;
    if (o >= 0.999) {
      el.style.removeProperty("opacity");
      el.style.removeProperty("visibility");
    } else {
      el.style.opacity = o.toFixed(3);
      el.style.visibility = o < 0.01 ? "hidden" : "";
    }
  }

  dispose() {
    for (const { tex } of this.textures.values()) tex.dispose();
    this.textures.clear();
    for (const section of this.fades.keys()) {
      const el = this.section(section);
      el?.style.removeProperty("opacity");
      el?.style.removeProperty("visibility");
    }
    this.fades.clear();
  }
}
