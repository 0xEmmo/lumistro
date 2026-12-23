"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { gsap } from "gsap";
import { site, intro, experience } from "@/content/site";
import { figtree, funnel } from "./fonts";
import styles from "./os.module.css";
import { allApps } from "./_os/apps";
import { Wallpaper } from "./_os/wallpaper";
import { OsSound } from "./_os/sound";
import { prefersReducedMotion, spring } from "./_os/spring";
import { useClock } from "./_os/clock";
import { LumiMark } from "./_os/Icon";
import StatusBar from "./_os/StatusBar";
import Lock from "./_os/Lock";
import Home from "./_os/Home";
import Sheet from "./_os/Sheet";
import { Banner, Boot, ControlCentre, QuickActions, VolumeHud, type Rect } from "./_os/Overlays";

type Opened = { id: string; from: Rect | null; key: number };
type QuickState = { id: string; rect: Rect };
type Radii = [number, number, number, number];

const BOOT_KEY = "lumios:booted";
const IDLE_MS = 12_000;

/** Without JavaScript there is no unlocking, so the home screen's real links are shown instead. */
const NO_JS_CSS =
  '[data-variation="os"] [data-layer="boot"],[data-variation="os"] [data-layer="lock"]{display:none!important}' +
  '[data-variation="os"] [data-layer="home"],[data-variation="os"] [data-arrive]{opacity:1!important}';

const leaf = (w: number): Radii => [w * 0.42, w * 0.16, w * 0.42, w * 0.16];

/** Corner radii for the zoom: icon tiles use the leaf shape, anything else its own CSS corners. */
function radiiOf(el: Element | null, w: number): Radii {
  if (!el) return [22, 22, 22, 22];
  if (el.matches("[data-tile]")) return leaf(w);
  const cs = getComputedStyle(el);
  const r = (v: string) => parseFloat(v) || 0;
  return [r(cs.borderTopLeftRadius), r(cs.borderTopRightRadius), r(cs.borderBottomRightRadius), r(cs.borderBottomLeftRadius)];
}

function insetOf(r: Rect, W: number, H: number, radii: Radii) {
  const px = (v: number) => `${v.toFixed(1)}px`;
  return `inset(${px(r.y)} ${px(W - r.x - r.w)} ${px(H - r.y - r.h)} ${px(r.x)} round ${radii.map(px).join(" ")})`;
}

