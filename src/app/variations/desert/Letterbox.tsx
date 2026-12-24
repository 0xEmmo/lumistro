"use client";

import { bus, useChannel } from "./_scene/bus";
import cinema from "./cinema.module.css";

/** Cinema bars (#14, L1). They slide in while bus.letterbox is true (the cinematics system sets it). */
export default function Letterbox() {
  const on = useChannel(bus.letterbox, false);
  return (
    <div className={cinema.letterbox} data-on={on} aria-hidden="true">
      <i />
      <i />
    </div>
  );
}
