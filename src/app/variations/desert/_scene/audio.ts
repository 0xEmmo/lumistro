import type { Score } from "./lanes/score/score";

/**
 * Everything you hear is synthesised by the score (#15, L6: lanes/score). The score system creates it and attaches it
 * here; these are the sound effects other systems call: the thumper's beat, the worm's rumble and hiss, the roar of a
 * breach. They play through the score, placed and mixed with the music, and do nothing while sound is off or before
 * a score is attached (the labs).
 *
 * The orchestrator builds this with sound on unless reduced motion and calls setEnabled from bus.sound; the score
 * system then turns sound off, because sound starts off. No AudioContext exists until the gesture that turns it on.
 */
export class DesertAudio {
  enabled: boolean;
  private score: Score | null = null;

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  /** The score system hands over its score (and null on dispose). */
  attach(score: Score | null) {
    this.score = score;
    score?.setEnabled(this.enabled);
  }

  /** Inside a user gesture: creates the AudioContext if sound is on and there is none, or resumes it. Cheap. */
  ensure() {
    this.score?.unlock();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.score?.setEnabled(on);
  }

  /** The thumper's beat. The `thump` event that follows places it. */
  thump(strength = 1) {
    this.score?.sfx("thump", strength);
  }

  /** The worm moving under the sand, 0..1, eased toward its target; `cutoff` opens it up (Hz). */
  rumble(level: number, cutoff = 140) {
    this.score?.setRumble(level, cutoff);
  }

  /** Sand streaming off the worm, 0..1. */
  hiss(level: number) {
    this.score?.setHiss(level);
  }

  /** A breach (the `erupt` or `dive` event that follows places it), or the swallow's burst. */
  roar(strength = 1) {
    this.score?.sfx("roar", strength);
  }

  dispose() {
    this.score?.dispose();
    this.score = null;
  }
}