export default function LumiOS() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const wallHostRef = useRef<HTMLDivElement>(null);
  const lockRef = useRef<HTMLDivElement>(null);
  const homeRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const bootRef = useRef<HTMLDivElement>(null);
  const ccPanelRef = useRef<HTMLDivElement>(null);
  const ccScrimRef = useRef<HTMLDivElement>(null);

  const wallRef = useRef<Wallpaper | null>(null);
  const soundRef = useRef<OsSound | null>(null);
  const phaseRef = useRef<"lock" | "home">("lock");
  const openedRef = useRef<Opened | null>(null);
  const ccOpenRef = useRef(false);
  const busyRef = useRef(false);
  const closingRef = useRef(false);
  const keyRef = useRef(0);
  const originRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const quickOriginRef = useRef<HTMLElement | null>(null);
  const bannerShownRef = useRef(false);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pullCleanupRef = useRef<(() => void) | null>(null);
  const suppressCcClickRef = useRef(false);
  const lockDrag = useRef<{ id: number; y0: number; lastY: number; lastT: number; v: number; active: boolean } | null>(null);
  const sheetDrag = useRef<{ id: number; y0: number; mode: "down" | "up"; active: boolean } | null>(null);

  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<"lock" | "home">("lock");
  const [booting, setBooting] = useState(true);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [ccOpen, setCcOpen] = useState(false);
  const [quick, setQuick] = useState<QuickState | null>(null);
  const [banner, setBanner] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [soundOn, setSoundOn] = useState(true);
  const [hud, setHud] = useState<number | null>(null);
  const [sleeping, setSleeping] = useState(false);
  const [screenSize, setScreenSize] = useState({ w: 360, h: 760 });
  const clock = useClock();

  /* ------------------------------------------------------------ helpers */

  const later = useCallback((fn: () => void, ms: number) => {
    const timers = timersRef.current;
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  }, []);

  /** An element's box in the screen's own coordinates (the screen may be tilted or scaled). */
  const rectOf = useCallback((el: Element): Rect | null => {
    const screen = screenRef.current;
    if (!screen) return null;
    const s = screen.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const k = s.width ? screen.offsetWidth / s.width : 1;
    return { x: (r.left - s.left) * k, y: (r.top - s.top) * k, w: r.width * k, h: r.height * k };
  }, []);

  const press = useCallback(() => soundRef.current?.tap(), []);

  /* ------------------------------------------------------------ lifecycle */

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    const timers = timersRef.current;
    const hudTimer = hudTimerRef;
    const pull = pullCleanupRef;
    return () => {
      cancelAnimationFrame(id);
      timers.forEach(clearTimeout);
      timers.clear();
      if (hudTimer.current) clearTimeout(hudTimer.current);
      pull.current?.();
    };
  }, []);

  // Sound: created now, but the AudioContext only starts on the first gesture.
  useEffect(() => {
    const s = new OsSound();
    soundRef.current = s;
    const wake = () => s.ensure();
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("keydown", wake, true);
    return () => {
      window.removeEventListener("pointerdown", wake, true);
      window.removeEventListener("keydown", wake, true);
      s.dispose();
      soundRef.current = null;
    };
  }, []);

  // Wallpaper: a fresh canvas per mount, so a disposed (lost) context is never reused.
  useEffect(() => {
    const host = wallHostRef.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    canvas.className = styles.wallCanvas;
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    let wall: Wallpaper | null = null;
    try {
      wall = new Wallpaper(canvas, {
        reducedMotion: prefersReducedMotion(),
        maxDpr: window.matchMedia("(max-width: 600px)").matches ? 1.5 : 2,
        onFail: () => {
          canvas.remove();
          wallRef.current = null;
        },
      });
    } catch {
      wall = null;
    }
    if (!wall) {
      canvas.remove();
      return;
    }
    wallRef.current = wall;
    wall.setLocked(phaseRef.current === "lock", true);
    wall.start();
    return () => {
      wall?.dispose();
      canvas.remove();
      wallRef.current = null;
    };
  }, []);

  // Keep the screen's size in state for overlays that position themselves inside it.
  useEffect(() => {
    const screen = screenRef.current;
    if (!screen) return;
    const ro = new ResizeObserver(() => setScreenSize({ w: screen.offsetWidth, h: screen.offsetHeight }));
    ro.observe(screen);
    return () => ro.disconnect();
  }, []);

  // Boot: the first visit in a session gets the wordmark moment (at most 1.2 s, skippable).
  useEffect(() => {
    let seen = false;
    try {
      seen = window.sessionStorage.getItem(BOOT_KEY) === "1";
    } catch {
      seen = false;
    }
    if (seen || prefersReducedMotion()) {
      const id = requestAnimationFrame(() => setBooting(false));
      return () => cancelAnimationFrame(id);
    }
    const boot = bootRef.current;
    if (!boot) return;
    const lockItems = lockRef.current ? Array.from(lockRef.current.querySelectorAll("[data-lock-in]")) : [];
    const skip = () => tl.progress(1);
    const detach = () => {
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
    const tl = gsap.timeline({
      onComplete: () => {
        detach();
        try {
          window.sessionStorage.setItem(BOOT_KEY, "1");
        } catch {
          /* storage can be unavailable in a sandbox; the boot simply plays again */
        }
        setBooting(false);
      },
    });
    tl.fromTo(
      boot.querySelector("[data-boot-mark]"),
      { scale: 0.5, rotate: -100, opacity: 0 },
      { scale: 1, rotate: 0, opacity: 1, duration: 0.72, ease: spring(0.66, 11) },
      0,
    )
      .fromTo(boot.querySelector("[data-boot-word]"), { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.5, ease: "power3.out" }, 0.16)
      .fromTo(boot.querySelector("[data-boot-bar]"), { scaleX: 0 }, { scaleX: 1, duration: 0.74, ease: "power2.inOut" }, 0.12)
      .to(boot, { opacity: 0, duration: 0.28, ease: "power1.out" }, 0.92);
    if (lockItems.length) {
      tl.fromTo(lockItems, { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.6, ease: spring(0.8, 11), stagger: 0.05 }, 0.86);
    }
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    return () => {
      tl.kill();
      detach();
    };
  }, []);

  // Tilt toward the cursor on desktop. CSS reads --tx/--ty from the wrapper.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || prefersReducedMotion()) return;
    const fine = window.matchMedia("(min-width: 601px) and (hover: hover) and (pointer: fine)");
    let tx = 0;
    let ty = 0;
    let x = 0;
    let y = 0;
    let raf = 0;
    let last = -1;
    const loop = (now: number) => {
      const dt = last < 0 ? 0.016 : Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const k = 1 - Math.exp(-dt * 5);
      x += (tx - x) * k;
      y += (ty - y) * k;
      wrap.style.setProperty("--tx", x.toFixed(3));
      wrap.style.setProperty("--ty", y.toFixed(3));
      if (Math.abs(tx - x) > 0.005 || Math.abs(ty - y) > 0.005) raf = requestAnimationFrame(loop);
      else {
        raf = 0;
        last = -1;
      }
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(loop);
    };
    const onMove = (e: PointerEvent) => {
      if (!fine.matches || e.pointerType !== "mouse") return;
      const r = wrap.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      const k = inside ? 0.3 : 1;
      ty = (e.clientX / window.innerWidth - 0.5) * 13 * k;
      tx = -(e.clientY / window.innerHeight - 0.5) * 9 * k;
      kick();
    };
    const onLeave = () => {
      tx = 0;
      ty = 0;
      kick();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      wrap.style.removeProperty("--tx");
      wrap.style.removeProperty("--ty");
    };
  }, []);

  /* ------------------------------------------------------------ phases */

  const unlock = useCallback(
    (after?: () => void) => {
      if (phaseRef.current !== "lock" || busyRef.current) return;
      const lock = lockRef.current;
      const home = homeRef.current;
      const screen = screenRef.current;
      if (!lock || !home || !screen) return;
      busyRef.current = true;
      phaseRef.current = "home";
      setPhase("home");
      soundRef.current?.unlock();
      wallRef.current?.setLocked(false);
      const items = home.querySelectorAll("[data-arrive]");
      const release = () => {
        busyRef.current = false;
        after?.();
      };
      if (prefersReducedMotion()) {
        gsap.to(lock, { opacity: 0, duration: 0.2 });
        gsap.fromTo(items, { opacity: 0 }, { opacity: 1, duration: 0.25 });
        later(release, 260);
        return;
      }
      const H = screen.offsetHeight;
      const tl = gsap.timeline();
      tl.to(lock, { y: -H, opacity: 0, duration: 0.46, ease: "power2.in" }, 0).fromTo(
        items,
        { opacity: 0, scale: 0.42, y: 46 },
        { opacity: 1, scale: 1, y: 0, duration: 0.9, ease: spring(0.62, 12), stagger: { each: 0.016, from: "center" } },
        0.16,
      );
      tl.call(release, [], after ? 0.62 : 0.5);
    },
    [later],
  );

  const lockPhone = useCallback(() => {
    if (phaseRef.current === "lock" || busyRef.current) return;
    busyRef.current = true;
    setCcOpen(false);
    setQuick(null);
    setBanner(false);
    soundRef.current?.lock();
    setSleeping(true);
    later(() => {
      if (openedRef.current) {
        openedRef.current = null;
        closingRef.current = false;
        setOpened(null);
        wallRef.current?.setPaused(false);
      }
      const home = homeRef.current;
      if (home) gsap.set(home, { clearProps: "transform,opacity" });
      phaseRef.current = "lock";
      setPhase("lock");
      wallRef.current?.setLocked(true, true);
      if (lockRef.current) gsap.set(lockRef.current, { y: 0, opacity: 1 });
      setSleeping(false);
      busyRef.current = false;
    }, 360);
  }, [later]);

  /* ------------------------------------------------------------ apps */

  const openApp = useCallback(
    (id: string, el: HTMLElement | null) => {
      const app = allApps[id];
      if (!app || app.external || busyRef.current || openedRef.current) return;
      const tile = el?.querySelector("[data-tile]") ?? el;
      originRef.current = el;
      const from = tile ? rectOf(tile) : null;
      soundRef.current?.open();
      setQuick(null);
      setCcOpen(false);
      setBanner(false);
      keyRef.current += 1;
      const next = { id, from, key: keyRef.current };
      openedRef.current = next;
      setOpened(next);
    },
    [rectOf],
  );

  // The zoom: the sheet's clip grows out of the icon while its content scales into place.
  useLayoutEffect(() => {
    if (!opened) {
      const el = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (el?.isConnected && !el.closest("[inert]")) el.focus({ preventScroll: true });
      return;
    }
    const sheet = sheetRef.current;
    const screen = screenRef.current;
    if (!sheet || !screen) return;
    const home = homeRef.current;
    const content = sheet.querySelector<HTMLElement>("[data-sheet-content]");
    const cover = sheet.querySelector<HTMLElement>("[data-sheet-cover]");
    const focusTarget = sheet.querySelector<HTMLElement>("[data-autofocus]");
    const W = screen.offsetWidth;
    const H = screen.offsetHeight;
    const R = parseFloat(getComputedStyle(screen).borderTopLeftRadius) || 0;
    const f = opened.from ?? { x: W / 2 - 30, y: H / 2 - 30, w: 60, h: 60 };
    const origin = originRef.current;
    const fromEl = opened.from && origin ? (origin.querySelector("[data-tile]") ?? origin) : null;
    const fromLeaf = radiiOf(fromEl, f.w);
    busyRef.current = true;
    const done = () => {
      busyRef.current = false;
      wallRef.current?.setPaused(true);
    };

    if (prefersReducedMotion()) {
      gsap.set(cover, { opacity: 0 });
      const tween = gsap.fromTo(sheet, { opacity: 0 }, { opacity: 1, duration: 0.18, onComplete: done });
      focusTarget?.focus({ preventScroll: true });
      return () => {
        tween.kill();
      };
    }

    gsap.set(sheet, { clipPath: insetOf(f, W, H, fromLeaf), opacity: 1, y: 0, scale: 1 });
    gsap.set(cover, { opacity: 1 });
    gsap.set(content, { opacity: 0, scale: 0.88, transformOrigin: `${f.x + f.w / 2}px ${f.y + f.h / 2}px` });
    const tl = gsap.timeline({ onComplete: done });
    tl.to(sheet, { clipPath: insetOf({ x: 0, y: 0, w: W, h: H }, W, H, [R, R, R, R]), duration: 0.62, ease: spring(0.86, 10.5) }, 0)
      .to(cover, { opacity: 0, duration: 0.26, ease: "power1.out" }, 0.18)
      .to(content, { opacity: 1, scale: 1, duration: 0.55, ease: spring(0.9, 11) }, 0.1);
    if (home) tl.to(home, { scale: 0.9, opacity: 0.35, duration: 0.5, ease: "power2.out" }, 0);
    focusTarget?.focus({ preventScroll: true });
    return () => {
      tl.kill();
    };
  }, [opened]);

  const closeApp = useCallback(() => {
    const current = openedRef.current;
    if (!current || closingRef.current) return;
    closingRef.current = true;
    const sheet = sheetRef.current;
    const screen = screenRef.current;
    const home = homeRef.current;
    soundRef.current?.close();
    wallRef.current?.setPaused(false);
    const finish = () => {
      closingRef.current = false;
      busyRef.current = false;
      openedRef.current = null;
      restoreFocusRef.current = originRef.current;
      setOpened(null);
      if (home) gsap.set(home, { clearProps: "transform,opacity" });
    };
    if (!sheet || !screen || prefersReducedMotion()) {
      if (sheet) gsap.to(sheet, { opacity: 0, duration: 0.16, onComplete: finish });
      else finish();
      return;
    }
    busyRef.current = true;
    const W = screen.offsetWidth;
    const H = screen.offsetHeight;

    // Land on the app's icon if it is on screen, otherwise shrink away in the middle.
    let target: Rect | null = null;
    let targetEl: Element | null = null;
    if (home) {
      const prevScale = gsap.getProperty(home, "scale");
      gsap.set(home, { scale: 1 });
      const origin = originRef.current;
      const candidates = [
        origin?.isConnected && home.contains(origin) ? (origin.querySelector("[data-tile]") ?? origin) : null,
        home.querySelector(`[data-app-id="${current.id}"] [data-tile]`),
      ];
      for (const el of candidates) {
        const r = el ? rectOf(el) : null;
        if (r && r.x > -2 && r.x + r.w < W + 2 && r.y > 0 && r.y + r.h < H) {
          target = r;
          targetEl = el;
          break;
        }
      }
      gsap.set(home, { scale: prevScale });
    }
    const content = sheet.querySelector<HTMLElement>("[data-sheet-content]");
    const cover = sheet.querySelector<HTMLElement>("[data-sheet-cover]");
    const tl = gsap.timeline({ onComplete: finish });
    if (target) {
      tl.to(content, { opacity: 0, duration: 0.16, ease: "power1.in" }, 0)
        .to(cover, { opacity: 1, duration: 0.2, ease: "power1.out" }, 0.03)
        .to(sheet, { clipPath: insetOf(target, W, H, radiiOf(targetEl, target.w)), y: 0, scale: 1, duration: 0.48, ease: "power3.inOut" }, 0.02);
    } else {
      tl.to(sheet, { opacity: 0, scale: 0.86, y: 0, duration: 0.32, ease: "power2.in" }, 0);
    }
    if (home) tl.to(home, { scale: 1, opacity: 1, duration: 0.55, ease: spring(0.8, 10) }, 0.08);
  }, [rectOf]);

  /* ------------------------------------------------------------ quick actions, control centre */

  const openQuick = useCallback(
    (id: string, el: HTMLElement) => {
      if (busyRef.current || openedRef.current) return;
      const tile = el.querySelector("[data-tile]") ?? el;
      const rect = rectOf(tile);
      if (!rect) return;
      quickOriginRef.current = el;
      soundRef.current?.press();
      setQuick({ id, rect });
    },
    [rectOf],
  );

  const closeQuick = useCallback(() => {
    setQuick(null);
    quickOriginRef.current?.focus({ preventScroll: true });
  }, []);

  const animateCc = useCallback((open: boolean) => {
    const panel = ccPanelRef.current;
    const scrim = ccScrimRef.current;
    if (!panel || !scrim) return;
    const reduce = prefersReducedMotion();
    gsap.to(panel, {
      y: 0,
      yPercent: open ? 0 : -112,
      duration: reduce ? 0 : open ? 0.62 : 0.34,
      ease: open ? spring(0.78, 11) : "power2.in",
      overwrite: true,
    });
    gsap.to(scrim, { opacity: open ? 1 : 0, duration: reduce ? 0 : 0.3, overwrite: true });
  }, []);

  useEffect(() => {
    ccOpenRef.current = ccOpen;
    animateCc(ccOpen);
    if (ccOpen) ccPanelRef.current?.querySelector<HTMLElement>("[data-cc-first]")?.focus({ preventScroll: true });
  }, [ccOpen, animateCc]);

  const toggleCc = () => {
    if (suppressCcClickRef.current) {
      suppressCcClickRef.current = false;
      return;
    }
    soundRef.current?.tap();
    setCcOpen((v) => !v);
  };

  /** Pull the control centre down from the status glyphs. */
  const onPullStart = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const panel = ccPanelRef.current;
    const scrim = ccScrimRef.current;
    if (!panel || !scrim) return;
    const id = e.pointerId;
    const y0 = e.clientY;
    const startOpen = ccOpenRef.current;
    let active = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dy = ev.clientY - y0;
      if (!active) {
        if (Math.abs(dy) < 10) return;
        active = true;
      }
      const h = panel.offsetHeight + 16;
      const p = Math.max(0, Math.min(1, (startOpen ? 1 : 0) + dy / h));
      gsap.set(panel, { y: 0, yPercent: -112 + 112 * p });
      gsap.set(scrim, { opacity: p });
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      cleanup();
      if (!active) return;
      suppressCcClickRef.current = true;
      later(() => {
        suppressCcClickRef.current = false;
      }, 50);
      const dy = ev.clientY - y0;
      const next = startOpen ? dy > -60 : dy > 70;
      if (next === ccOpenRef.current) animateCc(next);
      else setCcOpen(next);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      pullCleanupRef.current = null;
    };
    pullCleanupRef.current?.();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    pullCleanupRef.current = cleanup;
  };

  /* ------------------------------------------------------------ settings */

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    const s = soundRef.current;
    if (s) {
      s.ensure();
      s.enabled = next;
      if (next) s.toggle(true);
    }
  };

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    wallRef.current?.setLight(next === "light");
    soundRef.current?.tap();
  };

  const copyEmail = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(site.email);
      soundRef.current?.tap();
      return true;
    } catch {
      return false;
    }
  }, []);

  const onVolume = (delta: number) => {
    const s = soundRef.current;
    if (!s) return;
    s.ensure();
    s.setVolume(Math.round((s.getVolume() + delta) * 10) / 10);
    if (delta > 0 && !soundOn) {
      setSoundOn(true);
      s.enabled = true;
    }
    s.tap();
    setHud(s.getVolume());
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    hudTimerRef.current = setTimeout(() => setHud(null), 1300);
  };

  const onPower = () => {
    if (phaseRef.current === "home") lockPhone();
    else {
      soundRef.current?.tap();
      const lock = lockRef.current;
      if (lock) gsap.fromTo(lock, { opacity: 0.25 }, { opacity: 1, duration: 0.4, ease: "power2.out" });
    }
  };

  const onNote = (appId: string) => {
    unlock(() => {
      const el = homeRef.current?.querySelector<HTMLElement>(`[data-app-id="${appId}"]`) ?? null;
      openApp(appId, el);
    });
  };

  /* ------------------------------------------------------------ banner and keys */

  // After a quiet spell on the home screen, one notification about availability (once per visit).
  useEffect(() => {
    if (booting || phase !== "home" || opened || ccOpen || quick || bannerShownRef.current) return;
    const screen = screenRef.current;
    let t: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        bannerShownRef.current = true;
        setBanner(true);
        soundRef.current?.notify();
      }, IDLE_MS);
    };
    arm();
    screen?.addEventListener("pointerdown", arm);
    window.addEventListener("keydown", arm);
    return () => {
      if (t) clearTimeout(t);
      screen?.removeEventListener("pointerdown", arm);
      window.removeEventListener("keydown", arm);
    };
  }, [booting, phase, opened, ccOpen, quick]);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(false), 9000);
    return () => clearTimeout(t);
  }, [banner]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (booting) return;
      if (e.key === "Escape") {
        if (quick) {
          e.preventDefault();
          closeQuick();
        } else if (ccOpenRef.current) {
          e.preventDefault();
          setCcOpen(false);
        } else if (banner) setBanner(false);
        else if (openedRef.current) {
          e.preventDefault();
          closeApp();
        }
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "Enter" && phaseRef.current === "lock") {
        const active = document.activeElement as HTMLElement | null;
        const onControl = active && active !== document.body && active.closest("a, button, input, textarea, select");
        if (onControl && !active.closest("[data-unlock]")) return;
        e.preventDefault();
        unlock();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [booting, quick, banner, closeApp, closeQuick, unlock]);

  /* ------------------------------------------------------------ gestures */

  const onScreenPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const wall = wallRef.current;
    const screen = screenRef.current;
    if (!wall || !screen) return;
    const r = screen.getBoundingClientRect();
    wall.setPointer((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };

  const onScreenPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const wall = wallRef.current;
    const screen = screenRef.current;
    if (!wall || !screen || openedRef.current) return;
    const r = screen.getBoundingClientRect();
    wall.ripple((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };

  const lockHandlers = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || busyRef.current) return;
      lockDrag.current = { id: e.pointerId, y0: e.clientY, lastY: e.clientY, lastT: e.timeStamp, v: 0, active: false };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const d = lockDrag.current;
      const lock = lockRef.current;
      if (!d || !lock || d.id !== e.pointerId) return;
      const dy = Math.min(0, e.clientY - d.y0);
      if (!d.active) {
        if (dy > -10) return;
        d.active = true;
        try {
          lock.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      const dt = Math.max(1, e.timeStamp - d.lastT);
      d.v = (e.clientY - d.lastY) / dt;
      d.lastY = e.clientY;
      d.lastT = e.timeStamp;
      gsap.set(lock, { y: dy, opacity: Math.max(0.15, 1 + dy / (lock.offsetHeight * 0.8)) });
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
      const d = lockDrag.current;
      lockDrag.current = null;
      const lock = lockRef.current;
      if (!d || !lock || !d.active) return;
      const dy = Math.min(0, e.clientY - d.y0);
      if (dy < -lock.offsetHeight * 0.2 || d.v < -0.45) unlock();
      else gsap.to(lock, { y: 0, opacity: 1, duration: 0.6, ease: spring(0.7, 12) });
    },
  };

  const onSheetPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || busyRef.current) return;
    const handle = (e.target as HTMLElement).closest("[data-drag-close]");
    if (!handle) return;
    sheetDrag.current = { id: e.pointerId, y0: e.clientY, mode: handle.hasAttribute("data-sheet-bar") ? "up" : "down", active: false };
  };
  const onSheetPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = sheetDrag.current;
    const sheet = sheetRef.current;
    if (!d || !sheet || d.id !== e.pointerId) return;
    const raw = e.clientY - d.y0;
    const dy = d.mode === "down" ? Math.max(0, raw) : Math.min(0, raw);
    if (!d.active) {
      if (Math.abs(dy) < 10) return;
      d.active = true;
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    const p = Math.min(1, Math.abs(dy) / sheet.offsetHeight);
    gsap.set(sheet, { y: d.mode === "down" ? dy * 0.8 : dy * 0.35, scale: 1 - p * 0.3 });
  };
  const onSheetPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = sheetDrag.current;
    sheetDrag.current = null;
    const sheet = sheetRef.current;
    if (!d || !sheet || !d.active) return;
    if (Math.abs(e.clientY - d.y0) > sheet.offsetHeight * 0.14) closeApp();
    else gsap.to(sheet, { y: 0, scale: 1, duration: 0.5, ease: spring(0.75, 12) });
  };

  /* ------------------------------------------------------------ render */

  const openedApp = opened ? allApps[opened.id] : null;
  const quickApp = quick ? allApps[quick.id] : null;
  const screenStyle = openedApp ? ({ "--status-ink": openedApp.tone.ink } as CSSProperties) : undefined;
  const hint =
    phase === "lock"
      ? "Swipe up on the screen, or press Enter, to unlock."
      : opened
        ? "Swipe down on the top bar, press Esc or tap the home bar to go back."
        : "Click an app to open it. Hold one for quick actions. Arrow keys move between apps.";

  return (
    <div
      className={`${styles.root} ${funnel.variable} ${figtree.variable}`}
      data-variation="os"
      data-theme={theme}
      data-phase={phase}
    >
      <noscript>
        <style>{NO_JS_CSS}</style>
      </noscript>

      <header className={styles.topbar}>
        <span className={styles.brand}>
          <LumiMark gradientId="lumi-brand-ring" className={styles.brandMark} />
          LumiOS
          <span className={styles.brandNote}>Portfolio of {site.name}</span>
        </span>
        <button type="button" className={styles.soundBtn} aria-pressed={soundOn} onClick={toggleSound}>
          <span className={styles.soundBars} data-on={soundOn || undefined} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {soundOn ? "Sound on" : "Sound off"}
        </button>
      </header>

      <main className={styles.stage}>
        <h1 className={styles.name}>
          <span>{site.firstName}</span> <span>{site.lastName}</span>
        </h1>

        <div className={styles.sideL}>
          <p className={styles.role}>{site.role}</p>
          <p className={styles.lede}>{intro.lede}</p>
        </div>

        <div className={styles.sideR}>
          <p className={styles.nowLine}>
            {experience.role} at {experience.company}, a {experience.employer} product.
          </p>
          <p className={styles.period}>{experience.period}</p>
          <a className={styles.email} href={`mailto:${site.email}`}>
            {site.email}
          </a>
          <ul className={styles.links}>
            {Object.values(site.links).map((l) => (
              <li key={l.href}>
                <a href={l.href} target="_blank" rel="noopener noreferrer">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
          <p className={styles.avail}>
            <span className={styles.availDot} aria-hidden="true" />
            {site.availability}
          </p>
        </div>

        <p className={styles.hint} aria-live="polite">
          {hint}
        </p>

        <div ref={wrapRef} className={styles.deviceWrap}>
          <div className={styles.device}>
            <button
              type="button"
              className={`${styles.hwBtn} ${styles.hwPower}`}
              aria-label={phase === "lock" ? "Wake the screen" : "Lock the phone"}
              onClick={onPower}
            />
            <button type="button" className={`${styles.hwBtn} ${styles.hwVolUp}`} aria-label="Volume up" onClick={() => onVolume(0.1)} />
            <button type="button" className={`${styles.hwBtn} ${styles.hwVolDown}`} aria-label="Volume down" onClick={() => onVolume(-0.1)} />
            <span className={styles.lens} aria-hidden="true" />
            <span className={styles.led} data-on={phase === "lock" || banner || undefined} aria-hidden="true" />

            <div
              ref={screenRef}
              className={styles.screen}
              style={screenStyle}
              role="region"
              aria-label="LumiOS phone screen"
              onPointerMove={onScreenPointerMove}
              onPointerDown={onScreenPointerDown}
            >
              <div ref={wallHostRef} className={styles.wall} aria-hidden="true" />
              <span className={styles.grain} aria-hidden="true" />

              <Home
                homeRef={homeRef}
                inert={mounted && (phase === "lock" || !!opened || ccOpen || !!quick)}
                clock={clock}
                onOpen={openApp}
                onQuick={openQuick}
                onPress={press}
                onCopyEmail={copyEmail}
              />

              <Lock
                lockRef={lockRef}
                inert={mounted && (phase !== "lock" || ccOpen)}
                clock={clock}
                onUnlock={() => unlock()}
                onNote={onNote}
                drag={lockHandlers}
              />

              {opened && openedApp && (
                <div
                  ref={sheetRef}
                  className={styles.sheet}
                  role="dialog"
                  aria-modal="true"
                  aria-label={openedApp.label}
                  inert={ccOpen}
                  onPointerDown={onSheetPointerDown}
                  onPointerMove={onSheetPointerMove}
                  onPointerUp={onSheetPointerUp}
                  onPointerCancel={onSheetPointerUp}
                >
                  <Sheet key={opened.key} app={openedApp} onClose={closeApp} onCopyEmail={copyEmail} />
                </div>
              )}

              <StatusBar
                clock={clock}
                ccOpen={ccOpen}
                onToggleCc={toggleCc}
                onPullStart={onPullStart}
                onEmail={() => openApp("mail", null)}
              />

              <Banner
                show={banner}
                onEmail={() => {
                  setBanner(false);
                  openApp("mail", null);
                }}
                onDismiss={() => setBanner(false)}
              />

              <ControlCentre
                open={ccOpen}
                panelRef={ccPanelRef}
                scrimRef={ccScrimRef}
                clock={clock}
                soundOn={soundOn}
                theme={theme}
                onSound={toggleSound}
                onTheme={toggleTheme}
                onCopy={copyEmail}
                onLock={lockPhone}
                onClose={() => setCcOpen(false)}
              />

              {quick && quickApp && (
                <QuickActions
                  app={quickApp}
                  rect={quick.rect}
                  screenW={screenSize.w}
                  screenH={screenSize.h}
                  onClose={closeQuick}
                  onCopy={copyEmail}
                  onOpen={() => {
                    const origin = quickOriginRef.current;
                    setQuick(null);
                    openApp(quick.id, origin);
                  }}
                />
              )}

              <VolumeHud level={hud} />
              <span className={styles.homeBar} data-hidden={phase === "lock" || !!opened || undefined} aria-hidden="true" />
              <span className={styles.sleep} data-on={sleeping || undefined} aria-hidden="true" />
              {booting && <Boot bootRef={bootRef} />}
              <span className={styles.glare} aria-hidden="true" />
            </div>
          </div>
          <span className={styles.shadow} aria-hidden="true" />
        </div>
      </main>
    </div>
  );
}
