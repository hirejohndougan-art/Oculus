/**
 * The damage and loss incidents naming a record, on its own page (S-628):
 * left out when there are none, or the server doesn't give them.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { INCIDENTS_KEY, type IncidentSummary } from "./incident-words";

export default function RecordIncidents(props: { readonly recordId: string }) {
  const list = useQuery({
    queryKey: [...INCIDENTS_KEY, "record", props.recordId],
    queryFn: async () =>
      (
        await api<{ incidents: IncidentSummary[] }>(
          `/api/incidents?recordId=${encodeURIComponent(props.recordId)}`,
        )
      ).incidents,
    retry: false,
  });
  const incidents = list.data ?? [];
  if (incidents.length === 0) return null;
  return (
    <Note tone={incidents.some((i) => i.status === "open") ? "amber" : "blue"}>
      <strong>{t("incidents.on_record")}</strong>
      <ul>
        {incidents.map((i) => (
          <li key={i.id}>
            <TextLink href={`/sites/${i.siteId}/incidents/${i.id}`}>{i.summary}</TextLink>
            {` (${t(`incidents.kind.${i.kind}`)}, ${i.happenedOn}, ${t(`incidents.status.${i.status}`)})`}
          </li>
        ))}
      </ul>
    </Note>
  );
}
