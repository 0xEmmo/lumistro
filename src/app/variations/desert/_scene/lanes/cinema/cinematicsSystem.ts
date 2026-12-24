import * as THREE from "three";
import { clamp, lerp, smoothstep } from "../../common";
import { PRIORITY } from "../../core/camera";
import type { Ctx, Frame, System } from "../../core/types";
import { debugCinema, wormApi } from "./api";
import { LINES } from "./captions";
import { UnderSandPass } from "./underSand";

/*
 * Movie framing (L1, #14). The attack plays as a cut sequence inside 2.39:1 bars:
 *   1. wide: the scroll shot as the bars slide in and the ridge starts running (wormSignStart)
 *   2. low angle from the sand behind the thumper as the ridge comes on
 *   3. the worm's point of view racing under the sand toward the thumper (UnderSandPass)
 *   4. hard cut back to wide for the breach, with a slow-motion dip as the petals open
 * A hunt catch plays a shorter variant: a low angle at the catch point, then wide. Captions name each beat and are the
 * scene's aria-live status. Bars go after wormGone. Shots stop if the scroll leaves the hero or the swallow takes over.
 */

export interface CinematicsApi {
  /** A cinematic shot owns the camera this frame. */
  readonly live: boolean;
  /** The current shot: none, low, pov or huntLow. */
  readonly shot: Shot;
  /** The bars are in. */
  readonly framing: boolean;
}

declare module "../../core/types" {
  interface SystemApis {
    cinematics: CinematicsApi;
  }
}

type Shot = "none" | "low" | "pov" | "huntLow";
type Seq = { kind: "attack" | "hunt"; t: number; noShots: boolean; erupted: number; rhythm: boolean };

/** Scene seconds after wormSignStart (the ridge runs for 3.9 s, then the breach begins). */
const LOW_AT = 1.25;
const POV_AT = 2.55;
const WIDE_AT = 3.9;
const ID = "cinematics";

export class CinematicsSystem implements System, CinematicsApi {
  readonly name = "cinematics";
  shot: Shot = "none";
  framing = false;
  private ctx!: Ctx;
  private pov: UnderSandPass | null = null;
  private seq: Seq | null = null;
  private cutPending = false;
  private captionUntil = 0;
  private letterOffAt = 0;
  private dipStart = -1;
  private finaleSaid = false;
  private catchAt = new THREE.Vector3();
  private signFrom = new THREE.Vector2();
  private target = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private pose = { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, fov: 0 };
  private unsubs: (() => void)[] = [];

