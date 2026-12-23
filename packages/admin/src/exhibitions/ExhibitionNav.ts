/** The sidebar's Exhibitions link, apart from the screens so the frame doesn't fetch them (S-552). */
import type { NavEntry } from "../frame/SidebarNav";
import { useExhibitions } from "./queries";
import { t } from "../i18n";

/** The sidebar's link, shown only when the server lists exhibitions for this person. */
export function useExhibitionLinks(): NavEntry[] {
  const list = useExhibitions();
  if (list.data === undefined) return [];
  return [
    {
      to: "/exhibitions",
      label: t("admin.exhibitions.exhibitions.exhibitions"),
      icon: "picture-frame",
      end: true,
    },
  ];
}
