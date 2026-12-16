/**
 * The sidebar's Donor relations links (T-073b): Accessions, Deeds,
 * Donors, Donor links and Signed forms (S-076), shown only when the server lists the accessions for this person
 * (it answers 403 to anyone without Donor relations): the screens ask, the
 * server decides. The list's first page is the screens' own, so it is
 * asked for once.
 */
import type { NavEntry } from "../frame/SidebarNav";
import { useAccessionPages } from "./queries";
import { t } from "../i18n";

export function useDonorLinks(): NavEntry[] {
  const pages = useAccessionPages();
  if (pages.data === undefined) return [];
  return [
    { to: "/accessions", label: t("admin.accessions.donor_nav.accessions"), icon: "accession-tag" },
    { to: "/intakes", label: t("admin.accessions.donor_nav.intake"), icon: "archive-box" },
    { to: "/exits", label: t("admin.accessions.donor_nav.object_exit"), icon: "steamer-trunk" },
    { to: "/deeds", label: t("admin.accessions.donor_nav.deeds"), icon: "deed" },
    { to: "/donors", label: t("admin.accessions.donor_nav.donors"), icon: "ribbon-badge" },
    { to: "/donor-links", label: t("admin.accessions.donor_nav.donor_links"), icon: "key-ring" },
    {
      to: "/signed-forms",
      label: t("admin.accessions.donor_nav.signed_forms"),
      icon: "fountain-pen",
    },
  ];
}
