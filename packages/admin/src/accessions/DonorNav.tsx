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

export function DonorNav() {
  const pages = useAccessionPages();
  if (pages.data === undefined) return null;
  return (
    <div className={styles.navGroup}>
      <span className={styles.selectorLabel}>Donor relations</span>
      <ul className={styles.navList} aria-label="Donor relations">
        <li>
          <NavLink className={styles.navLink} to="/accessions">
            <NavIcon id="accession-tag" />
            Accessions
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/intakes">
            <NavIcon id="archive-box" />
            Intake
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/exits">
            <NavIcon id="steamer-trunk" />
            Object exit
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/deeds">
            <NavIcon id="deed" />
            Deeds
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/donors">
            <NavIcon id="ribbon-badge" />
            Donors
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/donor-links">
            <NavIcon id="key-ring" />
            Donor links
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/signed-forms">
            <NavIcon id="fountain-pen" />
            Signed forms
          </NavLink>
        </li>
      </ul>
    </div>
  );
}
