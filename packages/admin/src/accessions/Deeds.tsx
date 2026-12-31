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
import { BackLink, Button, Note, TextLink } from "../components/ui";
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
import { deedHistoryKey, readDeedHistory, useAccession, useWaitingDeeds } from "./queries";
import { t } from "../i18n";
import { AreaWizards } from "../wizard/AreaWizards";

export function Deeds() {
  const { pages, rows, failed, more } = useAccessionRows();
  // Asked for by themselves (S-1795): the newest accessions alone would leave out an old deed
  // still waiting. Until they are read, or if they can't be, those among the rows loaded.
  const asked = useWaitingDeeds();
  const waiting = (asked.data?.pages.flatMap((p) => p.accessions) ?? rows).filter((r) =>
    deedHolds(r.accession.deedStatus),
  );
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
          <h1 className={frame.pageTitle}>{t("admin.accessions.deeds.deeds_of_gift")}</h1>
          <p className={frame.lead}>{t("admin.accessions.deeds.the_legal_record_that_a")}</p>
        </div>
      </div>
      {pages.data === undefined ? null : (
        <AreaWizards home="deeds" main={{ key: "deed-of-gift" }} />
      )}
      {held === undefined ? null : (
        <HeldBack key={held.key} recordIds={held.ids} links={held.links} />
      )}
      {pages.data === undefined ? (
        (failed ?? <p role="status">{t("admin.accessions.deeds.loading")}</p>)
      ) : (
        <>
          {waiting.length === 0 ? null : (
            <Note tone="amber">
              {t("admin.accessions.deeds.n_accessions_are_missing_a_signed", {
                count: waiting.length,
              })}
            </Note>
          )}
          {sorted.length === 0 ? (
            <p className={styles.empty}>{t("admin.accessions.deeds.no_accessions_yet")}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={`${styles.table} ${styles.cardTable}`}>
                <caption>{t("admin.accessions.deeds.deeds_those_still_waiting_first")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("admin.accessions.deeds.accession")}</th>
                    <th scope="col">{t("admin.accessions.deeds.donor")}</th>
                    <th scope="col">{t("admin.accessions.deeds.deed_status")}</th>
                    <th scope="col">{t("admin.accessions.deeds.signed_on")}</th>
                    <th scope="col">{t("admin.accessions.deeds.mark")}</th>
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
      {asked.hasNextPage ? (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            isDisabled={asked.isFetchingNextPage}
            onPress={() => void asked.fetchNextPage()}
          >
            {t("admin.accessions.accession_list.show_more_accessions")}
          </Button>
        </div>
      ) : (
        more
      )}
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
        <BackLink href="/deeds">
          {t("common.back_to", { place: t("admin.accessions.deeds.deeds_of_gift") })}
        </BackLink>
        <h1 className={frame.pageTitle}>
          {missing
            ? t("admin.accessions.deeds.no_such_accession")
            : t("admin.accessions.deeds.deed_of_gift")}
        </h1>
        <Note tone="amber">
          {missing
            ? t("admin.accessions.deeds.there_is_no_such_accession")
            : refused
              ? DONOR_ONLY()
              : problemText(reply.error)}
        </Note>
      </>
    );
  }
  if (reply.data === undefined) return <p role="status">{t("admin.accessions.deeds.loading")}</p>;
  const { accession } = reply.data;

  const events = history.data?.events ?? [];
  return (
    <>
      <BackLink href="/deeds">
        {t("common.back_to", { place: t("admin.accessions.deeds.deeds_of_gift") })}
      </BackLink>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>
            {t("admin.accessions.deeds.deed_of_gift_for_number", {
              number: accession.number.value,
            })}
          </h1>
          <p className={styles.meta}>
            {accession.sourceAgent.label} · <DeedPill status={accession.deedStatus} />
            {accession.deedSignedOn === undefined
              ? ""
              : ` · ${t("admin.accessions.deeds.signed_on_deed_signed_on", { deedSignedOn: dayText(accession.deedSignedOn) })}`}
          </p>
        </div>
        <TextLink href={`/accessions/${accession.id}`}>
          {t("admin.accessions.deeds.change_the_deed_status")}
        </TextLink>
      </div>
      {deedHolds(accession.deedStatus) ? (
        <Note tone="amber">{t("admin.accessions.deeds.until_the_deed_is_signed")}</Note>
      ) : null}

      {/* Start the deed and mark it (T-073c3b): only while it is still waiting. */}
      {deedHolds(accession.deedStatus) ? <GenerateDeed view={reply.data} /> : null}
      <MarkThisDeed key={accession.id} view={reply.data} />

      {/* The scans (T-066a's routes; T-066b's panel): add, download, view, remove. */}
      <AccessionScans key={accession.id} accessionId={accession.id} />

      <section className={styles.panel} aria-labelledby="deed-history-title">
        <h2 id="deed-history-title" className={styles.sectionTitle}>
          {t("admin.accessions.deeds.history_of_the_deed")}
        </h2>
        {history.isPending ? (
          <p role="status">{t("admin.accessions.deeds.loading_the_history")}</p>
        ) : history.isError ? (
          <Note tone="amber">
            {t("admin.accessions.deeds.the_history_couldn_t_be_loaded", {
              problem: problemText(history.error),
            })}
          </Note>
        ) : events.length === 0 ? (
          <>
            <EmptyPicture icons={["deed-of-gift", "ledger", "fountain-pen"]} />
            <p className={styles.empty}>{t("admin.accessions.deeds.no_changes_recorded")}</p>
          </>
        ) : (
          <ol>
            {events.map((e) => (
              <li key={e.accessionVersion}>
                {t("admin.accessions.deeds.what_what2_by_recorded_by_name", {
                  what:
                    e.fromStatus === null
                      ? t("admin.accessions.deeds.logged_as_to_status", {
                          toStatus: DEED_LABELS[e.toStatus] ?? e.toStatus,
                        })
                      : `${DEED_LABELS[e.fromStatus] ?? e.fromStatus} → ${DEED_LABELS[e.toStatus] ?? e.toStatus}`,
                  what2:
                    e.signedOn === null
                      ? ""
                      : ` ${t("admin.accessions.deeds.signed_on_signed_on", { signedOn: dayText(e.signedOn) })}`,
                  recordedByName: e.recordedByName,
                  recordedAt: whenText(e.recordedAt),
                })}
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
