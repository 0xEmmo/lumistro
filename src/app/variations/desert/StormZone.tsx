import storm from "./storm.module.css";

/**
 * A storm zone (#10, L3): stormA between Experience and Work, stormB between Work and Contact. An empty 180svh stretch
 * of scroll: the storm system scrubs the sandstorm across it, and StormVeil covers it when there is no WebGL.
 */
export default function StormZone({ which }: { which: "A" | "B" }) {
  return <div className={storm.zone} data-section={which === "A" ? "stormA" : "stormB"} aria-hidden="true" />;
}
