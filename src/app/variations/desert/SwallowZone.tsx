import cinema from "./cinema.module.css";

/**
 * The swallow zone (#2, L1): an empty scroll length between the hero and Experience. The swallow system scrubs the
 * sequence from its position (pre-roll as it rises, then pinned), so its height in cinema.module.css is the pacing.
 */
export default function SwallowZone() {
  return <div className={cinema.swallowZone} data-section="swallow" aria-hidden="true" />;
}
