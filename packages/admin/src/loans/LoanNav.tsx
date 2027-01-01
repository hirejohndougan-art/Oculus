/**
 * The sidebar's Loans links (T-076b2): the loan book, the overdue list and
 * the unexplained moves, shown only when the server lists loans for this
 * person (it answers 403 to anyone who can't view records on any site): the
 * screens ask, the server decides.
 */
import type { NavEntry } from "../frame/SidebarNav";
import { useLoans } from "./queries";
import { t } from "../i18n";

export function useLoanLinks(): NavEntry[] {
  const loans = useLoans();
  if (loans.data === undefined) return [];
  return [
    {
      to: "/loans",
      label: t("admin.loans.loan_nav.loan_book"),
      icon: "steamer-trunk",
      end: true,
      keeps: ["/loans/:loanId/*"],
    },
    { to: "/loans/overdue", label: t("admin.loans.loan_nav.overdue"), icon: "hourglass" },
    { to: "/loans/due", label: t("admin.loans.due.title"), icon: "hourglass" },
    {
      to: "/loans/unexplained",
      label: t("admin.loans.loan_nav.unexplained_moves"),
      icon: "barometer",
    },
  ];
}
