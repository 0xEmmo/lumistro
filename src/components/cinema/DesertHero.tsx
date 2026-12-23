"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SpiceCanvas from "./SpiceCanvas";
import styles from "./cinema.module.css";

type Phase = "ambient" | "breach" | "ride";

type Shock = { id: number; x: number; y: number };

export default function DesertHero() {
  const heroRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLHeadingElement>(null);
  const loopRef = useRef<HTMLVideoElement>(null);
  const breachRef = useRef<HTMLVideoElement>(null);
  const rideRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<{
    ctx: AudioContext;
    master: GainNode;
    wind: AudioBufferSourceNode;
  } | null>(null);

  const target = useRef({ x: 0, y: 0 });
  const current = useRef({ x: 0, y: 0 });
  const taps = useRef<number[]>([]);
  const phaseRef = useRef<Phase>("ambient");

  const [phase, setPhase] = useState<Phase>("ambient");
  const [burst, setBurst] = useState(0);
  const [shocks, setShocks] = useState<Shock[]>([]);
  const [audioOn, setAudioOn] = useState(false);
  const [summoning, setSummoning] = useState(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const playSafe = (video: HTMLVideoElement | null) => {
    if (!video) return Promise.resolve();
    const attempt = video.play();
    if (attempt) return attempt.catch(() => undefined);
    return Promise.resolve();
  };

  const tremor = () => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.classList.remove(styles.stageTremor);
    void stage.offsetWidth;
    stage.classList.add(styles.stageTremor);
  };

  const spawnShock = (x: number, y: number) => {
    const id = Date.now() + Math.random();
    setShocks((prev) => [...prev.slice(-5), { id, x, y }]);
    window.setTimeout(() => {
      setShocks((prev) => prev.filter((shock) => shock.id !== id));
    }, 920);
  };

  const pulseThumper = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(46, audio.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(28, audio.ctx.currentTime + 0.55);
    gain.gain.setValueAtTime(0.0001, audio.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.55, audio.ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.ctx.currentTime + 0.7);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start();
    osc.stop(audio.ctx.currentTime + 0.72);
  };

  const returnToDesert = useCallback(() => {
    const loop = loopRef.current;
    const breach = breachRef.current;
    const ride = rideRef.current;
    phaseRef.current = "ambient";
    setPhase("ambient");
    setSummoning(false);
    if (breach) {
      breach.pause();
      breach.currentTime = 0;
    }
    if (ride) {
      ride.pause();
      ride.currentTime = 0;
    }
    playSafe(loop);
  }, []);

  const startRide = useCallback(() => {
    const ride = rideRef.current;
    const breach = breachRef.current;
    if (!ride) {
      returnToDesert();
      return;
    }
    if (breach) breach.pause();
    ride.currentTime = 0;
    phaseRef.current = "ride";
    setPhase("ride");
    void playSafe(ride).then(() => {
      if (ride.paused && phaseRef.current === "ride") returnToDesert();
    });
  }, [returnToDesert]);

  const summon = useCallback(() => {
    if (phaseRef.current !== "ambient") return;
    const breach = breachRef.current;
    if (!breach) return;
    setSummoning(true);
    setBurst((n) => n + 1);
    tremor();
    pulseThumper();
    const ride = rideRef.current;
    if (ride) {
      ride.preload = "auto";
      ride.load();
    }
    breach.currentTime = 0;
    phaseRef.current = "breach";
    setPhase("breach");
    void playSafe(breach).then(() => {
      if (breach.paused && phaseRef.current === "breach") returnToDesert();
    });
  }, [returnToDesert]);

  const registerTap = (clientX: number, clientY: number, targetEl: EventTarget | null) => {
    if (!(targetEl instanceof Element)) return;
    if (targetEl.closest("a, button")) return;
    const hero = heroRef.current;
    if (!hero) return;
    const rect = hero.getBoundingClientRect();
    spawnShock(clientX - rect.left, clientY - rect.top);
    tremor();
    pulseThumper();
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 1600), now];
    if (taps.current.length >= 3) {
      taps.current = [];
      summon();
    }
  };

  useEffect(() => {
    playSafe(loopRef.current);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;

    let raf = 0;
    const tick = () => {
      current.current.x += (target.current.x - current.current.x) * 0.08;
      current.current.y += (target.current.y - current.current.y) * 0.08;
      const rx = current.current.y * -7;
      const ry = current.current.x * 9;
      if (stageRef.current) {
        stageRef.current.style.transform = `perspective(1200px) rotateX(${rx}deg) rotateY(${ry}deg) scale(1.04)`;
      }
      if (markRef.current) {
        markRef.current.style.transform = `translate(${current.current.x * 18}px, calc(-50% + ${current.current.y * 14}px))`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const onMove = (event: PointerEvent) => {
      const hero = heroRef.current;
      if (!hero) return;
      const rect = hero.getBoundingClientRect();
      target.current.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      target.current.y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  useEffect(() => {
    if (phase === "breach") {
      const breach = breachRef.current;
      const duration = Number.isFinite(breach?.duration) ? breach!.duration : 8.1;
      const id = window.setTimeout(() => {
        if (phaseRef.current === "breach") startRide();
      }, (duration + 0.45) * 1000);
      return () => window.clearTimeout(id);
    }
    if (phase === "ride") {
      const ride = rideRef.current;
      const duration = Number.isFinite(ride?.duration) ? ride!.duration : 12.1;
      const id = window.setTimeout(() => {
        if (phaseRef.current === "ride") returnToDesert();
      }, (duration + 0.45) * 1000);
      return () => window.clearTimeout(id);
    }
  }, [phase, returnToDesert, startRide]);

  const toggleAudio = async () => {
    if (audioOn) {
      audioRef.current?.master.gain.setTargetAtTime(0.0001, audioRef.current.ctx.currentTime, 0.05);
      setAudioOn(false);
      return;
    }

    const ctx = audioRef.current?.ctx ?? new AudioContext();
    if (ctx.state === "suspended") await ctx.resume();

    if (!audioRef.current) {
      const master = ctx.createGain();
      master.gain.value = 0.0001;
      master.connect(ctx.destination);

      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      const wind = ctx.createBufferSource();
      wind.buffer = buffer;
      wind.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 420;
      filter.Q.value = 0.7;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.08;
      wind.connect(filter);
      filter.connect(windGain);
      windGain.connect(master);
      wind.start();
      audioRef.current = { ctx, master, wind };
    }

    audioRef.current.master.gain.setTargetAtTime(0.9, ctx.currentTime, 0.08);
    setAudioOn(true);
  };

  const cinema = phase !== "ambient";

  return (
    <section
      ref={heroRef}
      className={styles.hero}
      aria-label="The desert"
      onPointerDown={(event) => registerTap(event.clientX, event.clientY, event.target)}
    >
      <div ref={stageRef} className={styles.stage}>
        <video
          ref={loopRef}
          className={`${styles.videoLayer} ${phase === "ambient" ? styles.videoVisible : ""}`}
          poster="/dune/dune-hero-poster.jpg"
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
        >
          <source src="/dune/dune-hero-loop.mp4" type="video/mp4" />
        </video>
        <video
          ref={breachRef}
          className={`${styles.videoLayer} ${phase === "breach" ? styles.videoVisible : ""}`}
          poster="/dune/dune-hero-poster.jpg"
          muted
          playsInline
          preload="auto"
          data-hero-breach=""
          onEnded={startRide}
        >
          <source src="/dune/dune-sandworm-breach.mp4" type="video/mp4" />
        </video>
        <video
          ref={rideRef}
          className={`${styles.videoLayer} ${phase === "ride" ? styles.videoVisible : ""}`}
          poster="/dune/dune-worm-rider-poster.jpg"
          muted
          playsInline
          preload="auto"
          data-hero-ride=""
          onEnded={returnToDesert}
        >
          <source src="/dune/dune-worm-rider.mp4" type="video/mp4" />
        </video>
      </div>

      <SpiceCanvas burst={burst} />
      <div className={styles.heroScrim} />

      <header className={styles.topbar}>
        <p className={styles.brand}>Emmanuel Balogun</p>
        <p className={styles.role}>Full-Stack &amp; Mobile App Developer</p>
        <p className={styles.status}>
          <span className={styles.pulse} aria-hidden="true" />
          Available
        </p>
      </header>

      {!cinema && (
        <h1 ref={markRef} className={styles.wordmark}>
          Lumistro
        </h1>
      )}

      {shocks.map((shock) => (
        <span
          key={shock.id}
          className={styles.shockwave}
          style={{ left: shock.x, top: shock.y }}
        />
      ))}

      {cinema ? (
        <p className={styles.cinemaHud}>
          {phase === "breach" ? "Sandworm breach" : "The rider"}
        </p>
      ) : (
        <div className={styles.heroCopy}>
          <div className={styles.heroBottom}>
            <div>
              <p className={styles.kicker}>Built to outlast the storm.</p>
              <p className={styles.lede}>
                Full-stack web platforms and mobile applications — engineered end to end, from
                interface to infrastructure.
              </p>
            </div>
            <div className={styles.heroTools}>
              <button
                type="button"
                className={styles.thumper}
                onClick={summon}
                disabled={summoning}
                data-thumper=""
              >
                <span className={styles.bars} aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                [ Summon worm ]
              </button>
              <button type="button" className={styles.audioToggle} onClick={toggleAudio}>
                {audioOn ? "Mute wind" : "Unmute wind"}
              </button>
              <p className={styles.hint}>Tap the desert three times</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
