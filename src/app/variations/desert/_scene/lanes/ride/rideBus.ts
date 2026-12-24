import { Channel } from "../../bus";

/**
 * Lane-internal signals between the work zone's DOM (ui/ride) and the ride system. Cross-lane signals stay on the
 * shared bus (rideIndex, rideProgress, rideList) and events (rideEnter, rideProject, rideExit, mapFlyTo).
 */

/** The stop a map fly-to is heading for while the window scroll is being tweened, or -1. */
export const rideFly = new Channel<number>(-1);

/** The monolith under the pointer (stop number), or -1: the DOM mirrors it in the panel and the map. */
export const rideHover = new Channel<number>(-1);
