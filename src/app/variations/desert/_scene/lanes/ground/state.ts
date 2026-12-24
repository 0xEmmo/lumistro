import { Channel } from "../../bus";

/*
 * Ground-lane state for the DOM (the hunt hint). No three.js here: React components import this file.
 */

/**
 * - idle: nothing is following the pointer;
 * - listening: a steady rhythm is building (a few even steps or clicks);
 * - hunting: worm sign is running toward the pointer;
 * - near: it is close;
 * - lost: it lost the rhythm and is sinking away;
 * - caught: it reached the pointer (the worm breaches there).
 */
export type HuntPhase = "idle" | "listening" | "hunting" | "near" | "lost" | "caught";

export const huntPhase = new Channel<HuntPhase>("idle");
