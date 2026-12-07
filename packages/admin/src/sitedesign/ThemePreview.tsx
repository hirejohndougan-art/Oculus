/**
 * A theme's preview picture on its card (John, 2026-12-07): a small public
 * page drawn by the server from the theme's own colours, fonts, corners and
 * header style (`GET /api/themes/:key/preview.svg`). Decorative: the card's
 * name and description say what the theme is.
 */
import styles from "./SiteDesign.module.css";

export function ThemePreview(props: { readonly themeKey: string; readonly version?: string }) {
  const v = props.version === undefined ? "" : `?v=${encodeURIComponent(props.version)}`;
  return (
    <img
      className={styles.themePreview}
      src={`/api/themes/${encodeURIComponent(props.themeKey)}/preview.svg${v}`}
      alt=""
      width={320}
      height={200}
      loading="lazy"
      decoding="async"
    />
  );
}
