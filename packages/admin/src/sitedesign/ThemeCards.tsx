/**
 * Design › Theme (S-2830, after design/2026-12-27-mockups, "Theme"): the look
 * the site has now, then the others. "See it on my site" opens the real site
 * in that look for this browser alone; Apply puts it on the site, as before.
 */
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import styles from "./Results.module.css";
import { useOpenSite } from "./OpenSite";
import { SmallPicture } from "./SitePicture";
import { ThemePreview } from "./ThemePreview";
import type { InstalledTheme, SiteThemeView } from "./types";

export function ThemeCards(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly themes: readonly InstalledTheme[];
  readonly current: SiteThemeView | null;
  readonly busy: boolean;
  readonly onApply: (theme: InstalledTheme["theme"]) => void;
}) {
  const { siteId, themes, current } = props;
  const { press, problem, busy } = useOpenSite(siteId);
  const now = themes.find(({ theme }) => theme.key === current?.themeKey)?.theme;
  const others = themes.filter(({ theme }) => theme !== now);
  const changed =
    Object.keys({ ...current?.adjustments.colors, ...current?.adjustments.fonts }).length > 0;
  return (
    <>
      {current === null ? null : (
        <section className={`${styles.card} ${styles.now}`} aria-labelledby="look-now">
          <SmallPicture
            colors={current.effective.colors}
            fonts={current.effective.fonts}
            name={props.siteName}
          />
          <div>
            <h3 id="look-now">{t("look.now")}</h3>
            <p>
              {t(changed ? "look.now_changed" : "look.now_is", {
                name: now?.name ?? current.themeKey,
              })}
            </p>
            <p className={styles.links}>
              <TextLink href={`/sites/${siteId}/design/theme-settings`}>
                {t("look.change_colors")}
              </TextLink>
              <Button
                variant="link"
                onPress={() => {
                  const title = document.getElementById("site-packs-title");
                  title?.setAttribute("tabindex", "-1");
                  title?.scrollIntoView({ block: "start" });
                  title?.focus();
                }}
              >
                {t("look.save_copy")}
              </Button>
            </p>
          </div>
        </section>
      )}
      {others.length === 0 ? null : (
        <>
          <h3 className={records.sectionTitle}>
            {t(current === null ? "look.choose" : "look.try_another")}
          </h3>
          {problem === undefined ? null : (
            <Note tone="amber" alert>
              {problem}
            </Note>
          )}
          <ul className={styles.themes}>
            {others.map(({ theme }) => (
              <li key={theme.key} className={styles.card}>
                <ThemePreview themeKey={theme.key} version={theme.version} />
                <div>
                  <h4>{theme.name}</h4>
                  <p>{theme.description}</p>
                </div>
                <div className={styles.links}>
                  <Button
                    variant="secondary"
                    aria-label={t("look.see_label", { name: theme.name })}
                    isDisabled={busy}
                    onPress={() => {
                      press({ theme: theme.key });
                    }}
                  >
                    {t("look.see")}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={t("admin.sitedesign.site_design.apply_theme", {
                      theme: theme.name,
                    })}
                    isDisabled={props.busy}
                    onPress={() => {
                      props.onApply(theme);
                    }}
                  >
                    {t("admin.sitedesign.site_design.apply")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <p className={records.meta}>{t("look.count", { count: themes.length })}</p>
        </>
      )}
    </>
  );
}
