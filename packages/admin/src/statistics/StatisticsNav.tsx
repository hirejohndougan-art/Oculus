/** The four pages of a site's statistics (T-151, T-203), each at its own address. */
import { NavLink } from "react-router";
import { t } from "../i18n";
import styles from "./Insights.module.css";

export function StatisticsNav(props: { readonly siteId: string }) {
  const base = `/sites/${props.siteId}/statistics`;
  return (
    <nav className={styles.nav} aria-label={t("statistics.title")}>
      <NavLink to={base} end>
        {t("insights.nav.usage")}
      </NavLink>
      <NavLink to={`${base}/visitors`}>{t("insights.nav.visitors")}</NavLink>
      <NavLink to={`${base}/heatmaps`}>{t("insights.nav.heatmaps")}</NavLink>
      <NavLink to={`${base}/settings`}>{t("insights.nav.settings")}</NavLink>
    </nav>
  );
}
