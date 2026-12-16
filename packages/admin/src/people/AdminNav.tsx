/**
 * The sidebar's links to People, Roles and the Audit trail (T-048), shown
 * only where the server answers: the screens ask, the server decides.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-aria-components";
import { useLocation } from "react-router";
import { api } from "../api";
import styles from "./People.module.css";
import { usePeople } from "./shared";
import { NavIcon } from "../icons/NavIcon";
import { t } from "../i18n";

export const AUDIT_ACCESS_KEY = ["audit", "access"] as const;

export function AdminNav(props: { readonly systemManager?: boolean } = {}) {
  const location = useLocation();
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
    enabled: props.systemManager !== true,
    queryFn: () => api<{ records?: unknown[] }>("/api/deleted-records?limit=1"),
  });
  const links: [string, string, string][] = [];
  if (people.data !== undefined)
    links.push(["/people", "People", "ribbon-badge"], ["/roles", "Roles", "key"]);
  if (audit.data !== undefined) links.push(["/audit", "Audit trail", "logbook"]);
  if (props.systemManager === true || (deleted.data?.records?.length ?? 0) > 0)
    links.push(["/deleted-records", t("deleted.nav"), "logbook"]);
  if (deeds.data !== undefined) links.push(["/deed-templates", "Deed templates", "will"]);
  if (links.length === 0) return null;
  return (
    <ul className={styles.nav} aria-label={t("admin.people.admin_nav.administration")}>
      {links.map(([href, label, icon]) => (
        <li key={href}>
          <Link
            className={styles.navLink}
            href={href}
            {...(location.pathname.startsWith(href) ? { "aria-current": "page" as const } : {})}
          >
            <NavIcon id={icon} />
            {label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
