/**
 * Community records waiting for review (T-174, D-661), below the review
 * queue's own lists: other people's descriptions of the site's records,
 * each linked to its record, where it is read, published or sent back. Left
 * out when none waits, or for someone the server doesn't give the list to.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { TextLink } from "../components/ui";
import { t } from "../i18n";
import { recordPath, whenText } from "./model";
import styles from "./Records.module.css";

interface Waiting {
  readonly id: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly credit: string;
  readonly title: string;
  readonly invited: boolean;
  readonly changedAt: string;
}

export function CommunityWaiting(props: { readonly siteId: string }) {
  const read = useQuery({
    queryKey: ["site", props.siteId, "community-waiting"] as const,
    queryFn: () =>
      api<{ waiting: Waiting[] }>(
        `/api/sites/${encodeURIComponent(props.siteId)}/community-records/waiting`,
        { site: props.siteId },
      ),
    retry: false,
  });
  const waiting = read.data?.waiting ?? [];
  if (waiting.length === 0) return null;
  return (
    <section className={styles.panel} aria-labelledby="community-waiting-title">
      <h2 id="community-waiting-title" className={styles.sectionTitle}>
        {t("voices.waiting.title")}
      </h2>
      <p className={styles.meta}>{t("voices.waiting.help")}</p>
      <ul>
        {waiting.map((w) => {
          const href = recordPath(props.siteId, w.recordId);
          return (
            <li key={w.id}>
              {href === undefined ? (
                w.recordTitle
              ) : (
                <TextLink href={href}>{w.recordTitle}</TextLink>
              )}
              {": "}
              {t(w.invited ? "voices.waiting.sent" : "voices.waiting.written", {
                title: w.title,
                who: w.credit,
                when: whenText(w.changedAt),
              })}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
