/**
 * The requests for copies naming a record, on its own page (S-630): left out
 * when there are none, or the server doesn't give them.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { RequestLines } from "./RequestLines";
import { REQUESTS_KEY, type RequestSummary } from "./reproduction-words";

export default function RecordRequests(props: { readonly recordId: string }) {
  const list = useQuery({
    queryKey: [...REQUESTS_KEY, "record", props.recordId],
    queryFn: async () =>
      (
        await api<{ requests: RequestSummary[] }>(
          `/api/reproduction-requests?recordId=${encodeURIComponent(props.recordId)}`,
        )
      ).requests,
    retry: false,
  });
  const requests = list.data ?? [];
  if (requests.length === 0) return null;
  const id = `copies-${props.recordId}`;
  return (
    <section className={styles.panel} aria-labelledby={id}>
      <h2 id={id} className={styles.sectionTitle}>
        {t("copies.title")}
      </h2>
      <RequestLines label={t("copies.title")} requests={requests} />
    </section>
  );
}
