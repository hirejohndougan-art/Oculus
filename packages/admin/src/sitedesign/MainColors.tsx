/**
 * Design › Colors, first (S-2830): the six colors people see most, each a
 * square to press, and the font for headings, beside the site drawn with them
 * and whether its words can be read. LookFields.tsx has every color, behind
 * "Show every color".
 */
import type { ReactNode } from "react";
import { MIN_TEXT_CONTRAST, contrastRatio, contrastReport, pairsFor } from "@oculus/core/contrast";
import { fontStack } from "@oculus/core/theme-color-roles";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import styles from "./Results.module.css";
import { labelOf, type TypedColors } from "./LookFields";
import { SitePicture, type Colors, type Fonts } from "./SitePicture";
import { FONTS, isColor, type ColorRole } from "./types";

/** Each with the last part of its words' names. */
const MAIN = [
  ["headerBackground", "bar"],
  ["page", "page"],
  ["heading", "heading"],
  ["link", "link"],
  ["accent", "buttons"],
  ["footerBackground", "foot"],
] as const satisfies readonly (readonly [ColorRole, string])[];

/** What the words of a pair may become, to be read again. */
const INKS = ["#1a1a1a", "#ffffff"] as const;

/** Pairs of colors in use whose words or edges can't be read well enough. */
export const hardToRead = (colors: Colors, headerStyle?: string) =>
  contrastReport(colors, headerStyle as Parameters<typeof contrastReport>[1]).problems;

/**
 * What to change so that everything can be read: each color of words that
 * can't be made dark or light, whichever reads best on all that is behind it.
 * Where neither does (a dark page with light cards), the cards and boxes take
 * the page's color first.
 */
export function madeReadable(
  colors: Colors,
  headerStyle?: string,
): Partial<Record<ColorRole, string>> {
  const pairs = pairsFor(headerStyle as Parameters<typeof pairsFor>[0]);
  const fix = (from: Colors) => {
    const out: Partial<Record<ColorRole, string>> = {};
    for (const { foreground } of hardToRead(from, headerStyle)) {
      const behind = pairs.filter((p) => p.foreground === foreground).map((p) => p.background);
      const least = (ink: string) => Math.min(...behind.map((b) => contrastRatio(ink, from[b])));
      out[foreground] = least(INKS[0]) >= least(INKS[1]) ? INKS[0] : INKS[1];
    }
    return out;
  };
  const words = fix(colors);
  if (hardToRead({ ...colors, ...words }, headerStyle).length === 0) return words;
  const cards = { surface: colors.page, inputBackground: colors.page };
  return { ...cards, ...fix({ ...colors, ...cards }) };
}

export function MainColors(props: {
  readonly siteName: string;
  /** What the site has changed, as typed. */
  readonly own: TypedColors;
  /** What it is drawn with now. */
  readonly colors: Colors;
  readonly fonts: Fonts;
  /** The theme's header: one without a bar has its words on the page. */
  readonly headerStyle: string | undefined;
  readonly disabled: boolean;
  readonly onColor: (role: ColorRole, value: string) => void;
  readonly onHeadingFont: (font: string) => void;
  /** Every color and font. */
  readonly every: ReactNode;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
}) {
  const { colors, fonts, own, onColor } = props;
  const problems = hardToRead(colors, props.headerStyle);
  return (
    <div className={styles.beside}>
      <div className={styles.stack}>
        <section className={styles.card} aria-labelledby="main-colors">
          <h3 id="main-colors">{t("look.colors")}</h3>
          <p>{t("look.colors_help")}</p>
          <ul className={styles.colors}>
            {MAIN.map(([role, said]) => (
              <li key={role}>
                <label>
                  <input
                    type="color"
                    value={colors[role]}
                    disabled={props.disabled}
                    onChange={(event) => {
                      onColor(role, event.target.value);
                    }}
                  />
                  <span>
                    <strong>{t(`look.color.${said}`)}</strong>
                    <small>{t(`look.color_help.${said}`)}</small>
                  </span>
                </label>
                {isColor(own[role]) ? (
                  <Button
                    variant="link"
                    aria-label={t("look.as_theme_label", { name: t(`look.color.${said}`) })}
                    onPress={() => {
                      onColor(role, "");
                    }}
                  >
                    {t("look.as_theme")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <Button
            variant="link"
            expanded={props.open}
            onPress={() => {
              props.onOpen(!props.open);
            }}
          >
            {t(props.open ? "look.fewer_colors" : "look.every_color")}
          </Button>
        </section>
        <section className={styles.card} aria-labelledby="heading-font">
          <h3 id="heading-font">{t("look.heading_font")}</h3>
          <div className={styles.fonts} role="group" aria-labelledby="heading-font">
            {[
              // A font only the theme itself may have.
              ...(Object.hasOwn(FONTS, fonts.heading)
                ? []
                : [[fonts.heading, t("look.theme_font")] as const]),
              ...Object.entries(FONTS),
            ].map(([id, name]) => (
              <button
                key={id}
                type="button"
                aria-pressed={fonts.heading === id}
                disabled={props.disabled}
                style={{ fontFamily: fontStack(id as Parameters<typeof fontStack>[0]) }}
                onClick={() => {
                  props.onHeadingFont(id);
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </section>
      </div>
      <div className={`${styles.stack} ${styles.seen}`}>
        <h3 className={records.sectionTitle}>{t("look.seen")}</h3>
        <SitePicture colors={colors} fonts={fonts} name={props.siteName} />
        <div role="status">
          {problems.length === 0 ? (
            <Note tone="green">{t("look.readable")}</Note>
          ) : (
            <Note tone="amber">
              {t("look.hard_to_read")}
              <ul className={records.issues}>
                {problems.map((p) => (
                  <li key={`${p.foreground}/${p.background}`}>
                    {t(p.minimum < MIN_TEXT_CONTRAST ? "look.hard_edge" : "look.hard_pair", {
                      words: labelOf(p.foreground),
                      behind: labelOf(p.background),
                    })}
                  </li>
                ))}
              </ul>
            </Note>
          )}
        </div>
        {problems.length === 0 ? null : (
          <div>
            <Button
              variant="secondary"
              isDisabled={props.disabled}
              onPress={() => {
                for (const [role, value] of Object.entries(
                  madeReadable(colors, props.headerStyle),
                )) {
                  onColor(role as ColorRole, value);
                }
              }}
            >
              {t("look.make_readable")}
            </Button>
          </div>
        )}
      </div>
      {props.open ? <div className={styles.whole}>{props.every}</div> : null}
    </div>
  );
}
