/** Rights records as a list of links (S-629): on the site's screen and a record's page. */
import { TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import type { RightsSummary } from "./rights-words";

/** Whose it is, or that nobody knows. */
export function partyOf(r: { readonly party: string; readonly holder: string }): string {
  return r.party === "" ? t(`rights.holder.${r.holder}`) : r.party;
}

export function RightsLines(props: {
  readonly label: string;
  readonly rights: readonly RightsSummary[];
}) {
  return (
    <ul className={styles.parts} aria-label={props.label}>
      {props.rights.map((r) => (
        <li key={r.id}>
          <TextLink href={`/sites/${r.siteId}/rights/${r.id}`}>
            {t("rights.name", { kind: t(`rights.kind.${r.kind}`), party: partyOf(r) })}
          </TextLink>
          <br />
          <span className={styles.meta}>
            {[
              t(`rights.type.${r.type}`),
              r.status === "active"
                ? t(`rights.state.${r.state}`, { when: r.endsOn ?? "" })
                : t(`rights.status.${r.status}`),
              ...(r.endsOn !== null && r.state === "in_force"
                ? [t("rights.until", { when: r.endsOn })]
                : []),
              t("rights.count", { count: r.objects }),
              ...(r.reference === "" ? [] : [r.reference]),
              ...(r.remindedAt === null
                ? []
                : [t("care.reminded", { when: localDayOf(r.remindedAt) })]),
            ].join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}
