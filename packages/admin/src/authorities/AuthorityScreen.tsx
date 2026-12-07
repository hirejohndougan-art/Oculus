/**
 * One authority's page (T-138a, D-293): its name, kind and status, what
 * needs attention, and every record on this site that links to it, with
 * the field holding the link and the label that record gives it. "Open the
 * record" edits the authority itself in the record editor.
 *
 * STAFF ONLY: link labels are the linking records' own text.
 */
import { useRelationshipTypes } from "../settings/RelationshipTypes";
import { useState } from "react";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { StatePill } from "../records/controls";
import { KIND_LABELS, recordPath } from "../records/model";
import styles from "../records/Records.module.css";
import { AttentionMarks, authorityPath } from "./Authorities";
import { MergePanel } from "./MergePanel";
import { ATTENTION_HELP, ATTENTION_LABELS, useAuthorityUses } from "./queries";

export function AuthorityScreen(props: { readonly siteId: string; readonly recordId: string }) {
  const { siteId, recordId } = props;
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const uses = useAuthorityUses(siteId, recordId, pages.at(-1));
  // Each relationship read from this side ("photographed by"), T-155b3a.
  const types = useRelationshipTypes();
  const inverse = new Map((types.data ?? []).map((t) => [t.type.key, t.type.inverseLabel]));
  const back = <TextLink href={`/sites/${siteId}/authorities`}>Back to authorities</TextLink>;

  if (uses.isPending) return <p role="status">Loading…</p>;
  if (uses.isError) {
    return (
      <>
        <h1 className={styles.pageTitle}>Authority not found</h1>
        <Note tone="amber" alert>
          There is no such authority on this site, or it couldn't be loaded.{" "}
          {problemText(uses.error)}
        </Note>
        {back}
      </>
    );
  }
  const { authority, records, next, relations } = uses.data;
  const own = recordPath(siteId, authority.recordId);
  const linked = authority.linkedRecords;

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{authority.title}</h1>
          <p className={styles.lead}>
            {KIND_LABELS[authority.kind] ?? authority.kind}
            {authority.agentType === null ? null : ` · ${authority.agentType}`} ·{" "}
            <StatePill state={authority.state} /> · Used by{" "}
            {linked === 1 ? "1 record" : `${String(linked)} records`} on this site
          </p>
        </div>
        <div className={styles.actions}>
          {own === undefined ? null : <TextLink href={own}>Open the record</TextLink>}
        </div>
      </div>

      {authority.attention.length === 0 ? null : (
        <section aria-labelledby="attention-heading">
          <h2 id="attention-heading">Needs attention</h2>
          <p>
            <AttentionMarks attention={authority.attention} />
          </p>
          <ul>
            {authority.attention.map((a) => (
              <li key={a}>
                <strong>{ATTENTION_LABELS[a]}:</strong> {ATTENTION_HELP[a]}
                {a === "stale_label"
                  ? ` (${String(authority.staleLabels)} ${authority.staleLabels === 1 ? "link" : "links"})`
                  : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {relations === undefined ? null : (
        <section aria-labelledby="relations-heading">
          <h2 id="relations-heading">Related people, families and organizations</h2>
          {relations.list.length === 0 ? (
            <p>
              None recorded. Add them in the record's relationship fields, on either record: each
              shows on both.
            </p>
          ) : (
            <ul>
              {relations.list.map((r) => {
                const href = authorityPath(siteId, r.otherId);
                return (
                  <li key={`${r.field}-${r.otherId}`}>
                    <strong>{r.label}:</strong>{" "}
                    {href === undefined ? (
                      r.otherTitle
                    ) : (
                      <TextLink href={href}>{r.otherTitle}</TextLink>
                    )}
                    {r.recordedOn === "other" ? (
                      <span className={styles.meta}> (recorded on their record)</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {relations.truncated ? (
            <Note tone="amber">
              Not every relationship could be listed here: there are too many, or reading them took
              too long.
            </Note>
          ) : null}
        </section>
      )}

      <MergePanel key={authority.recordId} siteId={siteId} authority={authority} />

      <section aria-labelledby="uses-heading">
        <h2 id="uses-heading">Records that use it</h2>
        {records.length === 0 ? (
          <p>No record on this site links to it.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>
                Records linking to {authority.title}, page {String(pages.length)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Record</th>
                  <th scope="col">Field</th>
                  <th scope="col">Shown on the link as</th>
                  <th scope="col">Relationship, from this side</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const href = recordPath(siteId, r.recordId);
                  return (
                    <tr key={r.recordId}>
                      <td>
                        {href === undefined ? r.title : <TextLink href={href}>{r.title}</TextLink>}
                        <span className={styles.meta}> · {KIND_LABELS[r.kind] ?? r.kind}</span>
                      </td>
                      <td>{r.fields.join(", ")}</td>
                      <td>{r.labels.length === 0 ? "—" : r.labels.join("; ")}</td>
                      <td>
                        {(r.relations ?? []).length === 0
                          ? "—"
                          : (r.relations ?? []).map((key) => inverse.get(key) ?? key).join("; ")}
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

      {pages.length > 1 || next !== null ? (
        <nav className={styles.pager} aria-label="Pages">
          <Button
            variant="secondary"
            isDisabled={pages.length <= 1}
            onPress={() => {
              setPages(pages.slice(0, -1));
            }}
          >
            Previous page
          </Button>
          <Button
            variant="secondary"
            isDisabled={next === null}
            onPress={() => {
              if (next !== null) setPages([...pages, next]);
            }}
          >
            Next page
          </Button>
        </nav>
      ) : null}

      <p>{back}</p>
    </>
  );
}
