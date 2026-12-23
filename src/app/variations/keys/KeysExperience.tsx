"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { about, capabilities, experience, intro, site } from "@/content/site";
import { featuredProjects, projects, type Project } from "@/content/projects";
import { mono, sans } from "./fonts";
import styles from "./keys.module.css";
import type { KeyboardScene } from "./_scene/KeyboardScene";
import { charToCode, type KeyDef } from "./_scene/layout";
import Palette, { type Command } from "./Palette";
import FallbackBoard, { type BoardHandle } from "./FallbackBoard";

const NAME = site.name;
const SECTIONS = [
  { id: "work", label: "Work" },
  { id: "experience", label: "Experience" },
  { id: "about", label: "About" },
  { id: "contact", label: "Contact" },
] as const;

type GlState = "loading" | "ready" | "failed";
type Board = BoardHandle & { unlockAudio?: () => void };

function search(q: string): Project[] {
  const tokens = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return featuredProjects;
  return projects
    .map((p) => {
      const name = p.name.toLowerCase();
      const hay = [p.name, p.tagline, p.category, p.kind, ...p.stack].join(" ").toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) return null;
      const score = (name.startsWith(tokens[0]) ? 4 : 0) + (name.includes(tokens[0]) ? 2 : 0) + (p.featured ? 1 : 0);
      return { p, score };
    })
    .filter((x): x is { p: Project; score: number } => !!x)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.p);
}

const prefersReduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Probe for WebGL before loading three.js, so a browser without it goes straight to the flat board. */
function webglAvailable() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

const countLabel = (n: number) => (n === 1 ? "1 project matches" : `${n} projects match`);

function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor" />
      {on ? (
        <path
          d="M13 7.2a4 4 0 0 1 0 5.6M15.3 5a7 7 0 0 1 0 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ) : (
        <path d="m13 7.5 5 5m0-5-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      )}
    </svg>
  );
}

