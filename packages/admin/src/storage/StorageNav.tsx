/**
 * The sidebar's Storage link (T-133c1), shown only when the server lets
 * this person read storage (it answers 403 to anyone who can't view records
 * on any site): the screen asks, the server decides.
 */
import { NavLink } from "react-router";
import styles from "../frame/Frame.module.css";
import { NavIcon } from "../icons/NavIcon";
import { useStorage } from "./queries";
import { t } from "../i18n";

export function StorageNav() {
  const storage = useStorage();
  if (storage.data === undefined) return null;
  return (
    <div className={styles.navGroup}>
      <span className={styles.selectorLabel}>{t("admin.storage.storage_nav.storage")}</span>
      <ul className={styles.navList} aria-label={t("admin.storage.storage_nav.storage")}>
        <li>
          <NavLink className={styles.navLink} to="/storage" end>
            <NavIcon id="archive-box" />
            {t("admin.storage.storage_nav.rooms_shelves_and_boxes")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/storage/shelf-report">
            <NavIcon id="barcode-label" />
            {t("admin.storage.storage_nav.shelf_report")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/storage/containers">
            <NavIcon id="archive-box-teal" />
            {t("admin.storage.storage_nav.all_containers")}
          </NavLink>
        </li>
      </ul>
    </div>
  );
}
