/**
 * Deeds of gift (mockup Deeds, T-073b): every accession loaded with its
 * deed's status, those still waiting first; and one accession's deed
 * (`/accessions/:id/deed`): its status; while it is still waiting, Generate
 * a deed (an approved template as a donor link or a paper form) and Mark
 * the deed sent or signed (T-073c3b, GenerateDeed.tsx); the scanned deed
 * and other files (T-066a's routes, T-066b's panel in DeedScans.tsx: add,
 * download, view, remove) and the history of its status (T-066c).
 * Any other status change is made on the accession's form.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { whenText } from "../records/model";
import styles from "../records/Records.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import { DONOR_ONLY, DeedPill, useAccessionRows } from "./AccessionList";
import { AccessionScans } from "./DeedScans";
import { GenerateDeed, MarkThisDeed } from "./GenerateDeed";
import { HeldBack } from "./HeldBack";
import { MarkDeed } from "./MarkDeed";
import { DEED_LABELS, dayText, deedHolds, type AccessionLink } from "./model";
import { deedHistoryKey, readDeedHistory, useAccession } from "./queries";

export function Deeds() {
  const { pages, rows, failed, more } = useAccessionRows();
  const waiting = rows.filter((r) => deedHolds(r.accession.deedStatus));
  const sorted = [...waiting, ...rows.filter((r) => !deedHolds(r.accession.deedStatus))];
  // After a mark that holds published records back (S-076): the offer to withdraw them.
  const [held, setHeld] = useState<{
    key: number;
    ids: readonly string[];
    links: readonly AccessionLink[];
  }>();
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>Deeds of gift</h1>
          <p className={frame.lead}>
            The legal record that a donor gave the materials. Attach the signed copy to the
            accession when it comes back.
          </p>
        </div>
        <TextLink href="/accessions/new">Log an accession</TextLink>
      </div>
      {held === undefined ? null : (
        <HeldBack key={held.key} recordIds={held.ids} links={held.links} />
      )}
      {pages.data === undefined ? (
        (failed ?? <p role="status">Loading…</p>)
      ) : (
        <>
          {waiting.length === 0 ? null : (
            <Note tone="amber">
              {waiting.length === 1
                ? "1 accession is missing a signed deed."
                : `${String(waiting.length)} accessions are missing a signed deed.`}{" "}
              Until one is on file, their items can be cataloged but are held back from the public
              site.
            </Note>
          )}
          {sorted.length === 0 ? (
            <p className={styles.empty}>No accessions yet.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <caption>Deeds, those still waiting first</caption>
                <thead>
                  <tr>
                    <th scope="col">Accession</th>
                    <th scope="col">Donor</th>
                    <th scope="col">Deed status</th>
                    <th scope="col">Signed on</th>
                    <th scope="col">Mark</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((view) => {
                    const { accession } = view;
                    return (
                      <tr key={`${accession.id}:${String(view.version)}`}>
                        <td>
                          <TextLink href={`/accessions/${accession.id}/deed`}>
                            {accession.number.value}
                          </TextLink>
                        </td>
                        <td>{accession.sourceAgent.label}</td>
                        <td>
                          <DeedPill status={accession.deedStatus} />
                        </td>
                        <td>{dayText(accession.deedSignedOn)}</td>
                        <td>
                          <MarkDeed
                            view={view}
                            onSaved={(saved) => {
                              setHeld((now) =>
                                saved.nowHeld.length > 0
                                  ? {
                                      key: (now?.key ?? 0) + 1,
                                      ids: saved.nowHeld,
                                      links: saved.accession.records,
                                    }
                                  : undefined,
                              );
                            }}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {failed}
        </>
      )}
      {more}
    </>
  );
}

/** `/accessions/:accessionId/deed`. */
export function DeedScreen() {
  const { accessionId = "" } = useParams();
  const reply = useAccession(accessionId);
  const history = useQuery({
    queryKey: deedHistoryKey(accessionId),
    queryFn: () => readDeedHistory(accessionId),
    enabled: reply.data !== undefined,
  });

  if (reply.error !== null) {
    const missing = reply.error instanceof ApiError && reply.error.status === 404;
    const refused = reply.error instanceof ApiError && reply.error.status === 403;
    return (
      <>
        <TextLink href="/deeds">← Deeds of gift</TextLink>
        <h1 className={frame.pageTitle}>{missing ? "No such accession" : "Deed of gift"}</h1>
        <Note tone="amber">
          {missing
            ? "There is no such accession you can see here."
            : refused
              ? DONOR_ONLY
              : problemText(reply.error)}
        </Note>
      </>
    );
  }
  if (reply.data === undefined) return <p role="status">Loading…</p>;
  const { accession } = reply.data;

  const events = history.data?.events ?? [];
  return (
    <>
      <div className={styles.header}>
        <div>
          <TextLink href="/deeds">← Deeds of gift</TextLink>
          <h1 className={frame.pageTitle}>Deed of gift for {accession.number.value}</h1>
          <p className={styles.meta}>
            {accession.sourceAgent.label} · <DeedPill status={accession.deedStatus} />
            {accession.deedSignedOn === undefined
              ? ""
              : ` · Signed on ${dayText(accession.deedSignedOn)}`}
          </p>
        </div>
        <TextLink href={`/accessions/${accession.id}`}>Change the deed status</TextLink>
      </div>
      {deedHolds(accession.deedStatus) ? (
        <Note tone="amber">
          Until the deed is signed, the records cataloged from this accession are held back from the
          public site.
        </Note>
      ) : null}

      {/* Start the deed and mark it (T-073c3b): only while it is still waiting. */}
      {deedHolds(accession.deedStatus) ? <GenerateDeed view={reply.data} /> : null}
      <MarkThisDeed key={accession.id} view={reply.data} />

      {/* The scans (T-066a's routes; T-066b's panel): add, download, view, remove. */}
      <AccessionScans key={accession.id} accessionId={accession.id} />

      <section className={styles.panel} aria-labelledby="deed-history-title">
        <h2 id="deed-history-title" className={styles.sectionTitle}>
          History of the deed
        </h2>
        {history.isPending ? (
          <p role="status">Loading the history…</p>
        ) : history.isError ? (
          <Note tone="amber">
            The history couldn&apos;t be loaded. {problemText(history.error)}
          </Note>
        ) : events.length === 0 ? (
          <>
            <EmptyPicture icons={["deed-of-gift", "ledger", "fountain-pen"]} />
            <p className={styles.empty}>No changes recorded.</p>
          </>
        ) : (
          <ol>
            {events.map((e) => (
              <li key={e.accessionVersion}>
                {e.fromStatus === null
                  ? `Logged as ${DEED_LABELS[e.toStatus] ?? e.toStatus}`
                  : `${DEED_LABELS[e.fromStatus] ?? e.fromStatus} → ${DEED_LABELS[e.toStatus] ?? e.toStatus}`}
                {e.signedOn === null ? "" : ` (signed on ${dayText(e.signedOn)})`}, by{" "}
                {e.recordedByName}, {whenText(e.recordedAt)}
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
