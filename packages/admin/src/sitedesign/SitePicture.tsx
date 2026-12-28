/**
 * The site drawn small in a look's colors and fonts (S-2830, after
 * design/2026-12-27-mockups, "Colors and fonts"), so a change is seen before
 * it is saved. Only for the eye: what it shows is said in words beside it.
 */
import { fontStack } from "@oculus/core/theme-color-roles";
import { t } from "../i18n";
import styles from "./Results.module.css";
import type { ColorRole, FontUse } from "./types";

export type Colors = Readonly<Record<ColorRole, string>>;
export type Fonts = Readonly<Record<FontUse, string>>;

const stack = (font: string): string => fontStack(font as Parameters<typeof fontStack>[0]);

/** A whole page: the bar, a card, a button and the foot. */
export function SitePicture(props: {
  readonly colors: Colors;
  readonly fonts: Fonts;
  readonly name: string;
}) {
  const { colors: c, fonts } = props;
  return (
    <div
      className={styles.site}
      aria-hidden="true"
      style={{ background: c.page, color: c.text, fontFamily: stack(fonts.body) }}
    >
      <div
        className={styles.siteBar}
        style={{ background: c.headerBackground, color: c.headerText }}
      >
        <b style={{ color: c.headerTitle, fontFamily: stack(fonts.heading) }}>{props.name}</b>
        <span>{t("look.seen.home")}</span>
        <span>{t("look.seen.search")}</span>
        <span>{t("look.seen.browse")}</span>
        <span>{t("look.seen.exhibits")}</span>
      </div>
      <div className={styles.sitePage}>
        <b
          className={styles.siteTitle}
          style={{ color: c.heading, fontFamily: stack(fonts.heading) }}
        >
          {t("look.seen.title")}
        </b>
        <div className={styles.siteCard} style={{ background: c.surface, borderColor: c.border }}>
          <i style={{ background: c.placeholderBackground, borderColor: c.border }} />
          <div>
            <p>{t("look.seen.words")}</p>
            <p style={{ color: c.muted }}>{t("look.seen.date")}</p>
            <u style={{ color: c.link }}>{t("look.seen.link")}</u>
          </div>
        </div>
        <span className={styles.siteButton} style={{ background: c.accent, color: c.onAccent }}>
          {t("look.seen.search")}
        </span>
      </div>
      <div
        className={styles.siteFoot}
        style={{ background: c.footerBackground, color: c.footerText }}
      >
        {t("look.seen.foot")}
      </div>
    </div>
  );
}

/** The same in few lines, for a theme's card. */
export function SmallPicture(props: {
  readonly colors: Colors;
  readonly fonts: Fonts;
  readonly name: string;
}) {
  const { colors: c, fonts } = props;
  return (
    <div className={styles.small} aria-hidden="true" style={{ background: c.page }}>
      <div style={{ background: c.headerBackground }} />
      <div>
        <b style={{ color: c.heading, fontFamily: stack(fonts.heading) }}>{props.name}</b>
        <i style={{ background: c.muted }} />
        <i style={{ background: c.muted }} />
        <u style={{ background: c.accent }} />
      </div>
    </div>
  );
}
