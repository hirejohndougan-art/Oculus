/**
 * Intakes and exits due back (S-631, D-712): on their own lists with a
 * reminder to the staff who may change them, and as a short note on a site's
 * first page (`siteId`). Left out when nothing is due.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Remind } from "../care/Remind";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import { RETURNS_KEY, type ReturnDue } from "./signing";

export default function ReturnsDue(props: {
  readonly kind?: "intake" | "exit";
  readonly siteId?: string;
}) {
  const list = useQuery({
    queryKey: RETURNS_KEY,
    queryFn: async () => (await api<{ due: ReturnDue[] }>("/api/returns-due")).due,
    retry: false,
  });
  const due = (list.data ?? []).filter(
    (d) =>
      (props.kind === undefined || d.kind === props.kind) &&
      (props.siteId === undefined || d.siteId === props.siteId),
  );
  if (due.length === 0) return null;
  if (props.siteId !== undefined) {
    const kinds = (["intake", "exit"] as const).filter((k) => due.some((d) => d.kind === k));
    return (
      <Note tone={due.some((d) => d.state === "overdue") ? "amber" : "blue"}>
        {t("returns.count", { count: due.length })}{" "}
        {kinds.map((k) => (
          <span key={k}>
            <TextLink href={`/${k}s`}>{t(`returns.open.${k}`)}</TextLink>{" "}
          </span>
        ))}
      </Note>
    );
  }
  const remind = due.filter((d) => d.mayEdit).map((d) => ({ id: d.id, remindedAt: d.remindedAt }));
  return (
    <section className={styles.panel} aria-labelledby="returns-due">
      <h2 id="returns-due" className={styles.sectionTitle}>
        {t("returns.title")}
      </h2>
      <ul className={styles.parts} aria-label={t("returns.title")}>
        {due.map((d) => (
          <li key={d.id}>
            <TextLink href={`/${d.kind}s/${d.id}`}>{d.number}</TextLink>
            {` · ${d.things}`}
            {d.party === "" ? "" : ` · ${d.party}`}
            <br />
            <span className={styles.meta}>
              {t(`returns.state.${d.state}`, { when: d.returnBy })}
              {d.remindedAt === null
                ? ""
                : ` · ${t("care.reminded", { when: localDayOf(d.remindedAt) })}`}
            </span>
          </li>
        ))}
      </ul>
      {remind.length === 0 ? null : (
        <Remind
          items={remind}
          path="/api/return-reminders"
          lead={t("returns.remind.lead")}
          sent={(counts) => t("returns.remind.sent", counts)}
          queryKey={RETURNS_KEY}
        />
      )}
    </section>
  );
}
