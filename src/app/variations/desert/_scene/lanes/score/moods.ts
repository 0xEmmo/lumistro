import type { SectionName } from "../../core/types";
import { MODES, clamp, clamp01, smoothstep, type Mode } from "./dsp";

/*
 * The composition (L6). Everything is in D. Each section has a mode, a set of chord voicings for the drone and the
 * choir, and a mood: levels for every layer. The same motif returns in every section, re-harmonised by the mode:
 * mysterious Phrygian at golden hour, open Lydian at noon, Aeolian with a pulse at dusk, sparse Dorian at night.
 * The material is original: modal lines and voicings written for this page, not drawn from any film score.
 */

export type MoodName = "hero" | "experience" | "work" | "contact";
export const MOOD_NAMES: readonly MoodName[] = ["hero", "experience", "work", "contact"];

export interface Mood {
  /** MIDI tonic for the motif register (D4 = 62). */
  tonic: number;
  mode: Mode;
  /** Drone voicings, low to high (MIDI). */
  chords: readonly (readonly number[])[];
  /** Seconds between chord changes. */
  chordEvery: readonly [number, number];
  drone: number;
  /** Drone low-pass (Hz). */
  droneCut: number;
  sub: number;
  /** The singing sands. */
  sing: number;
  choir: number;
  /** 0 "ah" .. 1 "oh". */
  vowel: number;
  /** Semitones added to the chord for the ambient choir. */
  choirLift: number;
  shimmer: number;
  bells: number;
  pulse: number;
  tempo: number;
  wind: number;
  windTone: number;
  reverb: number;
  size: number;
  /** Seconds between motifs, or null for none. */
  motifEvery: readonly [number, number] | null;
  motifOctave: number;
  motifTempo: number;
  motifLevel: number;
}

export const MOODS: Record<MoodName, Mood> = {
  // Golden hour: warm, low, unresolved. Phrygian's flat second gives the mystery.
  hero: {
    tonic: 62,
    mode: MODES.phrygian,
    chords: [
      [38, 45, 50, 53],
      [38, 45, 51, 55],
      [34, 41, 50, 57],
      [36, 43, 51, 55],
      [38, 45, 48, 53],
    ],
    chordEvery: [14, 22],
    drone: 0.62,
    droneCut: 520,
    sub: 0.35,
    sing: 0.5,
    choir: 0.2,
    vowel: 0.75,
    choirLift: 12,
    shimmer: 0.05,
    bells: 0.12,
    pulse: 0,
    tempo: 60,
    wind: 0.6,
    windTone: 0.42,
    reverb: 0.5,
    size: 0.25,
    motifEvery: [32, 60],
    motifOctave: 0,
    motifTempo: 58,
    motifLevel: 0.8,
  },
  // White-hot noon: open fifths and ninths, Lydian's raised fourth, high air.
  experience: {
    tonic: 62,
    mode: MODES.lydian,
    chords: [
      [38, 45, 52, 54, 57],
      [38, 47, 52, 56],
      [35, 42, 50, 52, 57],
      [45, 52, 57, 59],
      [42, 49, 52, 57],
    ],
    chordEvery: [12, 18],
    drone: 0.34,
    droneCut: 1500,
    sub: 0.12,
    sing: 0.22,
    choir: 0.24,
    vowel: 0.1,
    choirLift: 12,
    shimmer: 0.6,
    bells: 0,
    pulse: 0,
    tempo: 76,
    wind: 0.3,
    windTone: 0.78,
    reverb: 0.55,
    size: 0.35,
    motifEvery: [36, 70],
    motifOctave: 0,
    motifTempo: 72,
    motifLevel: 0.7,
  },
  // Dusk: minor, a steady pulse, the leading tone of the harmonic minor for drive.
  work: {
    tonic: 62,
    mode: MODES.aeolian,
    chords: [
      [38, 45, 53, 60],
      [34, 41, 50, 57],
      [43, 50, 53, 58],
      [45, 52, 55, 61],
      [36, 43, 52, 55],
    ],
    chordEvery: [10, 16],
    drone: 0.5,
    droneCut: 760,
    sub: 0.32,
    sing: 0.32,
    choir: 0.16,
    vowel: 0.5,
    choirLift: 12,
    shimmer: 0.1,
    bells: 0,
    pulse: 0.85,
    tempo: 72,
    wind: 0.38,
    windTone: 0.5,
    reverb: 0.42,
    size: 0.3,
    motifEvery: [40, 75],
    motifOctave: 0,
    motifTempo: 72,
    motifLevel: 0.65,
  },
  // Night: sparse open voicings, far bells, a lot of space.
  contact: {
    tonic: 62,
    mode: MODES.dorian,
    chords: [
      [38, 45, 52],
      [41, 48, 55],
      [43, 50, 57],
      [36, 43, 50],
      [38, 45, 53],
    ],
    chordEvery: [16, 26],
    drone: 0.3,
    droneCut: 380,
    sub: 0.18,
    sing: 0.3,
    choir: 0.11,
    vowel: 1,
    choirLift: 12,
    shimmer: 0.08,
    bells: 0.6,
    pulse: 0,
    tempo: 50,
    wind: 0.34,
    windTone: 0.3,
    reverb: 0.7,
    size: 0.6,
    motifEvery: [45, 90],
    motifOctave: 12,
    motifTempo: 48,
    motifLevel: 0.55,
  },
};

