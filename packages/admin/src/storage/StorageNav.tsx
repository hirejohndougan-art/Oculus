/**
 * The sidebar's Storage link (T-133c1), shown only when the server lets
 * this person read storage (it answers 403 to anyone who can't view records
 * on any site): the screen asks, the server decides.
 */
import type { NavEntry } from "../frame/SidebarNav";
import { useStorage } from "./queries";
import { t } from "../i18n";

export function useStorageLinks(): NavEntry[] {
  const storage = useStorage();
  if (storage.data === undefined) return [];
  return [
    {
      to: "/storage",
      label: t("admin.storage.storage_nav.rooms_shelves_and_boxes"),
      icon: "archive-box",
      end: true,
      keeps: ["/storage/locations/:locationId"],
    },
    {
      to: "/storage/shelf-report",
      label: t("admin.storage.storage_nav.shelf_report"),
      icon: "barcode-label",
    },
    {
      to: "/storage/containers",
      label: t("admin.storage.storage_nav.all_containers"),
      icon: "archive-box-teal",
    },
    {
      to: "/storage/box-sizes",
      label: t("admin.storage.places.box_sizes"),
      icon: "archive-box",
    },
    // What a treatment or a valuation says to look at again (S-634).
    { to: "/storage/care-due", label: t("care_due.title"), icon: "hourglass" },
  ];
}
