/** Requests for copies as a list of links (S-630): on the site's screen and a record's page. */
import { TextLink } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import type { RequestSummary } from "./reproduction-words";

export function RequestLines(props: {
  readonly label: string;
  readonly requests: readonly RequestSummary[];
}) {
  return (
    <ul className={styles.parts} aria-label={props.label}>
      {props.requests.map((r) => (
        <li key={r.id}>
          <TextLink href={`/sites/${r.siteId}/copy-requests/${r.id}`}>{r.requester}</TextLink>
          <br />
          <span className={styles.meta}>
            {[
              t(`copies.purpose.${r.purpose}`),
              t(`copies.status.${r.status}`),
              t("copies.asked", { when: r.askedOn }),
              t("copies.count", { count: r.items }),
              ...(r.late
                ? [t("copies.late", { when: r.neededBy ?? "" })]
                : r.open && r.neededBy !== null
                  ? [t("copies.by", { when: r.neededBy })]
                  : []),
              ...(r.unpaid ? [t("copies.unpaid")] : []),
            ].join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}
