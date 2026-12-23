"use client";

import { useEffect, useState } from "react";
import { site } from "@/content/site";

const format = () =>
  new Intl.DateTimeFormat("en-GB", { timeZone: site.timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

/** Lagos time, rendered after mount so the server never guesses the clock. */
export default function LagosTime({ suffix = "in Lagos" }: { suffix?: string }) {
  const [time, setTime] = useState<string | null>(null);

  useEffect(() => {
    const first = requestAnimationFrame(() => setTime(format()));
    const id = setInterval(() => setTime(format()), 15_000);
    return () => {
      cancelAnimationFrame(first);
      clearInterval(id);
    };
  }, []);

  return (
    <time suppressHydrationWarning>
      {time ?? "--:--"} {suffix}
    </time>
  );
}
