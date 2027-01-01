/**
 * One authority's page (T-138a, D-293): its card (AuthorityCard.tsx, S-2870).
 * On tabs of its own record (T-204i), one part of it: its related people, or
 * what needs attention and the records that use it.
 *
 * STAFF ONLY: link labels are the linking records' own text.
 */
import { useRelationshipTypes } from "../settings/RelationshipTypes";
import { useState } from "react";
import { ApiError, problemText } from "../api";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { StatePill } from "../records/controls";
import { KIND_LABELS, recordPath } from "../records/model";
import styles from "../records/Records.module.css";
import { AttentionMarks } from "./Authorities";
import { AuthorityCard } from "./AuthorityCard";
import { MergePanel } from "./MergePanel";
import { ATTENTION_HELP, ATTENTION_LABELS, useAuthorityUses } from "./queries";
import { t } from "../i18n";

export function AuthorityScreen(props: {
  readonly siteId: string;
  readonly recordId: string;
  /** Only this part of it, on a tab of its own record; else the whole page. */
  readonly part?: "related" | "used";
}) {
  const { siteId, recordId, part } = props;
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const uses = useAuthorityUses(siteId, recordId, pages.at(-1));
  // Each relationship read from this side ("photographed by"), T-155b3a.
  const types = useRelationshipTypes();
  const inverse = new Map((types.data ?? []).map((t) => [t.type.key, t.type.inverseLabel]));
  const back = (
    <BackLink href={`/sites/${siteId}/authorities`}>
      {t("admin.authorities.authority_screen.back_to_authorities")}
    </BackLink>
  );

  if (uses.isPending) return <p role="status">{t("admin.authorities.authority_screen.loading")}</p>;
  if (uses.data === undefined) {
    if (part !== undefined) return <Note tone="amber">{problemText(uses.error)}</Note>;
    // Only the server's own "no such" says so: a lost connection doesn't mean
    // the record is gone (S-1968).
    const missing = uses.error instanceof ApiError && uses.error.status === 404;
    return (
      <>
        {back}
        <h1 className={styles.pageTitle}>
          {missing
            ? t("admin.authorities.authority_screen.authority_not_found")
            : t("admin.authorities.authority_screen.authority_not_loaded")}
        </h1>
        <Note tone="amber" alert>
          {missing
            ? t("admin.authorities.authority_screen.there_is_no_such_authority")
            : problemText(uses.error)}
        </Note>
      </>
    );
  }
  const { authority, records, next, relations } = uses.data;

  const pager =
    pages.length > 1 || next !== null ? (
      <nav className={styles.pager} aria-label={t("admin.authorities.authority_screen.pages")}>
        <Button
          variant="secondary"
          isDisabled={pages.length <= 1}
          onPress={() => {
            setPages(pages.slice(0, -1));
          }}
        >
          {t("admin.authorities.authority_screen.previous_page")}
        </Button>
        <Button
          variant="secondary"
          isDisabled={next === null}
          onPress={() => {
            if (next !== null) setPages([...pages, next]);
          }}
        >
          {t("admin.authorities.authority_screen.next_page")}
        </Button>
      </nav>
    ) : null;
  if (part === undefined) {
    return (
      <AuthorityCard
        // Another one's card starts afresh (S-2044).
        key={authority.recordId}
        siteId={siteId}
        uses={uses.data}
        page={pages.length}
        pager={pager}
      />
    );
  }

  return (
    <>
      {part === "related" || authority.attention.length === 0 ? null : (
        <section aria-labelledby="attention-heading">
          <h2 id="attention-heading">{t("admin.authorities.authority_screen.needs_attention")}</h2>
          <p>
            <AttentionMarks attention={authority.attention} />
          </p>
          <ul>
            {authority.attention.map((a) => (
              <li key={a}>
                <strong>{ATTENTION_LABELS[a]}:</strong> {ATTENTION_HELP[a]}
                {a === "stale_label"
                  ? ` ${t("admin.authorities.authority_screen.n_links", { staleLabels: authority.staleLabels })}`
                  : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {part === "used" || relations === undefined ? null : (
        <section aria-labelledby="relations-heading">
          <h2 id="relations-heading">
            {t("admin.authorities.authority_screen.related_people_families_and_organizations")}
          </h2>
          {relations.list.length === 0 ? (
            <p>{t("admin.authorities.authority_screen.none_recorded_add_them_in")}</p>
          ) : (
            <ul>
              {relations.list.map((r) => {
                const href = recordPath(siteId, r.otherId);
                return (
                  <li key={`${r.field}-${r.otherId}`}>
                    <strong>{r.label}:</strong>{" "}
                    {href === undefined ? (
                      r.otherTitle
                    ) : (
                      <TextLink href={href}>{r.otherTitle}</TextLink>
                    )}
                    {r.recordedOn === "other" ? (
                      <span className={styles.meta}>
                        {" "}
                        {t("admin.authorities.authority_screen.recorded_on_their_record")}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {relations.truncated ? (
            <Note tone="amber">
              {t("admin.authorities.authority_screen.not_every_relationship_could_be")}
            </Note>
          ) : null}
        </section>
      )}

      {part === "related" ? null : (
        <>
          <MergePanel key={authority.recordId} siteId={siteId} authority={authority} />

          <section aria-labelledby="uses-heading">
            <h2 id="uses-heading">{t("admin.authorities.authority_screen.records_that_use_it")}</h2>
            {records.length === 0 ? (
              <p>{t("admin.authorities.authority_screen.no_record_on_this_site")}</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={`${styles.table} ${styles.cardTable}`}>
                  <caption>
                    {t("admin.authorities.authority_screen.records_linking_to_title_page_pages", {
                      title: authority.title,
                      pages: pages.length,
                    })}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("admin.authorities.authority_screen.record")}</th>
                      <th scope="col">{t("admin.authorities.authority_screen.field")}</th>
                      <th scope="col">
                        {t("admin.authorities.authority_screen.shown_on_the_link_as")}
                      </th>
                      <th scope="col">
                        {t("admin.authorities.authority_screen.relationship_from_this_side")}
                      </th>
                      <th scope="col">{t("admin.authorities.authority_screen.status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r) => {
                      const href = recordPath(siteId, r.recordId);
                      return (
                        <tr key={r.recordId}>
                          <td>
                            {href === undefined ? (
                              r.title
                            ) : (
                              <TextLink href={href}>{r.title}</TextLink>
                            )}
                            <span className={styles.meta}> · {KIND_LABELS[r.kind] ?? r.kind}</span>
                          </td>
                          <td>{r.fields.join(", ")}</td>
                          <td>{r.labels.length === 0 ? "—" : r.labels.join("; ")}</td>
                          <td>
                            {(r.relations ?? []).length === 0
                              ? "—"
                              : (r.relations ?? [])
                                  .map((key) => inverse.get(key) ?? key)
                                  .join("; ")}
                          </td>
                          <td>
                            <StatePill state={r.state} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {pager}
        </>
      )}
    </>
  );
}