/** The worm's choir arc (bass and tenor "oh" to "ah"): eerie cluster, tritone strain, full minor, the fall. */
export const ATTACK = {
  sign: [38, 45, 51],
  near: [45, 51, 56],
  erupt: [50, 53, 57, 62],
  dive: [46, 53, 58],
  hunt: [38, 44, 50],
  swallow: [38, 41, 45, 50],
} as const;

/**
 * Original motif phrases in scale degrees (0 tonic, 7 octave) with durations in beats. `glide` slides into the
 * note; `grace` sings quick neighbour notes (degree offsets) just before it.
 */
export interface MotifNote {
  d: number;
  beats: number;
  glide?: boolean;
  grace?: readonly number[];
  vel?: number;
}

export const PHRASES: readonly (readonly MotifNote[])[] = [
  // "Call": leans up a third, turns on the fourth, falls back by step.
  [
    { d: 0, beats: 1.5, vel: 0.6 },
    { d: 2, beats: 0.5 },
    { d: 3, beats: 2, grace: [1, 0], vel: 0.9 },
    { d: 2, beats: 0.5, glide: true },
    { d: 1, beats: 0.5 },
    { d: 0, beats: 3, vel: 0.7 },
  ],
  // "Rise": opens on the fifth, reaches for the seventh, settles back.
  [
    { d: 4, beats: 2, vel: 0.7 },
    { d: 6, beats: 1, glide: true, vel: 0.95 },
    { d: 5, beats: 1 },
    { d: 4, beats: 0.5 },
    { d: 3, beats: 0.5 },
    { d: 4, beats: 4, vel: 0.8 },
  ],
  // "Answer": climbs to the octave with a glide, steps down, closes on the fifth.
  [
    { d: 2, beats: 1 },
    { d: 3, beats: 1 },
    { d: 4, beats: 1, vel: 0.8 },
    { d: 7, beats: 3, glide: true, vel: 1 },
    { d: 6, beats: 1 },
    { d: 4, beats: 1 },
    { d: 5, beats: 0.5, grace: [1] },
    { d: 4, beats: 3, vel: 0.7 },
  ],
  // "Low": a short phrase that sinks to the tonic.
  [
    { d: 4, beats: 1, vel: 0.7 },
    { d: 3, beats: 1 },
    { d: 1, beats: 2, glide: true, vel: 0.85 },
    { d: 0, beats: 4, vel: 0.6 },
  ],
];

export function phraseBeats(p: readonly MotifNote[]) {
  let b = 0;
  for (const n of p) b += n.beats;
  return b;
}

/** How much each mood is heard in a scroll zone. Transitions cross inside the swallow's dark and the storms. */
export function moodWeights(zone: SectionName, p: number, out: Record<MoodName, number>) {
  out.hero = out.experience = out.work = out.contact = 0;
  switch (zone) {
    case "hero":
      out.hero = 1;
      break;
    case "swallow": {
      const e = smoothstep(0.78, 0.92, p);
      out.hero = 1 - e;
      out.experience = e;
      break;
    }
    case "experience":
      out.experience = 1;
      break;
    case "stormA": {
      const e = smoothstep(0.38, 0.62, p);
      out.experience = 1 - e;
      out.work = e;
      break;
    }
    case "work":
      out.work = 1;
      break;
    case "stormB": {
      const e = smoothstep(0.38, 0.62, p);
      out.work = 1 - e;
      out.contact = e;
      break;
    }
    case "contact":
      out.contact = 1;
      break;
  }
}

