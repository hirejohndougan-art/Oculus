/**
 * The missing flag (S-501, T-148, D-501) on a record's own screen and in the
 * record list: a record a finished inventory, a mark or a damage and loss
 * incident says is missing says so until a later move, inventory or mark
 * finds it (`GET /api/missing-records`). Someone who may edit the site's
 * whole catalog marks one item missing from More, and "Found it" clears the
 * flag, whatever set it (S-3210). Nothing shows when the read fails: the flag
 * is a reminder, not a gate.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { ConfirmPanel, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import {
  markMissing,
  missingKey,
  recordMissingKey,
  useRecordMissing,
  type MissingRecord,
} from "./queries";

const enc = encodeURIComponent;

/** What said it is missing, with the way there. */
function Why(props: { readonly siteId: string; readonly flag: MissingRecord }) {
  const { flag } = props;
  const day = localDayOf(flag.since);
  if (flag.inventoryId !== null) {
    return (
      <>
        {t("inventory.missing_flag", { day })}{" "}
        <TextLink href={`/sites/${enc(props.siteId)}/inventories/${enc(flag.inventoryId)}`}>
          {flag.inventoryName}
        </TextLink>
        .
      </>
    );
  }
  const by = flag.markedBy ?? t("inventory.missing_someone");
  if (typeof flag.incidentId === "string") {
    return (
      <>
        {t("inventory.missing_incident", { day, by })}{" "}
        <TextLink href={`/sites/${enc(flag.siteId)}/incidents/${enc(flag.incidentId)}`}>
          {t("inventory.missing_incident_link")}
        </TextLink>
        .
      </>
    );
  }
  return <>{t("inventory.missing_marked", { day, by })}</>;
}

/** One record's flag, or none; and, once `asking`, the question before marking it missing. */
export function MissingNote(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly asking?: boolean;
  readonly onAsked?: () => void;
}) {
  const { siteId, recordId } = props;
  const queries = useQueryClient();
  const read = useRecordMissing(siteId, recordId);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const flag = read.data?.missing.find((m) => m.recordId === recordId);
  const mayMark = read.data?.mayMark === true;

  const close = () => {
    setProblem(undefined);
    setNote("");
    props.onAsked?.();
  };
  const mark = async (missing: boolean) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const now = await markMissing(siteId, {
        recordId,
        missing,
        ...(missing && note.trim() !== "" ? { note } : {}),
      });
      queries.setQueryData(recordMissingKey(siteId, recordId), now);
      void queries.invalidateQueries({ queryKey: missingKey(siteId) });
      close();
    } catch (error) {
      setProblem(problemText(error));
      // Someone else may have marked it meanwhile: show what is so now.
      void queries.invalidateQueries({ queryKey: recordMissingKey(siteId, recordId) });
    } finally {
      setBusy(false);
    }
  };
  const said =
    problem === undefined ? null : (
      <Note tone="amber" alert>
        {problem}
      </Note>
    );

  if (flag === undefined) {
    if (!mayMark) return null;
    return (
      <>
        <ConfirmPanel
          isOpen={props.asking === true}
          title={t("inventory.mark_one_title")}
          confirmLabel={t("inventory.mark_one")}
          busy={busy}
          onConfirm={() => void mark(true)}
          onCancel={close}
        >
          <p>{t("inventory.mark_one_text")}</p>
          <TextInput
            label={t("inventory.mark_one_note")}
            value={note}
            onChange={setNote}
            maxLength={2000}
          />
        </ConfirmPanel>
        {said}
      </>
    );
  }
  return (
    <>
      <Note tone="amber">
        <Why siteId={siteId} flag={flag} />
        {flag.expectedLabel === null
          ? null
          : ` ${t("inventory.missing_flag_place", { place: flag.expectedLabel })}`}
        {typeof flag.note === "string" ? (
          <p>{t("inventory.missing_said", { note: flag.note })}</p>
        ) : null}
        <p>{t(mayMark ? "inventory.missing_until_found" : "inventory.missing_flag_until")}</p>
        {mayMark ? (
          <div className={styles.actions}>
            <Button variant="secondary" isDisabled={busy} onPress={() => void mark(false)}>
              {t("inventory.found_it")}
            </Button>
          </div>
        ) : null}
      </Note>
      {said}
    </>
  );
}

/** The site's missing records by ID, for the record list's flags; empty when unread. */
export function useMissingIndex(siteId: string): ReadonlyMap<string, MissingRecord> {
  const read = useQuery({
    queryKey: missingKey(siteId),
    queryFn: async () =>
      (await api<{ missing: MissingRecord[] }>("/api/missing-records", { site: siteId })).missing,
    staleTime: 60_000,
    retry: false,
  });
  return new Map((read.data ?? []).map((m) => [m.recordId, m]));
}

/** The record list's small flag. */
export function MissingPill(props: { readonly flag: MissingRecord }) {
  return (
    <span className={styles.meta}>
      {t("inventory.missing_pill", { day: localDayOf(props.flag.since) })}
    </span>
  );
}
