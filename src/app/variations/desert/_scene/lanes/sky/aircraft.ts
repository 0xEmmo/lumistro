import * as THREE from "three";
import { smoothstep } from "../../common";
import type { Ctx, Frame, QualityBudget, SectionName, System } from "../../core/types";
import { Craft } from "./craft";
import { perfOff } from "./perf";

/*
 * The winged craft crossing the sun (#11). Every 25-45 s in the hero (the first one about 8 s in), and now and then
 * at dusk over the work zone, a craft flies across the frame: through the sun when the sun is in view, otherwise
 * high across the sky. It swoops in from the distance, passes closest in front of the sun and climbs away, banking
 * into the turn and bobbing with its wing beat. aircraftPass fires as it crosses the sun. Never during a worm attack
 * or a storm, never under reduced motion.
 */

export interface AircraftApi {
  /** A pass is under way. */
  readonly flying: boolean;
  /** World position of the craft (valid while flying). */
  readonly position: THREE.Vector3;
  /** Start a pass now (lab, debug). Returns false if one is already flying. */
  trigger(): boolean;
}

declare module "../../core/types" {
  interface SystemApis {
    aircraft: AircraftApi;
  }
}

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class AircraftSystem implements System, AircraftApi {
  readonly name = "aircraft";
  flying = false;
  private launchSection: SectionName = "hero";
  readonly position = new THREE.Vector3();
  private ctx!: Ctx;
  private craft: Craft | null = null;
  private nextAt = 8;
  private pending = false;
  // The pass: P(u) = P0 + T (u - us) L + D bulge ((u - us) / span)^2, u from 0 to 1 over `duration` seconds.
  private p0 = new THREE.Vector3();
  private tDir = new THREE.Vector3();
  private dDir = new THREE.Vector3();
  private len = 600;
  private us = 0.5;
  private bulge = 100;
  private duration = 9;
  private age = 0;
  private crossed = false;
  private bank = 0;
  private flapPhase = Math.random() * 10;
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private back = new THREE.Vector3();
  private acc = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private c = new THREE.Vector3();
  private v = new THREE.Vector3();

  init(ctx: Ctx) {
    this.ctx = ctx;
    ctx.api.provide("aircraft", this);
    if (ctx.reduced) return;
    this.craft = new Craft(ctx.atmosphere.uniforms, ctx.view, this.samplesFor(ctx.quality.budget));
    ctx.scene.add(this.craft.root);
  }

  private samplesFor(q: QualityBudget) {
    return [5, 7, 10, 12][q.level];
  }

  trigger() {
    if (this.flying || !this.craft) return false;
    this.pending = true;
    return true;
  }

  /** The sun is in view, away from the frame's edges. */
  private sunInView(cam: THREE.PerspectiveCamera, sun: THREE.Vector3) {
    const s = this.v.copy(cam.position).addScaledVector(sun, 1000).project(cam);
    return s.z < 1 && Math.abs(s.x) < 0.92 && Math.abs(s.y) < 0.9;
  }

  /** Plan a pass from the camera as it is now. */
  private start() {
    const ctx = this.ctx;
    const craft = this.craft;
    if (!craft) return;
    const cam = ctx.camera.camera;
    cam.updateMatrixWorld();
    const sun = ctx.atmosphere.sunDir;
    const D = rand(300, 480);
    const aim = this.c;
    if (sun.y > 0.005 && this.sunInView(cam, sun)) aim.copy(sun);
    else {
      // High across the sky ahead: a little above the frame's centre line, at least a few degrees up.
      const yaw = ctx.camera.pose.yaw + rand(-14, 14) * DEG;
      const el = Math.max(ctx.camera.pose.pitch + 9 * DEG, 5 * DEG);
      aim.set(-Math.sin(yaw) * Math.cos(el), Math.sin(el), -Math.cos(yaw) * Math.cos(el));
    }
    this.p0.copy(cam.position).addScaledVector(aim, D);
    // Across the line of sight from the frame edge nearest the aim point, climbing gently into the sky (over any
    // title in the middle of the frame); the swoop bulges away from the camera at both ends.
    const sx = this.v.copy(this.p0).project(cam).x;
    const side = Math.abs(sx) > 0.15 ? Math.sign(sx) * -1 : Math.random() < 0.5 ? -1 : 1;
    this.tDir.crossVectors(aim, UP).normalize().multiplyScalar(side);
    this.tDir.addScaledVector(UP, Math.tan(rand(5, 12) * DEG)).normalize();
    this.dDir.set(aim.x, 0, aim.z).normalize();
    this.bulge = rand(70, 170);
    // How far each way until the craft is well out of frame.
    const out = (dir: number) => {
      for (let L = 40; L < 3000; L += 20) {
        const p = this.a.copy(this.p0).addScaledVector(this.tDir, dir * L);
        p.addScaledVector(this.dDir, this.bulge * 0.6);
        const s = p.project(cam);
        if (s.z > 1 || Math.abs(s.x) > 1.3 || Math.abs(s.y) > 1.3) return L + 40;
      }
      return 3000;
    };
    const l1 = out(-1);
    const l2 = out(1);
    this.len = l1 + l2;
    this.us = l1 / this.len;
    this.duration = Math.min(16, Math.max(6, this.len / rand(62, 78)));
    this.age = 0;
    this.bank = 0;
    this.crossed = false;
    this.flying = true;
    craft.root.visible = false;
  }

  /** Position at u (0..1) into out. */
  private at(u: number, out: THREE.Vector3) {
    const span = Math.max(this.us, 1 - this.us);
    const k = (u - this.us) / span;
    return out
      .copy(this.p0)
      .addScaledVector(this.tDir, (u - this.us) * this.len)
      .addScaledVector(this.dDir, this.bulge * k * k);
  }

  update(f: Frame) {
    const craft = this.craft;
    if (!craft) return;
    const ctx = this.ctx;
    if (!this.flying) {
      // The schedule: the hero always, dusk over the work zone sometimes; never during a worm attack or a storm.
      const section = f.scroll.section;
      const tod = ctx.atmosphere.timeOfDay;
      const hero = section === "hero" && tod < 0.5;
      const dusk = section === "work" && tod > 1.6 && tod < 2.4;
      const calm = ctx.bus.phase.value === "idle" && ctx.bus.storm.value < 0.05;
      if (this.pending) {
        this.pending = false;
        this.start();
      } else if (f.time >= this.nextAt) {
        if (calm && (hero || (dusk && Math.random() < 0.45))) this.start();
        this.nextAt = f.time + (hero ? rand(25, 45) : rand(30, 55));
      }
      if (!this.flying) return;
      this.launchSection = f.scroll.section;
    } else if (f.scroll.section !== this.launchSection) {
      // Scrolled on (into the worm, a storm, the next section): the pass is over, out of sight behind the move.
      this.flying = false;
      craft.root.visible = false;
      return;
    }

    this.age += f.dt;
    const u = this.age / this.duration;
    if (u >= 1) {
      this.flying = false;
      craft.root.visible = false;
      return;
    }
    if (!this.crossed && u >= this.us) {
      this.crossed = true;
      ctx.events.emit("aircraftPass");
    }
    // Path, velocity and acceleration by finite differences (u per second = 1 / duration).
    const du = 0.004;
    const p = this.at(u, this.position);
    const pa = this.at(u - du, this.a);
    const pb = this.at(u + du, this.b);
    const vel = this.c.subVectors(pb, pa).multiplyScalar(1 / (2 * du * this.duration));
    this.acc.copy(pb).add(pa).addScaledVector(p, -2).multiplyScalar(1 / (du * du * this.duration * this.duration));
    const t = f.time;
    // Bob with a slow swell and a small heave on every wing beat.
    p.y += Math.sin(t * 0.6 * Math.PI * 2) * 1.1 + Math.sin(this.flapPhase * Math.PI * 2) * 0.12;

    const fwd = this.fwd.copy(vel).normalize();
    const right = this.right.crossVectors(fwd, UP).normalize();
    // Bank into the turn (lateral acceleration against gravity), with a gentle rocking.
    const lateral = this.acc.dot(right);
    const target = Math.max(-38 * DEG, Math.min(38 * DEG, Math.atan2(lateral, 9.8) * 1.6)) + Math.sin(t * 1.3) * 4 * DEG;
    this.bank += (target - this.bank) * (1 - Math.exp(-f.dt * 3));
    const up = this.up.crossVectors(right, fwd).normalize();
    right.applyAxisAngle(fwd, this.bank);
    up.applyAxisAngle(fwd, this.bank);
    const back = this.back.copy(fwd).negate();
    const m = craft.root.matrix;
    m.makeBasis(right, up, back);
    m.setPosition(p);
    craft.root.matrixWorldNeedsUpdate = true;

    // Wing beat: steady, a touch faster while climbing. Navigation lights show as the day goes.
    this.flapPhase += f.dt * 14 * (1 + 0.08 * Math.max(0, fwd.y * 4));
    craft.setLook({ flapTime: this.flapPhase / 14, lights: smoothstep(1.4, 2.6, ctx.atmosphere.timeOfDay) });
    craft.root.visible = !perfOff.has("craft");
  }

  setQuality(q: QualityBudget) {
    this.craft?.setSamples(this.samplesFor(q));
  }

  dispose() {
    if (!this.craft) return;
    this.ctx.scene.remove(this.craft.root);
    this.craft.dispose();
    this.craft = null;
    this.flying = false;
  }
}