/**
 * Mood weights from the light (bus.timeOfDay): 0 golden hour (hero), 1 noon (experience), 2 dusk (work), 3 night
 * (contact). The scene turns the light inside the dark of the swallow and the storms, and the music turns with it.
 */
export function todWeights(t: number, out: Record<MoodName, number>) {
  out.hero = out.experience = out.work = out.contact = 0;
  const x = clamp(t, 0, 3);
  const i = Math.min(2, Math.floor(x));
  const f = x - i;
  out[MOOD_NAMES[i]] = 1 - f;
  out[MOOD_NAMES[i + 1]] += f;
}

export interface SwallowState {
  /** The world fader. */
  world: number;
  /** The world low-pass (Hz). */
  cut: number;
  /** Ground shudder: drives the rumble. */
  tremble: number;
  /** The dark hum: level, note and low-pass. */
  hum: number;
  humNote: number;
  humCut: number;
  /** Bed and choir level multiplier. */
  bed: number;
  /** The open mouth: a choir crying out, closing from "ah" to "oh". */
  choir: number;
  vowel: number;
}

export function neutralSwallow(out: SwallowState) {
  out.world = 1;
  out.cut = 20000;
  out.tremble = 0;
  out.hum = 0;
  out.humNote = 50;
  out.humCut = 900;
  out.bed = 1;
  out.choir = 0;
  out.vowel = 0.5;
  return out;
}

/**
 * The swallow, as a function of the zone's pinned progress (reversible), on the scene's timeline: the worm bursts out of
 * the pit floor at 0.08 and rears up, 0.3-0.56 the open mouth comes down over the camera, 0.56-0.7 it closes and the
 * light dies, 0.8 the light blooms back. Shudder, the mouth's cry, a dark descending hum, silence, then emergence.
 */
export function swallowCurve(p: number, out: SwallowState) {
  const x = clamp01(p);
  // Full until the mouth closes, silent in the dark, back with the light.
  out.world = x < 0.58 ? 1 : x < 0.8 ? 1 - smoothstep(0.58, 0.72, x) : smoothstep(0.8, 0.93, x);
  // The world filter closes to a muffled throat and opens again on emergence.
  const cutK = x < 0.46 ? 0 : x < 0.8 ? smoothstep(0.46, 0.72, x) : 1 - smoothstep(0.8, 0.92, x);
  out.cut = 20000 * Math.pow(140 / 20000, cutK);
  // The ground shudders as the camera slides in, hardest at the burst, easing as the mouth comes over.
  out.tremble = x < 0.12 ? 0.55 + 0.45 * smoothstep(0.02, 0.1, x) : 1 - 0.7 * smoothstep(0.3, 0.6, x) - 0.3 * smoothstep(0.56, 0.7, x);
  // The dark hum grows as the mouth comes down, descends with the throat, and is gone in the silence.
  out.hum = x < 0.2 ? 0 : x < 0.56 ? smoothstep(0.2, 0.45, x) : 1 - smoothstep(0.56, 0.71, x);
  const down = smoothstep(0.4, 0.71, x);
  out.humNote = 50 - 24 * down;
  out.humCut = 900 * Math.pow(120 / 900, down);
  // The bed sinks away before the silence and returns with the light.
  out.bed = x < 0.28 ? 1 : x < 0.8 ? 1 - smoothstep(0.28, 0.66, x) : smoothstep(0.8, 0.95, x);
  // The open mouth cries out ("ah"), closing to "oh" as the petals close.
  out.choir = smoothstep(0.22, 0.36, x) * (1 - smoothstep(0.52, 0.68, x)) * 0.85;
  out.vowel = x < 0.48 ? 0.05 : smoothstep(0.48, 0.66, x);
  return out;
}

/** A storm zone's intensity from its progress, peaking in the middle. */
export function stormCurve(p: number) {
  const x = clamp01(p);
  return Math.pow(Math.sin(Math.PI * x), 0.8);
}
