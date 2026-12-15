/**
 * The sidebar's Donor relations links (T-073b): Accessions, Deeds,
 * Donors, Donor links and Signed forms (S-076), shown only when the server lists the accessions for this person
 * (it answers 403 to anyone without Donor relations): the screens ask, the
 * server decides. The list's first page is the screens' own, so it is
 * asked for once.
 */
import { NavLink } from "react-router";
import styles from "../frame/Frame.module.css";
import { useAccessionPages } from "./queries";
import { NavIcon } from "../icons/NavIcon";
import { t } from "../i18n";

export function DonorNav() {
  const pages = useAccessionPages();
  if (pages.data === undefined) return null;
  return (
    <div className={styles.navGroup}>
      <span className={styles.selectorLabel}>
        {t("admin.accessions.donor_nav.donor_relations")}
      </span>
      <ul className={styles.navList} aria-label={t("admin.accessions.donor_nav.donor_relations")}>
        <li>
          <NavLink className={styles.navLink} to="/accessions">
            <NavIcon id="accession-tag" />
            {t("admin.accessions.donor_nav.accessions")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/intakes">
            <NavIcon id="archive-box" />
            {t("admin.accessions.donor_nav.intake")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/exits">
            <NavIcon id="steamer-trunk" />
            {t("admin.accessions.donor_nav.object_exit")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/deeds">
            <NavIcon id="deed" />
            {t("admin.accessions.donor_nav.deeds")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/donors">
            <NavIcon id="ribbon-badge" />
            {t("admin.accessions.donor_nav.donors")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/donor-links">
            <NavIcon id="key-ring" />
            {t("admin.accessions.donor_nav.donor_links")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/signed-forms">
            <NavIcon id="fountain-pen" />
            {t("admin.accessions.donor_nav.signed_forms")}
          </NavLink>
        </li>
      </ul>
    </div>
  );
}
