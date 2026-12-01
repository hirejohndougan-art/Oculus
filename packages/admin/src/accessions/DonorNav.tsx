/**
 * The sidebar's Donor relations links (T-073b): Accessions, Deeds, Signed
 * forms (T-067f3), Donor links (T-067d2) and Donors, shown only when the server lists the accessions for this person
 * (it answers 403 to anyone without Donor relations): the screens ask, the
 * server decides. The list's first page is the screens' own, so it is
 * asked for once.
 */
import { NavLink } from "react-router";
import styles from "../frame/Frame.module.css";
import { useAccessionPages } from "./queries";

export function DonorNav() {
  const pages = useAccessionPages();
  if (pages.data === undefined) return null;
  return (
    <div className={styles.navGroup}>
      <span className={styles.selectorLabel}>Donor relations</span>
      <ul className={styles.navList} aria-label="Donor relations">
        <li>
          <NavLink className={styles.navLink} to="/accessions">
            Accessions
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/deeds">
            Deeds
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/signed-forms">
            Signed forms
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/donor-links">
            Donor links
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/donors">
            Donors
          </NavLink>
        </li>
      </ul>
    </div>
  );
}
