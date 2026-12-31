/** A system setting's page: its own name is its title, here and in the browser (S-562, T-204h, S-3660). */
import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router";
import { t } from "../i18n";
import styles from "./Settings.module.css";
import { settingsPlace } from "./settingsPages";
import { SettingsPageName } from "./SettingsTitle";
import records from "../records/Records.module.css";

export function SettingsPageFrame(props: { readonly children: ReactNode }) {
  const place = settingsPlace(useLocation().pathname);
  const title = t("admin.settings.settings.system_settings");
  const before = useRef<string | undefined>(undefined);
  useEffect(() => {
    before.current ??= document.title;
    return () => {
      if (before.current !== undefined) document.title = before.current;
    };
  }, []);
  const pageName = place?.page.label();
  const categoryName = place?.category.label();
  useEffect(() => {
    if (pageName === undefined || categoryName === undefined) return;
    document.title = `${pageName} · ${categoryName} · ${title} · Oculus`;
  }, [pageName, categoryName, title]);
  return (
    <SettingsPageName value={pageName}>
      <h1 className={records.pageTitle}>{pageName ?? title}</h1>
      <div className={styles.settingsPage}>{props.children}</div>
    </SettingsPageName>
  );
}
