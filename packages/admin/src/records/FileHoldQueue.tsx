/**
 * Files waiting for approval (S-082, D-181), below the changes waiting for
 * approval on the review queue (T-049): while the organization's approval
 * step is on, a file added to a published record, or the removal of one, is
 * held. This lists the ones of this site's records the person may edit or
 * publish; each links to its record, where the file itself can be looked
 * at. Someone who may publish the record gets Approve and Reject; anyone
 * else sees what is waiting. The server decides either way. Rejecting a
 * waiting upload removes it, so that is asked first.
 *
 * The section is left out when nothing waits and nothing was just decided:
 * most organizations never turn the step on. A decided file leaves the
 * list, so what happened is said at the top of the section (a status
 * message) and focus goes to its heading, as the proposals' section does.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { ConfirmPanel } from "./controls";
import { sizeText } from "./FilesPanel";
import { recordPath, whenText } from "./model";
import { decideWaitingFile, useWaitingFiles, waitingFilesKey, type WaitingFile } from "./queries";
import styles from "./Records.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import { t } from "../i18n";

/** Why a decision was refused, in words. */
function decisionProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "not_permitted") {
      return t("admin.records.file_hold_queue.you_don_t_have_permission_to");
    }
    if (error.code === "not_pending")
      return t("admin.records.file_hold_queue.someone_has_already_decided_this");
    if (error.code === "not_found") {
      return t("admin.records.file_hold_queue.this_is_no_longer_waiting_it");
    }
  }
  return problemText(error);
}

/** What the row says is waiting, and what is said once it is decided. */
function words(hold: WaitingFile): {
  readonly what: string;
  readonly approved: string;
  readonly rejected: string;
} {
  const name = hold.file.name;
  return hold.change === "attach"
    ? {
        what: t("admin.records.file_hold_queue.add_name_file_media_type", {
          name,
          file: sizeText(hold.file.size),
          mediaType: hold.file.mediaType,
        }),
        approved: t("admin.records.file_hold_queue.approved_name_on_record_title_the", {
          name,
          recordTitle: hold.recordTitle,
        }),
        rejected: t("admin.records.file_hold_queue.rejected_name_was_taken_off_record", {
          name,
          recordTitle: hold.recordTitle,
        }),
      }
    : {
        what: t("admin.records.file_hold_queue.remove_name_file_media_type", {
          name,
          file: sizeText(hold.file.size),
          mediaType: hold.file.mediaType,
        }),
        approved: t("admin.records.file_hold_queue.approved_name_was_removed_from_record", {
          name,
          recordTitle: hold.recordTitle,
        }),
        rejected: t("admin.records.file_hold_queue.rejected_name_stays_on_record_title", {
          name,
          recordTitle: hold.recordTitle,
        }),
      };
}

function HoldRow(props: {
  readonly siteId: string;
  readonly hold: WaitingFile;
  readonly onDeciding: () => void;
  readonly onDecided: (message: string) => void;
}) {
  const { hold } = props;
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  /** Rejecting a waiting upload removes it: asked first, in the row. */
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const href = recordPath(props.siteId, hold.recordId);
  const said = words(hold);

  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    setProblem(undefined);
    props.onDeciding();
    try {
      await decideWaitingFile(props.siteId, hold.id, decision);
      props.onDecided(decision === "approve" ? said.approved : said.rejected);
      await queries.invalidateQueries({ queryKey: waitingFilesKey });
      await queries.invalidateQueries({ queryKey: ["record", hold.recordId] });
    } catch (error) {
      setProblem(decisionProblem(error));
      // It may have been decided meanwhile: read the list again.
      void queries.invalidateQueries({ queryKey: waitingFilesKey });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <li className={styles.proposal}>
      <h3 className={styles.proposalTitle}>
        {href === undefined ? (
          hold.recordTitle
        ) : (
          <TextLink href={href}>{hold.recordTitle}</TextLink>
        )}
      </h3>
      <p className={styles.lead}>
        {t("admin.records.file_hold_queue.what_asked_proposed_at_open_the", {
          what: said.what,
          proposedAt: whenText(hold.proposedAt),
        })}
      </p>
      {hold.mayDecide ? (
        <div className={styles.actions}>
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={() => {
              void decide("approve");
            }}
          >
            {hold.change === "attach"
              ? t("admin.records.file_hold_queue.approve_file", { file: hold.file.name })
              : t("admin.records.file_hold_queue.approve_removing_file", { file: hold.file.name })}
          </Button>
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              if (hold.change === "attach") setConfirming(true);
              else void decide("reject");
            }}
          >
            {hold.change === "attach"
              ? t("admin.records.file_hold_queue.reject_file", { file: hold.file.name })
              : t("admin.records.file_hold_queue.keep_file", { file: hold.file.name })}
          </Button>
        </div>
      ) : (
        <p className={styles.lead}>
          {t("admin.records.file_hold_queue.someone_who_may_publish_this")}
        </p>
      )}
      <ConfirmPanel
        isOpen={confirming}
        title={t("admin.records.file_hold_queue.reject_file_2", { file: hold.file.name })}
        confirmLabel={t("admin.records.file_hold_queue.reject_the_file")}
        danger
        busy={busy}
        onCancel={() => {
          setConfirming(false);
        }}
        onConfirm={() => {
          void decide("reject");
        }}
      >
        <p>{t("admin.records.file_hold_queue.it_is_taken_off_its")}</p>
      </ConfirmPanel>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </li>
  );
}

export function FileHoldQueue(props: { readonly siteId: string }) {
  const waiting = useWaitingFiles(props.siteId);
  const heading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  // This site's records, and records that belong to no site.
  const here = (waiting.data?.holds ?? []).filter(
    (h) => h.siteId === props.siteId || h.siteId === null,
  );
  // Nothing to show while it loads, when it can't be read (the record's own
  // files panel still shows what waits), or when nothing waits.
  if (here.length === 0 && notice === undefined) return null;
  return (
    <section aria-labelledby="file-holds-heading" aria-busy={waiting.isFetching}>
      <h2 id="file-holds-heading" className={styles.sectionTitle} tabIndex={-1} ref={heading}>
        {t("admin.records.file_hold_queue.files_waiting_for_approval")}
      </h2>
      <div role="status">{notice === undefined ? null : <Note tone="green">{notice}</Note>}</div>
      <p className={styles.lead}>
        {t("admin.records.file_hold_queue.files_added_to_published_records")}
      </p>
      {(waiting.data?.next ?? null) !== null ? (
        <Note tone="blue">{t("admin.records.file_hold_queue.more_files_are_waiting_than")}</Note>
      ) : null}
      {here.length === 0 ? (
        <div className={styles.empty}>
          <EmptyPicture icons={["photograph", "rubber-stamp", "folder"]} />
          <p>{t("admin.records.file_hold_queue.no_files_are_waiting_for")}</p>
        </div>
      ) : (
        <ul className={styles.proposals}>
          {here.map((hold) => (
            <HoldRow
              key={hold.id}
              siteId={props.siteId}
              hold={hold}
              onDeciding={() => {
                setNotice(undefined);
              }}
              onDecided={(message) => {
                setNotice(message);
                heading.current?.focus();
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
