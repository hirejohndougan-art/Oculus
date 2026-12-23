/** The sidebar's Deaccessions link, apart from the screens so the frame doesn't fetch them (S-552). */
import type { NavEntry } from "../frame/SidebarNav";
import { useDeaccessions } from "./queries";
import { t } from "../i18n";

/** The sidebar's link, shown only when the server lists deaccessions for this person. */
export function useDeaccessionLinks(): NavEntry[] {
  const list = useDeaccessions();
  if (list.data === undefined) return [];
  return [
    {
      to: "/deaccessions",
      label: t("admin.deaccessions.deaccessions.deaccessions"),
      icon: "picture-frame",
      end: true,
    },
  ];
}
