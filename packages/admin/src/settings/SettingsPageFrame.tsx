/** A system setting's page: the browser's title names it and its group (S-562, T-204h). */
import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router";
import { t } from "../i18n";
import styles from "./Settings.module.css";
import { settingsPlace } from "./settingsPages";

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
  return <div className={styles.settingsPage}>{props.children}</div>;
}
