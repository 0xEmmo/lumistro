"use client";

import { useEffect, useMemo, useState } from "react";
import styles from "./Bench.module.css";

type Hub = { id: string; name: string; area: string };
type Leg = {
  mode: string;
  line: string | null;
  boardAt: string;
  callout: string;
  dropAt: string;
  fareMin: number;
  fareMax: number;
  durationMin: number;
  originName: string;
  destName: string;
};
type Option = {
  id: string;
  label: string;
  fareMin: number;
  fareMax: number;
  durationMin: number;
  transfers: number;
  notices: string[];
  legs: Leg[];
};

const POPULAR = [
  { from: "agege", to: "ikeja-along", label: "Agege → Ikeja Along" },
  { from: "ikorodu", to: "obalende", label: "Ikorodu → Obalende" },
  { from: "cms", to: "obalende", label: "CMS → Obalende" },
  { from: "yaba", to: "lekki-phase-1", label: "Yaba → Lekki" },
  { from: "oshodi", to: "cms", label: "Oshodi → CMS" },
];

const MODES = ["all", "danfo", "brt", "rail", "ferry"] as const;

function naira(min: number, max: number) {
  if (min === 0 && max === 0) return "Free";
  if (min === max) return `NGN ${min.toLocaleString("en-NG")}`;
  return `NGN ${min.toLocaleString("en-NG")}–${max.toLocaleString("en-NG")}`;
}

export default function BoardSandbox() {
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [from, setFrom] = useState("agege");
  const [to, setTo] = useState("ikeja-along");
  const [mode, setMode] = useState<(typeof MODES)[number]>("all");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/board/hubs")
      .then((res) => res.json())
      .then((data: { stops?: Hub[] }) => {
        if (!cancelled && data.stops) setHubs(data.stops);
      })
      .catch(() => {
        if (!cancelled) setHubs([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const names = useMemo(() => {
    const map = new Map(hubs.map((hub) => [hub.id, hub.name]));
    return map;
  }, [hubs]);

  const findRoutes = async (nextFrom = from, nextTo = to, nextMode = mode) => {
    setStatus("loading");
    setError("");
    try {
      const params = new URLSearchParams({ from: nextFrom, to: nextTo });
      if (nextMode !== "all") params.set("modePref", nextMode);
      const res = await fetch(`/api/board/routes?${params}`);
      const data = (await res.json()) as { options?: Option[]; error?: string };
      if (!res.ok || !data.options) throw new Error(data.error || "No route found.");
      setOptions(data.options);
      setActive(0);
      setStatus("idle");
    } catch (err) {
      setOptions(null);
      setStatus("error");
      setError(err instanceof Error ? err.message : "Board could not be reached.");
    }
  };

  const selected = options?.[active];

  return (
    <div className={styles.board}>
      <header className={styles.appHead}>
        <div>
          <p className={styles.appName}>Board</p>
          <p className={styles.appMeta}>Lagos transit · live preview</p>
        </div>
        <a href="https://board-lagos.vercel.app" target="_blank" rel="noreferrer" className={styles.appLink}>
          Open app
        </a>
      </header>

      <div className={styles.pair}>
        <label>
          From
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {(hubs.length ? hubs : [{ id: from, name: names.get(from) || "Agege", area: "" }]).map((hub) => (
              <option key={hub.id} value={hub.id}>
                {hub.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          To
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            {(hubs.length ? hubs : [{ id: to, name: names.get(to) || "Ikeja Along", area: "" }]).map((hub) => (
              <option key={hub.id} value={hub.id}>
                {hub.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={styles.chips} role="group" aria-label="Mode preference">
        {MODES.map((item) => (
          <button
            key={item}
            type="button"
            className={mode === item ? styles.chipOn : styles.chip}
            onClick={() => setMode(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <div className={styles.chips}>
        {POPULAR.map((route) => (
          <button
            key={route.label}
            type="button"
            className={styles.chip}
            onClick={() => {
              setFrom(route.from);
              setTo(route.to);
              void findRoutes(route.from, route.to, mode);
            }}
          >
            {route.label}
          </button>
        ))}
      </div>

      <button type="button" className={styles.find} onClick={() => void findRoutes()}>
        {status === "loading" ? "Finding routes…" : "Find routes"}
      </button>

      {status === "error" && <p className={styles.error}>{error} Open the live app if this preview cannot reach Board.</p>}

      {options && (
        <div className={styles.results}>
          <div className={styles.optionTabs}>
            {options.map((option, i) => (
              <button
                key={option.id}
                type="button"
                className={i === active ? styles.optionOn : styles.option}
                onClick={() => setActive(i)}
              >
                <strong>{option.label}</strong>
                <span>
                  {option.durationMin} min · {naira(option.fareMin, option.fareMax)}
                </span>
              </button>
            ))}
          </div>

          {selected && (
            <ol className={styles.legs}>
              {selected.legs.map((leg, i) => (
                <li key={`${leg.originName}-${i}`}>
                  <p className={styles.legMode}>
                    {leg.mode}
                    {leg.line ? ` · ${leg.line} line` : ""} · {leg.originName} → {leg.destName}
                  </p>
                  <p>{leg.boardAt}</p>
                  <p className={styles.callout}>Shout: {leg.callout}</p>
                  <p>{leg.dropAt}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {!options && status !== "error" && (
        <p className={styles.empty}>
          Mark a start and a destination. This preview talks to the live Board route finder and shows the same fastest, cheapest and alternative answers.
        </p>
      )}
    </div>
  );
}
