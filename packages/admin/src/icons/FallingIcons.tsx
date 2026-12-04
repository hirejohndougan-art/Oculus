/**
 * The sign-in screens' artwork (T-124, John 2026-12-03): the artifact icons
 * tumbling down the whole screen behind the form's card, spread evenly across its width
 * (the edge ones partly cut off) and over time, each falling, drifting and
 * turning at its own pace. A different set of drawings on every visit.
 *
 * Decoration only (`aria-hidden`). With "reduce motion" on, the icons stay
 * still where they are (the stylesheet turns the animation off).
 *
 * The per-icon numbers go in as CSS custom properties through React's style
 * object, which sets them through the CSSOM, so the admin's policy (no
 * inline styles in markup) is kept.
 */
import { useMemo, type CSSProperties } from "react";
import { ARTIFACT_ICONS } from "./artifact-icons";
import { ArtifactIcon } from "./ArtifactIcon";
import styles from "./FallingIcons.module.css";

/** How many icons are in the air at once. */
export const FALLING_ICON_COUNT = 90;
const SIZES = [32, 40, 48, 56] as const;
const DURATION_SECONDS = 16;

interface Falling {
  readonly key: string;
  readonly id: string;
  readonly size: number;
  readonly style: CSSProperties;
}

/** A small seeded generator, so one visit's layout is steady across renders. */
function seeded(seed: number): () => number {
  let state = seed % 2147483647 || 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** Chooses and places the icons. Exported for its test. */
export function fallingIcons(seed: number, count: number = FALLING_ICON_COUNT): readonly Falling[] {
  const random = seeded(seed);
  const drawings = ARTIFACT_ICONS.filter((icon) => icon.palette === "");
  const start = Math.floor(random() * drawings.length);
  const out: Falling[] = [];
  for (let index = 0; index < count; index += 1) {
    const icon = drawings[(start + index * 7) % drawings.length];
    if (icon === undefined) continue;
    const size = SIZES[Math.floor(random() * SIZES.length)] ?? 40;
    const duration = DURATION_SECONDS * (0.85 + random() * 0.3);
    const phase = (index * 0.6180339887) % 1; // even spacing in time
    const across = (index * 0.7548776662) % 1; // even spacing across
    const spin = (random() < 0.5 ? -1 : 1) * (120 + random() * 240);
    out.push({
      key: `${String(index)}-${icon.id}`,
      id: icon.id,
      size,
      style: {
        "--across": across.toFixed(4),
        "--size": `${String(size)}px`,
        "--drift": `${String(Math.round((random() * 2 - 1) * 30))}px`,
        "--turn": `${String(Math.round(random() * 360))}deg`,
        "--spin": `${String(Math.round(spin))}deg`,
        "--rest": `${String(Math.round(((index * 0.569840291) % 1) * 100))}%`,
        animationDuration: `${duration.toFixed(2)}s`,
        animationDelay: `${(-phase * duration).toFixed(2)}s`,
      } as CSSProperties,
    });
  }
  return out.sort((a, b) => a.size - b.size);
}

/** One layout per page load: a different set of drawings on every visit. */
const VISIT_SEED = Math.floor(Math.random() * 2147483646) + 1;

export function FallingIcons() {
  const icons = useMemo(() => fallingIcons(VISIT_SEED), []);
  return (
    <div className={styles.sky} aria-hidden="true" data-testid="falling-icons">
      {icons.map((icon) => (
        <span key={icon.key} className={styles.fall} style={icon.style}>
          <ArtifactIcon id={icon.id} size={icon.size} className={styles.icon} />
        </span>
      ))}
    </div>
  );
}
