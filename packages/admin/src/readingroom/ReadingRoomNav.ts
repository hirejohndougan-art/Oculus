/** The sidebar's Reading room links, apart from the screens so the frame doesn't fetch them (S-552). */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { NavEntry } from "../frame/SidebarNav";
import { t } from "../i18n";

export const RESEARCHERS = ["researchers"] as const;

/** The sidebar's Reading room links, shown only when the server lists researchers for this person. */
export function useReadingRoomLinks(): NavEntry[] {
  const list = useQuery({
    queryKey: RESEARCHERS,
    queryFn: () => api<{ researchers: unknown[] }>("/api/researchers"),
  });
  if (list.data === undefined) return [];
  return [
    {
      to: "/researchers",
      label: t("admin.readingroom.reading_room.researchers"),
      icon: "magnifier",
    },
    { to: "/checkouts", label: t("admin.readingroom.reading_room.checkouts"), icon: "archive-box" },
    { to: "/copies", label: t("readingroom.copies"), icon: "magnifier" },
    { to: "/reading-room/statistics", label: t("readingroom.statistics"), icon: "archive-box" },
  ];
}
