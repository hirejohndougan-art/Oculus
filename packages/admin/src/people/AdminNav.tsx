/**
 * The sidebar's links to People, Roles and the Audit trail (T-048), shown
 * only where the server answers: the screens ask, the server decides.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { usePeople } from "./shared";
import type { NavEntry } from "../frame/SidebarNav";
import { t } from "../i18n";

export const AUDIT_ACCESS_KEY = ["audit", "access"] as const;

export function useAdminLinks(systemManager = false): NavEntry[] {
  const people = usePeople();
  const audit = useQuery({
    queryKey: AUDIT_ACCESS_KEY,
    queryFn: () => api<unknown>("/api/audit?limit=1"),
  });
  // Deed of gift templates (T-069e): shown when the server lists them.
  const deeds = useQuery({
    queryKey: ["deed-templates", "access"],
    queryFn: () => api<unknown>("/api/deed-templates"),
  });
  // The Deleted list (S-556b): for a system manager (who also sets its
  // days), and for anyone else while it lists a record they may restore.
  const deleted = useQuery({
    queryKey: ["deleted-records", "access"],
    enabled: !systemManager,
    queryFn: () => api<{ records?: unknown[] }>("/api/deleted-records?limit=1"),
  });
  const links: NavEntry[] = [];
  if (people.data !== undefined)
    links.push(
      { to: "/people", label: t("frame.nav.people"), icon: "ribbon-badge" },
      { to: "/roles", label: t("frame.nav.roles"), icon: "key" },
    );
  if (audit.data !== undefined)
    links.push({ to: "/audit", label: t("frame.nav.audit"), icon: "logbook" });
  if (systemManager || (deleted.data?.records?.length ?? 0) > 0)
    links.push({ to: "/deleted-records", label: t("deleted.nav"), icon: "logbook" });
  if (deeds.data !== undefined)
    links.push({ to: "/deed-templates", label: t("frame.nav.deed_templates"), icon: "will" });
  return links;
}
