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
import { CARE_KEY, carePath, type CareList } from "./care-words";

/** The most tasks named before "and more". */
const SHOWN = 5;

export default function CareDue(props: { readonly siteId?: string }) {
  const query = { siteId: props.siteId, due: true };
  const list = useQuery({
    queryKey: [...CARE_KEY, query],
    queryFn: () => api<CareList>(carePath(query)),
    retry: false,
  });
  const tasks = list.data?.tasks ?? [];
  if (tasks.length === 0) return null;
  const sites = [...new Set(tasks.map((task) => task.siteId))];
  const overdue = tasks.filter((task) => task.state === "overdue").length;
  return (
    <Note tone={overdue > 0 ? "amber" : "blue"}>
      <strong>{t("care.due.title", { count: tasks.length, overdue })}</strong>
      <ul>
        {tasks.slice(0, SHOWN).map((task) => (
          <li key={task.id}>
            {t("care.due.line", {
              what: task.what,
              target: task.targetLabel,
              when: task.nextDue,
            })}
          </li>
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
