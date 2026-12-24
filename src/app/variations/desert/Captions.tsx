"use client";

import { bus, useChannel } from "./_scene/bus";
import cinema from "./cinema.module.css";

/**
 * Film-style caption lines (#14, L1). The cinematics system writes bus.caption ("" clears); the line is also the
 * scene's status for screen readers.
 */
export default function Captions() {
  const line = useChannel(bus.caption, "");
  return (
    <p className={cinema.captions} data-on={line !== ""} role="status" aria-live="polite" aria-atomic="true">
      {line}
    </p>
  );
}
