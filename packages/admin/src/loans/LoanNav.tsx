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

export function LoanNav() {
  const loans = useLoans();
  if (loans.data === undefined) return null;
  return (
    <div className={styles.navGroup}>
      <span className={styles.selectorLabel}>Loans</span>
      <ul className={styles.navList} aria-label="Loans">
        <li>
          <NavLink className={styles.navLink} to="/loans" end>
            <NavIcon id="steamer-trunk" />
            Loan book
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/loans/overdue">
            <NavIcon id="hourglass" />
            Overdue
          </NavLink>
        </li>
        <li>
          <NavLink className={styles.navLink} to="/loans/unexplained">
            <NavIcon id="barometer" />
            Unexplained moves
          </NavLink>
        </li>
      </ul>
    </div>
  );
}