export default function KeysExperience() {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const sceneRef = useRef<KeyboardScene | null>(null);
  const fallbackRef = useRef<BoardHandle | null>(null);
  const lastKeydown = useRef(0);
  const timers = useRef<Set<number>>(new Set());
  const introTimers = useRef<number[]>([]);
  const measureInset = useRef<() => void>(() => {});

  const [gl, setGl] = useState<GlState>("loading");
  const [waited, setWaited] = useState(false);
  const [typed, setTyped] = useState(0);
  const [phase, setPhase] = useState<"intro" | "ready">("intro");
  const [query, setQuery] = useState("");
  const [sound, setSound] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [modKey, setModKey] = useState("⌘");
  const [promptVisible, setPromptVisible] = useState(true);

  const results = useMemo(() => search(query), [query]);

  // Latest values for the window listeners, which are registered once.
  const live = useRef({ query, phase, results, paletteOpen, sound });
  useEffect(() => {
    live.current = { query, phase, results, paletteOpen, sound };
  });

  const board = useCallback((): Board | null => sceneRef.current ?? fallbackRef.current, []);

  const later = useCallback((fn: () => void, ms: number) => {
    const t = window.setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  }, []);

  const finishIntro = useCallback(() => {
    introTimers.current.forEach((t) => clearTimeout(t));
    introTimers.current = [];
    setTyped(NAME.length);
    setPhase("ready");
  }, []);

  const jumpTo = useCallback((i: number) => {
    const section = document.getElementById(SECTIONS[i].id);
    if (!section) return;
    section.scrollIntoView({ behavior: prefersReduced() ? "auto" : "smooth", block: "start" });
    // A click on the 3D model arrives on pointerdown, before the browser moves focus for the
    // mousedown, so focus the heading a frame later or it would be taken straight back.
    const heading = section.querySelector<HTMLElement>("h2");
    requestAnimationFrame(() => heading?.focus({ preventScroll: true }));
  }, []);

  const openTop = useCallback(() => {
    const { query: q, results: r } = live.current;
    if (!q.trim() || !r.length) return;
    router.push(`/work/${r[0].slug}`);
  }, [router]);

  const mirrorInput = useCallback(
    (data: string | null, inputType: string) => {
      if (performance.now() - lastKeydown.current < 80) return;
      const b = board();
      if (!b) return;
      b.unlockAudio?.();
      if (inputType.startsWith("delete")) {
        b.tap("Backspace");
        return;
      }
      if (!data) return;
      for (const ch of data.slice(-3)) {
        const hit = charToCode(ch);
        if (hit) b.tap(hit.code);
      }
    },
    [board],
  );

  const copyEmail = useCallback(async () => {
    const b = board();
    b?.keyDown("MetaLeft");
    b?.tap("KeyC", 0.09);
    later(() => b?.keyUp("MetaLeft"), 170);
    try {
      await navigator.clipboard.writeText(site.email);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
    later(() => setCopy("idle"), 2400);
  }, [board, later]);

  const toggleSound = useCallback(() => {
    const next = !live.current.sound;
    setSound(next);
    try {
      window.localStorage.setItem("lumistro-keys-sound", next ? "on" : "off");
    } catch {
      // Storage can be unavailable in private or sandboxed contexts.
    }
    sceneRef.current?.setSound(next);
    if (next) sceneRef.current?.unlockAudio();
  }, []);

  // Clicks on the model act like typing.
  const keyClick = useRef<(def: KeyDef) => void>(() => {});
  useEffect(() => {
    keyClick.current = (def: KeyDef) => {
      if (def.kind === "macro" && def.macro != null) {
        jumpTo(def.macro);
        return;
      }
      if (live.current.phase === "intro") finishIntro();
      if (def.id === "Backspace") setQuery((q) => q.slice(0, -1));
      else if (def.id === "Escape") setQuery("");
      else if (def.id === "Enter") openTop();
      else if (def.char && /^[1-4]$/.test(def.char)) jumpTo(Number(def.char) - 1);
      else if (def.char) {
        const ch = def.char;
        setQuery((q) => (ch === " " && !q ? q : (q + ch).slice(0, 40)));
      }
    };
  });

  /* ------------------------------------------------------------------------------------------ */
  /* The 3D keyboard                                                                            */
  /* ------------------------------------------------------------------------------------------ */

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let cancelled = false;
    let scene: KeyboardScene | null = null;
    const load = webglAvailable() ? import("./_scene/KeyboardScene") : Promise.reject(new Error("WebGL unavailable"));
    load
      .then(({ KeyboardScene }) => {
        if (cancelled) return;
        try {
          scene = new KeyboardScene({
            container: el,
            mono: mono.style.fontFamily,
            reducedMotion: prefersReduced(),
            onKeyClick: (def) => keyClick.current(def),
            onReady: () => {
              if (!cancelled) setGl("ready");
            },
          });
          sceneRef.current = scene;
          measureInset.current();
          scene.setSound(live.current.sound);
          const h = heroRef.current?.offsetHeight ?? window.innerHeight;
          scene.setScroll(window.scrollY / Math.max(1, h * 0.75));
        } catch {
          scene = null;
          setGl("failed");
        }
      })
      .catch(() => {
        if (!cancelled) setGl("failed");
      });
    const slow = window.setTimeout(() => setWaited(true), 2600);
    return () => {
      cancelled = true;
      clearTimeout(slow);
      scene?.dispose();
      sceneRef.current = null;
    };
  }, []);

  // The name types itself once the keyboard is on screen.
  const introGo = gl !== "loading" || waited;
  useEffect(() => {
    if (!introGo || live.current.phase !== "intro") return;
    const list: number[] = [];
    const at = (ms: number, fn: () => void) => list.push(window.setTimeout(fn, ms));
    if (prefersReduced()) {
      at(0, () => {
        setTyped(NAME.length);
        setPhase("ready");
      });
    } else {
      let t = 450;
      NAME.split("").forEach((ch, i) => {
        const hit = charToCode(ch);
        if (hit?.shift) {
          at(t - 50, () => board()?.keyDown("ShiftLeft"));
          at(t + 120, () => board()?.keyUp("ShiftLeft"));
        }
        at(t, () => {
          if (hit) board()?.tap(hit.code, 0.07, 0.6);
          setTyped(i + 1);
        });
        t += ch === " " ? 250 : 86 + ((i * 7) % 5) * 15;
      });
      at(t + 300, () => setPhase("ready"));
    }
    introTimers.current = list;
    return () => list.forEach((x) => clearTimeout(x));
  }, [introGo, board]);

  /* ------------------------------------------------------------------------------------------ */
  /* Typing, shortcuts and the palette                                                          */
  /* ------------------------------------------------------------------------------------------ */

  useEffect(() => {
    const isField = (el: Element | null) =>
      !!el &&
      (el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el as HTMLElement).isContentEditable);
    const isControl = (el: Element | null) => !!el?.closest("a, button, summary, [role='button'], [role='option']");

    const onKeyDown = (e: KeyboardEvent) => {
      const root = rootRef.current;
      const active = document.activeElement;
      const inside = !active || active === document.body || active === document.documentElement || !!root?.contains(active);
      if (!inside) return;
      const field = isField(active);
      const ownField = active === searchRef.current || !!active?.closest("[data-palette]");
      // Someone else's text field: leave every keystroke alone.
      if (field && !ownField) return;

      const b = board();
      if (!e.repeat && b) {
        b.unlockAudio?.();
        if (b.keyDown(e.code)) lastKeydown.current = performance.now();
      }

      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      const L = live.current;
      if (L.paletteOpen || field || e.metaKey || e.ctrlKey || e.altKey) return;
      if (L.phase === "intro" && e.key.length === 1) finishIntro();

      if (/^[1-4]$/.test(e.key)) {
        e.preventDefault();
        jumpTo(Number(e.key) - 1);
        return;
      }
      const control = isControl(active);
      if (e.key === "Escape") {
        if (L.query) setQuery("");
        return;
      }
      if (e.key === "Backspace") {
        if (L.query) {
          e.preventDefault();
          setQuery((q) => q.slice(0, -1));
        }
        return;
      }
      if (e.key === "Enter") {
        if (!control && L.query) {
          e.preventDefault();
          openTop();
        }
        return;
      }
      if (e.key === " ") {
        if (control) return;
        if (L.query) {
          e.preventDefault();
          setQuery((q) => (q + " ").slice(0, 40));
        } else if (window.scrollY < window.innerHeight * 0.4) {
          // Let the spacebar be played in the hero instead of scrolling away from it.
          e.preventDefault();
        }
        return;
      }
      if (e.key.length === 1 && /\S/.test(e.key)) {
        e.preventDefault();
        setQuery((q) => (q + e.key).slice(0, 40));
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      // macOS swallows the keyup of any key pressed while ⌘ is held, so let go of everything.
      if (e.key === "Meta") board()?.releaseAll();
      else board()?.keyUp(e.code);
    };
    const onBlur = () => board()?.releaseAll();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [board, finishIntro, jumpTo, openTop]);

  // Scroll moves the keyboard from the hero to the side of the page (wide screens).
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const h = heroRef.current?.offsetHeight ?? window.innerHeight;
      sceneRef.current?.setScroll(window.scrollY / Math.max(1, h * 0.75));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  // Tell the scene where the hero copy ends (the search line plus its hint), so the keyboard
  // always sits below it. Search results may overlap the keyboard; the model must not jump.
  const promptLineRef = useRef<HTMLLabelElement>(null);
  useEffect(() => {
    const line = promptLineRef.current;
    const stage = stageRef.current;
    if (!line || !stage) return;
    const measure = () => {
      const s = stage.getBoundingClientRect();
      const t = line.getBoundingClientRect();
      const fixed = getComputedStyle(stage).position === "fixed";
      const lineBottom = t.bottom + window.scrollY + 44;
      const stageTop = fixed ? 0 : s.top + window.scrollY;
      sceneRef.current?.setHeroInset((lineBottom - stageTop) / Math.max(1, s.height));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(line);
    ro.observe(stage);
    measureInset.current = measure;
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = promptRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setPromptVisible(e.isIntersecting), { rootMargin: "-72px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem("lumistro-keys-sound");
    } catch {
      stored = null;
    }
    const mac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    const r = requestAnimationFrame(() => {
      if (stored === "off") {
        setSound(false);
        sceneRef.current?.setSound(false);
      }
      if (!mac) setModKey("Ctrl ");
    });
    return () => cancelAnimationFrame(r);
  }, []);

  useEffect(() => {
    const set = timers.current;
    return () => {
      set.forEach((t) => clearTimeout(t));
      set.clear();
      introTimers.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  const typeName = (name: string) => {
    if (sceneRef.current) sceneRef.current.typeText(name);
    else fallbackRef.current?.typeText(name);
  };

  const commands = useMemo<Command[]>(
    () => [
      ...SECTIONS.map(
        (s, i): Command => ({ id: `go-${s.id}`, group: "Go to", label: s.label, hint: `Press ${i + 1}`, kind: "action", run: () => jumpTo(i) }),
      ),
      { id: "copy", group: "Actions", label: "Copy email address", hint: site.email, kind: "action", run: () => void copyEmail() },
      ...Object.values(site.links).map(
        (l): Command => ({ id: l.label, group: "Actions", label: `Open ${l.label}`, hint: l.handle, kind: "link", href: l.href, external: true }),
      ),
      { id: "sound", group: "Actions", label: sound ? "Turn sound off" : "Turn sound on", kind: "action", run: toggleSound },
      ...projects.map(
        (p): Command => ({
          id: `p-${p.slug}`,
          group: "Projects",
          label: p.name,
          hint: p.tagline,
          keywords: `${p.stack.join(" ")} ${p.category}`,
          kind: "link",
          href: `/work/${p.slug}`,
        }),
      ),
    ],
    [jumpTo, copyEmail, sound, toggleSound],
  );

  const hint = (
    <p className={styles.hint}>
      <span className={styles.hintFine}>
        Type anything. Press <kbd>1</kbd>–<kbd>4</kbd> to jump, <kbd>{modKey}K</kbd> for everything.
      </span>
      <span className={styles.hintTouch}>Tap the keys, or search the work here.</span>
    </p>
  );

  return (
    <div
      ref={rootRef}
      className={`${styles.root} ${mono.variable} ${sans.variable}`}
      data-variation="keys"
      data-phase={phase}
      data-gl={gl}
    >
      <noscript>
        <style>{`.${styles.ghost}{color:inherit!important}.${styles.reveal}{opacity:1!important;transform:none!important}`}</style>
      </noscript>
      <div className={styles.backdrop} aria-hidden="true" />
      <div ref={stageRef} className={styles.stage} data-ready={gl === "ready"}>
        {gl === "failed" && <FallbackBoard ref={fallbackRef} />}
      </div>

      <header className={styles.bar}>
        <a
          href="#top"
          className={styles.brand}
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: prefersReduced() ? "auto" : "smooth" });
          }}
        >
          {site.name}
        </a>
        <nav className={styles.nav} aria-label="Sections">
          {SECTIONS.map((s, i) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className={styles.navLink}
              onClick={(e) => {
                e.preventDefault();
                jumpTo(i);
              }}
            >
              {s.label}
              <kbd className={styles.navKey} aria-hidden="true">
                {i + 1}
              </kbd>
            </a>
          ))}
        </nav>
        <div className={styles.tools}>
          <button type="button" className={styles.tool} onClick={() => setPaletteOpen(true)} aria-haspopup="dialog">
            <span className={styles.toolLabel}>Search</span>
            <kbd className={styles.toolKey}>{modKey}K</kbd>
          </button>
          <button type="button" className={styles.tool} onClick={toggleSound} aria-pressed={sound} aria-label="Key sounds">
            <SpeakerIcon on={sound} />
            <span className={styles.toolLabel} aria-hidden="true">
              {sound ? "Sound on" : "Sound off"}
            </span>
          </button>
        </div>
      </header>

      <main className={styles.content}>
        <section ref={heroRef} className={styles.hero} id="top" aria-labelledby="k-name">
          <p className={styles.srOnly}>
            A 3D mechanical keyboard fills this view. Typing on your own keyboard presses its keys, and what you type searches the projects.
          </p>
          <div className={styles.heroText}>
            <h1 id="k-name" className={styles.name} aria-label={NAME}>
              <span aria-hidden="true">
                <span className={styles.inked}>{NAME.slice(0, typed)}</span>
                {phase === "intro" && <span className={styles.caret} />}
                <span className={styles.ghost}>{NAME.slice(typed)}</span>
              </span>
            </h1>
            <div className={`${styles.heroMeta} ${styles.reveal}`}>
              <p className={styles.role}>{site.role}</p>
              <p className={styles.now}>
                Currently {experience.role.toLowerCase()} at {experience.company} ({experience.employer}), shipping the web
                platform, the API and the iOS and Android app.
              </p>
            </div>
            <div ref={promptRef} className={`${styles.promptWrap} ${styles.reveal}`}>
              <label ref={promptLineRef} className={styles.prompt}>
                <span className={styles.srOnly}>Search the work</span>
                <span className={styles.promptGlyph} aria-hidden="true">
                  /
                </span>
                <span className={styles.promptBox}>
                  <input
                    ref={searchRef}
                    className={styles.promptInput}
                    type="search"
                    value={query}
                    placeholder="Search the work…"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    enterKeyHint="go"
                    maxLength={40}
                    onChange={(e) => {
                      setQuery(e.target.value.slice(0, 40));
                      if (live.current.phase === "intro") finishIntro();
                      const ne = e.nativeEvent as InputEvent;
                      mirrorInput(ne.data ?? null, ne.inputType ?? "");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        openTop();
                      } else if (e.key === "Escape") {
                        setQuery("");
                        e.currentTarget.blur();
                      }
                    }}
                  />
                  <span className={styles.promptMirror} aria-hidden="true">
                    <span className={styles.mirrorText}>{query}</span>
                    <span className={styles.caret} />
                  </span>
                </span>
              </label>
              {query ? (
                <div className={styles.matches} aria-live="polite">
                  {results.length ? (
                    <>
                      <span className={styles.matchCount}>{countLabel(results.length)}</span>
                      <ul className={styles.matchList}>
                        {results.slice(0, 3).map((p, i) => (
                          <li key={p.slug}>
                            <Link href={`/work/${p.slug}`} className={styles.match} data-top={i === 0}>
                              {p.name}
                              {i === 0 && <kbd aria-label="Enter opens this">enter</kbd>}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <span className={styles.matchCount}>
                      No project matches “{query}”. Try Expo, Supabase or Paystack.
                    </span>
                  )}
                </div>
              ) : (
                hint
              )}
            </div>
          </div>
          <nav className={styles.macros} aria-label="Jump to a section">
            {SECTIONS.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className={styles.macro}
                onClick={() => {
                  board()?.unlockAudio?.();
                  board()?.tap(`Digit${i + 1}`, 0.1);
                  jumpTo(i);
                }}
              >
                <span className={styles.macroNum}>{i + 1}</span>
                <span className={styles.macroLabel}>{s.label}</span>
              </button>
            ))}
          </nav>
        </section>

        <section id="work" className={styles.section} aria-labelledby="k-work">
          <div className={styles.sectionHead}>
            <h2 id="k-work" className={styles.h2} tabIndex={-1}>
              Work
            </h2>
            <p className={styles.sectionNote}>
              {query ? `${countLabel(results.length)} “${query}”.` : "Selected projects. Type to search all of them by name or stack."}
            </p>
            {query && (
              <button type="button" className={styles.clear} onClick={() => setQuery("")}>
                Clear search
              </button>
            )}
          </div>
          {results.length ? (
            <ul className={styles.workList}>
              {results.map((p) => (
                <li key={p.slug}>
                  <Link
                    href={`/work/${p.slug}`}
                    className={styles.work}
                    onPointerEnter={(e) => e.pointerType === "mouse" && typeName(p.name)}
                    onFocus={() => typeName(p.name)}
                  >
                    <span className={styles.workShot}>
                      {p.image ? (
                        <Image
                          src={p.image.src}
                          alt={p.image.alt}
                          width={p.image.width}
                          height={p.image.height}
                          sizes="(max-width: 720px) 92vw, (max-width: 1100px) 40vw, 22vw"
                          className={styles.workImg}
                        />
                      ) : (
                        <span className={styles.workInitial} aria-hidden="true">
                          <span className={styles.workCap}>
                            <span className={styles.workCapTop}>{p.name.slice(0, 1)}</span>
                          </span>
                        </span>
                      )}
                    </span>
                    <span className={styles.workText}>
                      <span className={styles.workName}>{p.name}</span>
                      <span className={styles.workTag}>{p.tagline}</span>
                      <span className={styles.workStack}>
                        {p.year}, {p.stack.slice(0, 3).join(", ")}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles.empty}>
              <p>Nothing in the work matches “{query}”.</p>
              <p>
                Try a project name such as Board or Lagos Live, or a tool such as Expo, Supabase or Paystack.
              </p>
              <button type="button" className={styles.clear} onClick={() => setQuery("")}>
                Show selected projects
              </button>
            </div>
          )}
        </section>

        <section id="experience" className={styles.section} aria-labelledby="k-exp">
          <div className={styles.sectionHead}>
            <h2 id="k-exp" className={styles.h2} tabIndex={-1}>
              Experience
            </h2>
          </div>
          <article className={styles.job}>
            <header className={styles.jobHead}>
              <h3 className={styles.jobRole}>
                {experience.role}, {experience.company}
              </h3>
              <dl className={styles.jobFacts}>
                <div>
                  <dt>Employer</dt>
                  <dd>{experience.employer}</dd>
                </div>
                <div>
                  <dt>Period</dt>
                  <dd>{experience.period}</dd>
                </div>
                <div>
                  <dt>Location</dt>
                  <dd>{experience.location}</dd>
                </div>
              </dl>
            </header>
            <p className={styles.lead}>{experience.summary}</p>
            <figure className={styles.jobShots}>
              <Image
                src="/work/opinionmarket.webp"
                alt="The OpinionMarket website: live prediction markets on sports, politics and entertainment"
                width={1440}
                height={900}
                sizes="(max-width: 720px) 92vw, 48vw"
                className={styles.jobDesk}
              />
              <Image
                src="/work/opinionmarket-m.webp"
                alt="The OpinionMarket iOS and Android app"
                width={585}
                height={1266}
                sizes="(max-width: 720px) 30vw, 12vw"
                className={styles.jobPhone}
              />
            </figure>
            <ul className={styles.figures}>
              {experience.figures.map((f) => (
                <li key={f.label}>
                  <span className={styles.figValue}>{f.value}</span>
                  <span className={styles.figLabel}>{f.label}</span>
                </li>
              ))}
            </ul>
            <div className={styles.jobWork}>
              {experience.work.map((w) => (
                <div key={w.title} className={styles.jobItem}>
                  <h4 className={styles.h4}>{w.title}</h4>
                  <p>{w.body}</p>
                </div>
              ))}
            </div>
            <ul className={styles.jobLinks}>
              {experience.links.map((l) => (
                <li key={l.href}>
                  <a href={l.href} target="_blank" rel="noopener noreferrer" className={styles.inkLink}>
                    {l.label}
                  </a>
                  <span>{l.note}</span>
                </li>
              ))}
            </ul>
          </article>
        </section>

        <section id="about" className={styles.section} aria-labelledby="k-about">
          <div className={styles.sectionHead}>
            <h2 id="k-about" className={styles.h2} tabIndex={-1}>
              About
            </h2>
          </div>
          <p className={styles.aboutLead}>{intro.headline}</p>
          {about.map((para) => (
            <p key={para.slice(0, 24)} className={styles.lead}>
              {para}
            </p>
          ))}
          <div className={styles.caps}>
            {capabilities.map((c) => (
              <div key={c.area} className={styles.cap}>
                <h3 className={styles.h3}>{c.area}</h3>
                <p>{c.summary}</p>
                <ul className={styles.chips} aria-label={`${c.area} tools`}>
                  {c.tools.map((t) => (
                    <li key={t} className={styles.chip}>
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section id="contact" className={styles.section} aria-labelledby="k-contact">
          <div className={styles.sectionHead}>
            <h2 id="k-contact" className={styles.h2} tabIndex={-1}>
              Contact
            </h2>
          </div>
          <p className={styles.lead}>{site.availability}. Email is the quickest way to reach me, and I reply within a day.</p>
          <div className={styles.emailRow}>
            <a href={`mailto:${site.email}`} className={styles.email}>
              {site.email}
            </a>
            <button type="button" className={styles.copy} onClick={() => void copyEmail()} data-state={copy}>
              {copy === "copied" ? "Copied" : copy === "failed" ? "Select the address to copy it" : "Copy email"}
            </button>
          </div>
          <ul className={styles.socials}>
            {Object.values(site.links).map((l) => (
              <li key={l.href}>
                <a href={l.href} target="_blank" rel="noopener noreferrer" className={styles.social}>
                  <span className={styles.socialName}>{l.label}</span>
                  <span className={styles.socialHandle}>{l.handle}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <footer className={styles.footer}>
          <p>
            © 2026 {site.name}, {site.location}.
          </p>
          <p>The keyboard is modelled in three.js and every sound is synthesised in the browser.</p>
        </footer>
      </main>

      {query && !promptVisible && (
        <div className={styles.queryBar} role="status">
          <span className={styles.queryText}>
            <span aria-hidden="true">/ </span>
            {query}
          </span>
          <span className={styles.queryInfo}>
            {results.length ? `${countLabel(results.length)}. Enter opens ${results[0].name}.` : "No matches."}
          </span>
          <button type="button" className={styles.queryClear} onClick={() => setQuery("")}>
            Clear
          </button>
        </div>
      )}

      <Palette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
        onType={(data, type) => mirrorInput(data, type)}
      />
    </div>
  );
}
