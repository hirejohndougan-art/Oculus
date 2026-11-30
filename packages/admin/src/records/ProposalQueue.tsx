/**
 * Changes waiting for approval (T-049; T-035b, D-140): while the
 * organization's approval step is on, edits of published records are
 * proposed instead of saved. This lists the ones of this site's records the
 * person may see, each with Approve and Reject and an optional reason. The
 * server decides who may approve or reject (the publish permission) and
 * refuses everyone else; a person who may not see the list sees nothing.
 *
 * A decided change leaves the list, so what happened is said at the top of
 * the section (a status message, announced) and focus goes to the section's
 * heading rather than being lost with the row (the Stage 2 review).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError, problemText } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import { recordPath, whenText } from "./model";
import { decideProposal, proposalsKey, useProposals, type Proposal } from "./queries";
import styles from "./Records.module.css";

/** Why a decision was refused, in words. */
function decisionProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "You don't have permission to approve or reject changes here.";
    const issues = Array.isArray(error.body.issues)
      ? (error.body.issues as { code?: unknown }[]).map((i) => i.code)
      : [];
    if (issues.includes("version_conflict")) {
      return "The record has changed since this was proposed, so it can't be applied. Reject it, and ask for it to be proposed again.";
    }
    if (issues.includes("not_pending")) return "Someone has already decided this change.";
  }
  return problemText(error);
}

function ProposalRow(props: {
  readonly siteId: string;
  readonly change: Proposal;
  readonly onDecided: (message: string) => void;
}) {
  const { change } = props;
  const queries = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const title = change.recordTitle ?? "A deleted record";
  const href = recordPath(props.siteId, change.recordId);

  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    setProblem(undefined);
    try {
      await decideProposal(props.siteId, change.id, decision, reason);
      props.onDecided(
        decision === "approve"
          ? `Approved and published: the change of ${title}.`
          : `Rejected: the change of ${title}. The record stays as it was.`,
      );
      await queries.invalidateQueries({ queryKey: proposalsKey });
      await queries.invalidateQueries({ queryKey: ["record", change.recordId] });
    } catch (error) {
      setProblem(decisionProblem(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={styles.proposal}>
      <h3 className={styles.proposalTitle}>
        {href === undefined ? title : <TextLink href={href}>{title}</TextLink>}
      </h3>
      <p className={styles.lead}>
        Proposed {whenText(change.proposedAt)}, from version {String(change.baseVersion)}.
        {change.reason === null ? null : <> Reason given: {change.reason}</>}
      </p>
      <Field
        name={`reason-${change.id}`}
        label="Your reason (optional)"
        value={reason}
        onChange={setReason}
        maxLength={2000}
      />
      <div className={styles.actions} role="group" aria-label={`Decide the change of ${title}`}>
        <Button
          variant="primary"
          isDisabled={busy}
          onPress={() => {
            void decide("approve");
          }}
        >
          Approve
        </Button>
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() => {
            void decide("reject");
          }}
        >
          Reject
        </Button>
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </li>
  );
}

export function ProposalQueue(props: { readonly siteId: string }) {
  const proposals = useProposals(props.siteId);
  const heading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const decided = (message: string) => {
    setNotice(message);
    heading.current?.focus();
  };
  // Nothing to say to someone the server won't show the list to.
  if (proposals.isError && proposals.error instanceof ApiError && proposals.error.status === 403) {
    return null;
  }
  // This site's records, and records that belong to no site (they would
  // otherwise wait on no site's list).
  const here = (proposals.data?.changes ?? []).filter(
    (c) => c.siteId === props.siteId || c.siteId === null,
  );
  return (
    <section aria-labelledby="proposals-heading" aria-busy={proposals.isFetching}>
      <h2 id="proposals-heading" className={styles.sectionTitle} tabIndex={-1} ref={heading}>
        Changes waiting for approval
      </h2>
      <div role="status">{notice === undefined ? null : <Note tone="green">{notice}</Note>}</div>
      <p className={styles.lead}>
        Edits of published records, held until someone who may publish approves them. Approving
        publishes the change; rejecting keeps the record as it is.
      </p>
      {proposals.isPending ? (
        <p role="status">Loading the changes waiting for approval…</p>
      ) : proposals.isError ? (
        <div className={styles.actions}>
          <Note tone="amber" alert>
            The changes couldn't be loaded. {problemText(proposals.error)}
          </Note>
          <Button
            variant="secondary"
            onPress={() => {
              void proposals.refetch();
            }}
          >
            Load the changes again
          </Button>
        </div>
      ) : here.length === 0 ? (
        <div className={styles.empty}>
          <p>No changes are waiting for approval.</p>
        </div>
      ) : (
        <ul className={styles.proposals}>
          {here.map((change) => (
            <ProposalRow
              key={change.id}
              siteId={props.siteId}
              change={change}
              onDecided={decided}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