  get live() {
    return this.shot !== "none";
  }

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.pov = new UnderSandPass(ctx.post);
    ctx.api.provide("cinematics", this);
    const ev = ctx.events;
    this.unsubs.push(
      ev.on("wormSignStart", (e) => {
        this.signFrom.set(e.x, e.z);
        this.target.set(e.toX, ctx.ground.height(e.toX, e.toZ), e.toZ);
        this.begin("attack");
        this.say(LINES.sign, 0);
      }),
      ev.on("huntCaught", (e) => {
        if (wormApi(ctx)?.busy) return;
        this.catchAt.set(e.x, ctx.ground.height(e.x, e.z), e.z);
        this.begin("hunt");
        this.say(LINES.hunt, 0);
      }),
      ev.on("erupt", (e) => {
        if (e.source === "finale") {
          if (!this.finaleSaid) {
            this.finaleSaid = true;
            this.say(ctx.atmosphere.timeOfDay > 2.5 ? LINES.finaleNight : LINES.finaleDay, 4.5);
          }
          return;
        }
        if (!this.seq) return;
        this.seq.erupted = this.seq.t;
        this.say(LINES.breach, 0);
        if (!ctx.reduced) this.dipStart = ctx.time.realTime;
      }),
      ev.on("dive", (e) => {
        if (this.seq && !e.finale) this.say(LINES.dive, 2.6);
      }),
      ev.on("wormGone", (e) => {
        if (e.finale || !this.seq) return;
        this.end();
      }),
      ev.on("colossusPass", () => {
        if (!this.seq && ctx.bus.caption.get() === "") this.say(LINES.colossus, 4.5);
      }),
    );
    if (debugCinema()) this.debugHooks();
  }

  /** `?debug=cinema`: window.__cinema.hunt() breaches at a point ahead (as a hunt catch would), state() reports. */
  private debugHooks() {
    const ctx = this.ctx;
    const w = window as unknown as { __cinema?: unknown };
    const seen: string[] = [];
    this.unsubs.push(ctx.events.onAny((type) => void seen.push(`${ctx.time.time.toFixed(1)} ${String(type)}`)));
    w.__cinema = {
      events: () => seen.slice(-30),
      hunt: (dist = 170, side = 0.15) => {
        const yaw = ctx.camera.pose.yaw;
        const cam = ctx.camera.camera.position;
        const x = cam.x - Math.sin(yaw) * dist + Math.cos(yaw) * dist * side;
        const z = cam.z - Math.cos(yaw) * dist - Math.sin(yaw) * dist * side;
        ctx.events.emit("huntCaught", { x, z });
      },
      state: () => ({
        phase: wormApi(ctx)?.phase,
        shot: this.shot,
        caption: ctx.bus.caption.get(),
        letterbox: ctx.bus.letterbox.get(),
        timeScale: ctx.time.timeScale,
        stage: ctx.scroll.stage,
        top: ctx.camera.top,
      }),
    };
    this.unsubs.push(() => {
      delete w.__cinema;
    });
  }

  private begin(kind: Seq["kind"]) {
    const ctx = this.ctx;
    this.seq = { kind, t: 0, noShots: ctx.reduced || ctx.scroll.stage > 0.6, erupted: -1, rhythm: false };
    this.letterOffAt = 0;
    this.framing = true;
    ctx.bus.letterbox.set(true);
  }

  private end() {
    const ctx = this.ctx;
    this.seq = null;
    this.setShot("none");
    this.letterOffAt = ctx.time.realTime + 0.5;
    if (this.captionUntil === 0) this.captionUntil = ctx.time.realTime + 1.2;
  }

  /** Show a caption line; hold > 0 clears it after that many real seconds, 0 keeps it until the next line. */
  private say(line: string, hold: number) {
    this.ctx.bus.caption.set(line);
    this.captionUntil = hold > 0 ? this.ctx.time.realTime + hold : 0;
  }

  private setShot(s: Shot) {
    if (s === this.shot) return;
    const was = this.shot;
    this.shot = s;
    this.cutPending = s !== "none";
    if (s === "none" && was !== "none") this.ctx.camera.release(ID, { cut: true });
    if (s !== "pov") this.pov?.set(0, 10, 0.7, 0, 1, 0.5, 0.5);
    // The page copy steps out of the cut-in shots and comes back with the wide.
    this.ctx.dom.setFade(ID, "hero", s === "none" ? 1 : 0);
  }

  update(f: Frame) {
    const ctx = this.ctx;
    const now = f.realTime;
    if (this.captionUntil > 0 && now >= this.captionUntil) {
      this.captionUntil = 0;
      ctx.bus.caption.set("");
    }
    if (this.letterOffAt > 0 && now >= this.letterOffAt) {
      this.letterOffAt = 0;
      this.framing = false;
      ctx.bus.letterbox.set(false);
    }
    this.updateDip(now);

    const seq = this.seq;
    if (!seq) {
      this.setShot("none");
      return;
    }
    seq.t += f.dt;
    const worm = wormApi(ctx);
    // A sequence whose worm never came (it was busy, or the run was cut short) ends on its own.
    if (seq.t > 30 || (seq.t > 3 && worm && !worm.busy)) {
      this.end();
      return;
    }
    if (seq.kind === "attack" && !seq.rhythm && seq.t >= LOW_AT + 0.35 && seq.erupted < 0) {
      seq.rhythm = true;
      this.say(LINES.rhythm, 0);
    }
    if (!seq.noShots && (f.scroll.stage > 0.6 || ctx.camera.top === "swallow")) seq.noShots = true;
    if (seq.noShots) {
      this.setShot("none");
      return;
    }

    if (seq.kind === "attack") {
      const shot: Shot = seq.t < LOW_AT ? "none" : seq.t < POV_AT ? "low" : seq.t < WIDE_AT && seq.erupted < 0 ? "pov" : "none";
      this.setShot(shot);
    } else {
      // Hold the low angle until just after the head breaks the surface, then cut wide.
      const shot: Shot = seq.erupted < 0 ? (seq.t < 2.5 ? "huntLow" : "none") : seq.t - seq.erupted < 0.45 ? "huntLow" : "none";
      this.setShot(shot);
    }

    if (this.shot === "low") this.lowShot(f, seq.t - LOW_AT);
    else if (this.shot === "pov") this.povShot(f, seq.t - POV_AT);
    else if (this.shot === "huntLow") this.huntShot(f, seq.t);
  }

  /** Slow motion as the petals open: down to 0.35 in a blink, hold, ease back (real seconds). */
  private updateDip(now: number) {
    if (this.dipStart < 0) return;
    const d = now - this.dipStart;
    let s = 1;
    if (d < 0.14) s = lerp(1, 0.35, d / 0.14);
    else if (d < 1.05) s = 0.35;
    else if (d < 1.9) s = lerp(0.35, 1, smoothstep(1.05, 1.9, d));
    else {
      this.dipStart = -1;
      this.ctx.time.clearScale(ID);
      return;
    }
    this.ctx.time.setScale(ID, s);
  }

  private request(fov: number, parallax: number) {
    const p = this.pose;
    const d = this.dir.copy(this.look).sub(p.position);
    p.yaw = Math.atan2(-d.x, -d.z);
    p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    p.fov = fov;
    this.ctx.camera.request(ID, p, PRIORITY.cinematic, { cut: this.cutPending, parallax });
    this.cutPending = false;
  }

  /** Shot 2: from the sand behind the thumper, looking down the ridge's line as it comes on. A slow push in. */
  private lowShot(f: Frame, t: number) {
    const ctx = this.ctx;
    const g = ctx.ground.height;
    const P = this.target;
    const sx = this.signFrom.x - P.x;
    const sz = this.signFrom.y - P.z;
    const sl = Math.hypot(sx, sz) || 1;
    const dx = sx / sl;
    const dz = sz / sl;
    const push = 4 * smoothstep(0, 1.4, t);
    const x = P.x - dx * (24 - push) - dz * 8;
    const z = P.z - dz * (24 - push) + dx * 8;
    const p = this.pose.position.set(x, Math.max(g(x, z), g(P.x, P.z) - 1) + 1.7 + Math.sin(f.time * 1.3) * 0.08, z);
    // Aim between the thumper and the ridge head, a little above the sand.
    const sign = ctx.ground.features.uSign.value;
    this.pos.set(sign.x, g(sign.x, sign.y) + 5, sign.y);
    this.look.copy(P).lerp(this.pos, 0.7);
    this.look.y = Math.max(this.look.y, p.y + 1.5);
    this.request(36, 0.2);
  }

  /** Shot 3: the worm's point of view, racing under the sand at the thumper. */
  private povShot(f: Frame, t: number) {
    const ctx = this.ctx;
    const g = ctx.ground.height;
    const P = this.target;
    const sign = ctx.ground.features.uSign.value;
    const x = sign.x;
    const z = sign.y;
    this.pose.position.set(x, g(x, z) - 4, z);
    this.look.set(P.x, g(x, z) - 3.5, P.z);
    this.request(0, 0);
    const th = ctx.api.get("thumper");
    const beat = th ? f.time - th.lastThump : 10;
    const near = clamp(t / (WIDE_AT - POV_AT), 0, 1);
    this.pov?.set(1, beat, th?.period ?? 0.7, near, 1.3 + 1.8 * near, 0.5, 0.53);
  }

  /** Hunt variant: low on the sand a few body widths from the catch, looking up at where it will rise. */
  private huntShot(f: Frame, t: number) {
    const ctx = this.ctx;
    const g = ctx.ground.height;
    const C = this.catchAt;
    const cam = ctx.api.get("scrollPath")?.pose.position ?? ctx.camera.camera.position;
    let bx = cam.x - C.x;
    let bz = cam.z - C.z;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const R = 18;
    const back = R * 3.4 - 6 * smoothstep(0, 2, t);
    const x = C.x + bx * back - bz * R * 0.9;
    const z = C.z + bz * back + bx * R * 0.9;
    this.pose.position.set(x, g(x, z) + 2.2 + Math.sin(f.time * 1.7) * 0.06, z);
    const worm = wormApi(ctx);
    const head = this.pos;
    if (worm?.emerged && worm.headPosition(head)) this.look.copy(head).lerp(C, 0.35);
    else this.look.set(C.x, C.y + R * 1.6, C.z);
    this.request(48, 0.2);
  }

  dispose() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    const ctx = this.ctx;
    if (!ctx) return;
    this.pov?.dispose();
    this.pov = null;
    ctx.camera.dropOwner(ID);
    ctx.dom.dropOwner(ID);
    ctx.time.clearScale(ID);
    ctx.bus.letterbox.set(false);
    ctx.bus.caption.set("");
  }
}
