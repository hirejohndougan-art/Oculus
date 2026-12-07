/**
 * The home page's banner (John, 2026-12-07): a band the full width of the
 * screen above the site's header and menu, with the sign-in screen's
 * artifact icons falling through it (T-124), each falling, drifting and
 * turning at its own pace. Decoration only (`aria-hidden`); with "reduce
 * motion" on the icons stay still.
 *
 * The public pages allow no inline styles (style-src 'self'), so each
 * icon's place and pace are `nth-child` rules in the site's stylesheet
 * (`homeBannerCss`), fixed numbers; which drawings fall changes each day
 * (`homeBannerIcons`). The icons are drawn inline (`artifactIconHtml`), so
 * the band costs no extra requests: no script, nothing from elsewhere.
 */
import { ARTIFACT_ICONS } from "@oculus/core";

/** How many icons are in the band at once. */
export const HOME_BANNER_ICONS = 36;
const SIZES = [32, 40, 48, 56] as const;
const DURATION_SECONDS = 9;

/** A small seeded generator, so the layout is the same on every page load. */
function seeded(seed: number): () => number {
  let state = seed % 2147483647 || 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** The drawings falling today, one per icon place. */
export function homeBannerIcons(day: number = Math.floor(Date.now() / 86_400_000)): string[] {
  const drawings = ARTIFACT_ICONS.filter((icon) => icon.palette === "");
  if (drawings.length === 0) return [];
  const start = Math.abs(day * 37) % drawings.length;
  const out: string[] = [];
  for (let index = 0; index < HOME_BANNER_ICONS; index += 1) {
    const icon = drawings[(start + index * 7) % drawings.length];
    if (icon !== undefined) out.push(icon.id);
  }
  return out;
}

/** The band's rules: its size, the falling and turning, and each icon's place. */
export function homeBannerCss(): string {
  const random = seeded(20261207);
  const rules: string[] = [
    ".home-banner{position:relative;width:100%;height:10rem;overflow:hidden;background:#f3f5f9}",
    "@media (max-width:47.99rem){.home-banner{height:6rem}}",
    ".home-banner>span{position:absolute;top:-4rem;display:block;animation:home-fall 9s linear infinite;will-change:top,transform}",
    ".home-banner svg{display:block;width:100%;height:100%;transform:rotate(var(--turn));animation:inherit;animation-name:home-spin}",
    "@keyframes home-fall{from{top:-4rem;transform:translateX(0)}to{top:calc(100% + 1rem);transform:translateX(var(--drift))}}",
    "@keyframes home-spin{from{transform:rotate(var(--turn))}to{transform:rotate(calc(var(--turn) + var(--spin)))}}",
  ];
  for (let index = 0; index < HOME_BANNER_ICONS; index += 1) {
    const size = SIZES[Math.floor(random() * SIZES.length)] ?? 40;
    const duration = DURATION_SECONDS * (0.85 + random() * 0.3);
    const phase = (index * 0.6180339887) % 1; // even spacing in time
    const across = (index * 0.7548776662) % 1; // even spacing across
    const spin = (random() < 0.5 ? -1 : 1) * (120 + random() * 240);
    const drift = Math.round((random() * 2 - 1) * 30);
    const turn = Math.round(random() * 360);
    const rest = Math.round(((index * 0.569840291) % 1) * 80);
    rules.push(
      `.home-banner>span:nth-child(${String(index + 1)}){left:calc(${(across * 100).toFixed(2)}% - ${String(Math.round(size * 0.5))}px);width:${String(size)}px;height:${String(size)}px;animation-duration:${duration.toFixed(2)}s;animation-delay:${(-phase * duration).toFixed(2)}s;--drift:${String(drift)}px;--turn:${String(turn)}deg;--spin:${String(Math.round(spin))}deg;--rest:${String(rest)}%}`,
    );
  }
  rules.push(
    "@media (prefers-reduced-motion:reduce){.home-banner>span,.home-banner svg{animation:none}.home-banner>span{top:var(--rest)}}",
  );
  return rules.join("");
}
