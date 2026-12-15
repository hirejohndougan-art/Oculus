/**
 * The sidebar's Loans links (T-076b2): the loan book, the overdue list and
 * the unexplained moves, shown only when the server lists loans for this
 * person (it answers 403 to anyone who can't view records on any site): the
 * screens ask, the server decides.
 */
import { NavLink } from "react-router";
import styles from "../frame/Frame.module.css";
import { useLoans } from "./queries";
import { NavIcon } from "../icons/NavIcon";
import { t } from "../i18n";

export function LoanNav() {
  const loans = useLoans();
  if (loans.data === undefined) return null;
  return (
    <div className={styles.navGroup}>
      <span className={styles.selectorLabel}>{t("admin.loans.loan_nav.loans")}</span>
      <ul className={styles.navList} aria-label={t("admin.loans.loan_nav.loans")}>
        <li>
          <NavLink className={styles.navLink} to="/loans" end>
            <NavIcon id="steamer-trunk" />
            {t("admin.loans.loan_nav.loan_book")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/loans/overdue">
            <NavIcon id="hourglass" />
            {t("admin.loans.loan_nav.overdue")}
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/loans/unexplained">
            <NavIcon id="barometer" />
            {t("admin.loans.loan_nav.unexplained_moves")}
          </NavLink>
        </li>
      </ul>
    </div>
  );
}
