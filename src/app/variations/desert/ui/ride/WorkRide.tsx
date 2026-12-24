"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ProjectInfo } from "../../_scene/core/types";
import { bus, useChannel } from "../../_scene/bus";
import { buildRoute } from "../../_scene/lanes/ride/route";
import SandHeading from "../../SandHeading";
import styles from "../../desert.module.css";
import s from "../../ride.module.css";
import RidePanel from "./RidePanel";
import RideMap from "./RideMap";
import WorkList from "./WorkList";
import { cancelFly, flyTo } from "./flyTo";

/*
 * The work zone (#1 ride, #13 map). With WebGL running and motion allowed it is a tall scroll track with a sticky
 * viewport: the scene rides past one stone per project while the panel shows that project and the sand-table map
 * tracks the way. Everywhere else (server render, no WebGL, reduced motion, or the visitor's choice) it is a plain
 * grid of every project. The Ride/List toggle is always there when the ride can run.
 */

type View = "ride" | "list";
type Props = { projects: ProjectInfo[]; lede: string };

const KEY = "dd-work-view";
const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeReduced(cb: () => void) {
  const m = window.matchMedia(REDUCED);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
const getReduced = () => window.matchMedia(REDUCED).matches;
const getReducedServer = () => true;

export default function WorkRide({ projects, lede }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const sceneMode = useChannel(bus.mode, "loading");
  const reduced = useSyncExternalStore(subscribeReduced, getReduced, getReducedServer);
  const [pref, setPref] = useState<View | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const featured = useMemo(() => projects.filter((p) => p.featured), [projects]);
  const rest = useMemo(() => projects.filter((p) => !p.featured), [projects]);
  const route = useMemo(() => buildRoute(featured.length, rest.length), [featured.length, rest.length]);
  const canRide = sceneMode === "webgl" && !reduced && featured.length > 0;
  const view: View = canRide ? (pref ?? "ride") : "list";

  // The visitor's choice for this tab.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      try {
        const v = window.sessionStorage.getItem(KEY);
        if (v === "list" || v === "ride") setPref(v);
      } catch {
        /* storage blocked: default view */
      }
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    bus.rideList.set(view === "list");
  }, [view]);

  useEffect(
    () => () => {
      cancelFly();
      bus.rideList.set(false);
    },
    [],
  );

  const choose = (v: View) => {
    if (v === view) return;
    setPref(v);
    setMapOpen(false);
    try {
      window.sessionStorage.setItem(KEY, v);
    } catch {
      /* not remembered */
    }
    cancelFly();
    // The zone changes height: keep its top in view.
    requestAnimationFrame(() => {
      const el = trackRef.current;
      if (!el) return;
      const zone = el.closest<HTMLElement>('[data-section="work"]') ?? el;
      const top = zone.getBoundingClientRect().top + window.scrollY;
      if (Math.abs(window.scrollY - top) > 2) window.scrollTo({ top, behavior: "instant" });
    });
  };

  const go = (stop: number) => {
    const el = trackRef.current;
    const st = route.stops[stop];
    if (!el || !st) return;
    const slug = projects[st.project]?.slug ?? "";
    flyTo(el, stop, st.progress, slug, reduced);
  };

  return (
    <div ref={trackRef} className={s.track} data-view={view}>
      <div className={s.viewport}>
        <header className={s.head}>
          <SandHeading id="dd-work" className={`${styles.sectionTitle} ${s.title}`}>
            Work
          </SandHeading>
          {view === "list" && <p className={s.lede}>{lede}</p>}
          {canRide && (
            <div className={s.toggle} role="group" aria-label="Show the work as">
              <button type="button" aria-pressed={view === "ride"} onClick={() => choose("ride")}>
                Ride
              </button>
              <button type="button" aria-pressed={view === "list"} onClick={() => choose("list")}>
                List
              </button>
            </div>
          )}
        </header>
        {view === "ride" ? (
          <>
            <RidePanel featured={featured} rest={rest} lede={lede} stops={route.stops.length} onGo={go} mapOpen={mapOpen} onMap={setMapOpen} />
            <RideMap route={route} projects={projects} onGo={go} open={mapOpen} onClose={() => setMapOpen(false)} />
          </>
        ) : (
          <WorkList featured={featured} rest={rest} />
        )}
      </div>
    </div>
  );
}
