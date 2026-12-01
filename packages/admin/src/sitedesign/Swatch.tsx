/**
 * A colour swatch (T-079b; shared with the designed themes' list, T-110c).
 * Only a checked `#rrggbb` ever reaches the page (D-132), as an SVG fill, not
 * a style attribute: the admin's CSP allows no inline style.
 */
import styles from "./SiteDesign.module.css";
import { isColor } from "./types";

export function Swatch(props: { readonly color: string }) {
  if (!isColor(props.color)) return null;
  return (
    <svg className={styles.swatch} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="19" height="19" rx="3" fill={props.color} />
    </svg>
  );
}
