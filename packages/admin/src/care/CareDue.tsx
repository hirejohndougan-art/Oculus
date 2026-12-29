/**
 * What care is overdue or due soon, in a few lines (S-555, D-670): on a
 * site's first page (`siteId`) and on the Storage screen (every site the
 * person may read). Left out when nothing is due, or the server doesn't
 * give the list.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { CARE_KEY, carePath, plannedPath, type CareList, type PlannedCheck } from "./care-words";

/** The most tasks named before "and more". */
const SHOWN = 5;

export default function CareDue(props: { readonly siteId?: string }) {
  const query = { siteId: props.siteId, due: true };
  const list = useQuery({
    queryKey: [...CARE_KEY, query],
    queryFn: () => api<CareList>(carePath(query)),
    retry: false,
  });
  const planned = useQuery({
    queryKey: [...CARE_KEY, "checks", query],
    queryFn: async () => (await api<{ checks: PlannedCheck[] }>(plannedPath(query))).checks,
    retry: false,
  });
  // Tasks and planned condition checks (S-632) together, the soonest first.
  const due = [
    ...(list.data?.tasks ?? []).map((task) => ({
      id: task.id,
      what: task.what,
      target: task.targetLabel,
      when: task.nextDue,
      siteId: task.siteId,
      overdue: task.state === "overdue",
    })),
    ...(planned.data ?? []).map((c) => ({
      id: c.recordId,
      what: t("condition.check.one"),
      target: c.title,
      when: c.nextCheckOn,
      siteId: c.siteId,
      overdue: c.state === "overdue",
    })),
  ].sort((a, b) => a.when.localeCompare(b.when));
  if (due.length === 0) return null;
  const sites = [...new Set(due.map((d) => d.siteId))];
  const overdue = due.filter((d) => d.overdue).length;
  return (
    <Note tone={overdue > 0 ? "amber" : "blue"}>
      <strong>{t("care.due.title", { count: due.length, overdue })}</strong>
      {list.data?.more === true ? <p>{t("care.more")}</p> : null}
      <ul>
        {due.slice(0, SHOWN).map((d) => (
          <li key={d.id}>{t("care.due.line", { what: d.what, target: d.target, when: d.when })}</li>
        ))}
      </ul>
      {sites.map((site) => (
        <span key={site}>
          <TextLink href={`/sites/${site}/care`}>{t("care.due.link")}</TextLink>{" "}
        </span>
      ))}
    </Note>
  );
}
