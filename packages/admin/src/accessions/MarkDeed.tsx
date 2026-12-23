/**
 * Marking an accession's deed sent or signed from the Deeds list (T-073's
 * "Mark … as sent / as signed", moved onto this set by S-076, D-198). It
 * saves the whole accession again from the version listed, with only the
 * deed's status changed (a signing day is kept only on a signed deed); the
 * service checks everything again and logs who marked it signed (T-066c).
 * A save that holds published records back is said to the screen, which
 * offers to withdraw them (HeldBack.tsx): this never withdraws one itself.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, problemText } from "../api";
import { Button, Note } from "../components/ui";
import styles from "../records/Records.module.css";
import {
  accessionInput,
  deedHolds,
  draftOf,
  type AccessionView,
  type SavedAccession,
} from "./model";
import { ACCESSIONS_KEY, DONORS_KEY, accessionKey, updateAccession } from "./queries";
import { t } from "../i18n";

/** Plain words for a refused mark. */
export function markProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 412) {
      return t("admin.accessions.mark_deed.someone_else_saved_this_accession_since");
    }
    if (error.status === 404)
      return t("admin.accessions.mark_deed.this_accession_no_longer_exists_or");
    if (error.status === 403) {
      return t("admin.accessions.mark_deed.you_can_t_change_this_accession");
    }
  }
  return t("admin.accessions.mark_deed.not_saved_problem", { problem: problemText(error) });
}

/**
 * The deed's status to save: the accession again with only the status
 * changed. `signedOn` (`YYYY-MM-DD`, or empty for "not known") replaces
 * the signing day of a deed marked signed (T-073c3b's deed screen); left
 * out, the day already stored is kept.
 */
export function markedInput(
  view: AccessionView,
  status: "sent" | "signed",
  signedOn?: string,
): Record<string, unknown> {
  const draft = draftOf(view.accession);
  const input = accessionInput({
    ...draft,
    deedStatus: status,
    deedSignedOn: status === "signed" && signedOn !== undefined ? signedOn : draft.deedSignedOn,
  });
  if (status !== "signed") delete input.deedSignedOn;
  return input;
}

export function MarkDeed(props: {
  readonly view: AccessionView;
  readonly onSaved: (saved: SavedAccession) => void;
}) {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const a = props.view.accession;

  async function mark(status: "sent" | "signed") {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const saved = await updateAccession(
        a.id,
        markedInput(props.view, status),
        props.view.version,
      );
      props.onSaved(saved);
      queries.removeQueries({ queryKey: accessionKey(a.id) });
      await queries.invalidateQueries({ queryKey: ACCESSIONS_KEY });
      await queries.invalidateQueries({ queryKey: DONORS_KEY });
    } catch (error) {
      setProblem(markProblem(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.actions}>
        {a.deedStatus === "missing" ? (
          <Button variant="secondary" isDisabled={busy} onPress={() => void mark("sent")}>
            {t("admin.accessions.mark_deed.mark_number_as_sent", { number: a.number.value })}
          </Button>
        ) : null}
        {deedHolds(a.deedStatus) ? (
          <Button variant="secondary" isDisabled={busy} onPress={() => void mark("signed")}>
            {t("admin.accessions.mark_deed.mark_number_as_signed", { number: a.number.value })}
          </Button>
        ) : null}
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </>
  );
}
