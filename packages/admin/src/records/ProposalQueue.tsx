/**
 * Changes waiting for approval (T-049; T-035b, D-140): while the
 * organization's approval step is on, edits of published records are
 * proposed instead of saved. This lists the ones of this site's records the
 * person may edit or publish. Someone who may publish here gets Approve and
 * Reject with an optional reason; someone who may only edit sees what is
 * waiting, without the buttons. The server decides either way (the publish
 * permission), and a person it won't show the list to sees nothing.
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
import {
  decideProposal,
  proposalsKey,
  useProposals,
  useSiteAbilities,
  type Proposal,
} from "./queries";
import styles from "./Records.module.css";

/** Why a decision was refused, in words. */
function decisionProblem(error: unknown): string {
  if (error instanceof ApiError) {
    const code = typeof error.body.error === "string" ? error.body.error : "";
    if (code === "not_permitted") {
      return "You don't have permission to approve or reject changes here.";
    }
    if (code === "version_conflict") {
      return "The record has changed since this was proposed, so it can't be applied. Reject it, and ask for it to be proposed again.";
    }
    if (code === "not_pending") return "Someone has already decided this change.";
    if (code === "proposer_not_permitted") {
      return "The person who proposed this change may no longer edit this record, so it can't be approved. Reject it; if the change is right, propose it again yourself.";
    }
    if (code === "not_found") {
      return "This change is no longer here: it was decided, or its record was moved or deleted.";
    }
    if (code === "invalid" || code === "confirmation_required" || code === "conflict") {
      return "The change can't be applied as it was proposed: the record or its rules have changed since. Reject it, and ask for it to be proposed again.";
    }
  }
  // A sign-in that ended, a page out of date, a busy server: the usual words.
  return problemText(error);
}

function ProposalRow(props: {
  readonly siteId: string;
  readonly change: Proposal;
  /** Whether the person may publish here: only then are the decisions offered. */
  readonly mayDecide: boolean;
  readonly onDeciding: () => void;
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
    props.onDeciding();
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
      // It may have been decided or changed meanwhile: read the list again.
      void queries.invalidateQueries({ queryKey: proposalsKey });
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
      {props.mayDecide ? (
        <div
          className={styles.proposalDecision}
          role="group"
          aria-label={`Decide the change of ${title}`}
        >
          <Field
            name={`reason-${change.id}`}
            label="Your reason (optional)"
            value={reason}
            onChange={setReason}
            maxLength={2000}
          />
          <div className={styles.actions}>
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
        </div>
      ) : (
        <p className={styles.lead}>Someone who may publish on this site approves or rejects it.</p>
      )}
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
  const abilities = useSiteAbilities(props.siteId);
  const heading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const deciding = () => {
    setNotice(undefined);
  };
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
              mayDecide={abilities.data?.review === true}
              onDeciding={deciding}
              onDecided={decided}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
