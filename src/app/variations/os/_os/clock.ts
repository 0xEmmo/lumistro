import { useSyncExternalStore } from "react";
import { site } from "@/content/site";

/**
 * A minute clock in the owner's time zone, shared by every reader. The server snapshot is 0,
 * so the first client render matches the server and the real time arrives right after.
 */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function schedule() {
  timer = setTimeout(
    () => {
      listeners.forEach((l) => l());
      schedule();
    },
    60_000 - (Date.now() % 60_000) + 40,
  );
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (listeners.size === 1) schedule();
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0 && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
}

const currentMinute = () => Math.floor(Date.now() / 60_000);
const serverMinute = () => 0;

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: site.timezone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: site.timezone,
  weekday: "long",
  day: "numeric",
  month: "long",
});

export type ClockReading = { time: string; date: string };

function read(minute: number): ClockReading | null {
  if (!minute) return null;
  const at = new Date(minute * 60_000);
  return { time: timeFormat.format(at), date: dateFormat.format(at) };
}

export function useClock(): ClockReading | null {
  return read(useSyncExternalStore(subscribe, currentMinute, serverMinute));
}
