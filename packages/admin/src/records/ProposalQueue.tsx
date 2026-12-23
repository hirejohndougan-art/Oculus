/**
 * Changes waiting for approval (T-049; T-035b, D-140): while the
 * organization's approval step is on, edits of published records are
 * proposed instead of saved. This lists the ones of this site's records the
 * person may edit or publish. Someone who may publish here gets Approve and
 * Reject with an optional reason; someone who may only edit sees what is
 * waiting, without the buttons. The server decides either way (the publish
 * permission), and a person it won't show the list to sees nothing.
 *
 * Each row can show what its change would do before it is decided (S-098a):
 * the proposed draft beside the record as it is now, field by field, the ID
 * numbers it proposes, and a warning when the record has been saved since
 * the change was proposed (it can't be applied then). Both are read when the
 * reviewer asks, and the draft's values are shown as text only.
 *
 * A decided change leaves the list, so what happened is said at the top of
 * the section (a status message, announced) and focus goes to the section's
 * heading rather than being lost with the row (the Stage 2 review).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError, problemText } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { differenceLabel, draftDifferences, recordPath, valueText, whenText } from "./model";
import {
  decideProposal,
  proposalsKey,
  useProposalComparison,
  useProposals,
  withdrawProposal,
  useSiteAbilities,
  useTemplates,
  type Proposal,
} from "./queries";
import styles from "./Records.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import { t } from "../i18n";

/** Why a decision was refused, in words. */
function decisionProblem(error: unknown): string {
  if (error instanceof ApiError) {
    const code = typeof error.body.error === "string" ? error.body.error : "";
    if (code === "not_permitted") {
      return t("admin.records.proposal_queue.you_don_t_have_permission_to");
    }
    if (code === "version_conflict") {
      return t("admin.records.proposal_queue.the_record_has_changed_since_this");
    }
    if (code === "not_pending")
      return t("admin.records.proposal_queue.someone_has_already_decided_this_change");
    if (code === "proposer_not_permitted") {
      return t("admin.records.proposal_queue.the_person_who_proposed_this_change");
    }
    if (code === "not_found") {
      return t("admin.records.proposal_queue.this_change_is_no_longer_here");
    }
    if (code === "invalid" || code === "confirmation_required" || code === "conflict") {
      return t("admin.records.proposal_queue.the_change_can_t_be_applied");
    }
  }
  // A sign-in that ended, a page out of date, a busy server: the usual words.
  return problemText(error);
}

/** The ID numbers a change proposes (`current` and `former` lists), as lines of text. */
function proposedNumbers(options: Readonly<Record<string, unknown>>): string[] | undefined {
  const set = options.identifiers;
  if (typeof set !== "object" || set === null || Array.isArray(set)) return undefined;
  const lines: string[] = [];
  for (const [part, word] of [
    ["current", t("admin.records.proposal_queue.current")],
    ["former", t("admin.records.proposal_queue.former")],
  ] as const) {
    const list = (set as Readonly<Record<string, unknown>>)[part];
    if (!Array.isArray(list)) continue;
    for (const entry of list) lines.push(`${word}: ${valueText(entry)}`);
  }
  return lines;
}

/** What one waiting change would do to its record: read when this is drawn, so only once asked for. */
function ProposalDifferences(props: {
  readonly siteId: string;
  readonly change: Proposal;
  readonly title: string;
}) {
  const comparison = useProposalComparison(props.siteId, props.change);
  const templates = useTemplates(props.siteId);
  const data = comparison.data;
  const differences =
    data === undefined ? undefined : draftDifferences(data.now.record, data.change.request.draft);
  const template = templates.data?.find((t) => t.key === data?.now.record.templateKey)?.template;
  const numbers = data === undefined ? undefined : proposedNumbers(data.change.request.options);
  const gone = comparison.error instanceof ApiError && comparison.error.status === 404;
  return comparison.isPending ? (
    <p>{t("admin.records.proposal_queue.loading_the_change")}</p>
  ) : comparison.isError ? (
    <Note tone="amber">
      {gone
        ? t("admin.records.proposal_queue.the_change_or_its_record")
        : t("admin.records.proposal_queue.the_change_couldn_t_be_loaded", {
            problem: problemText(comparison.error),
          })}
    </Note>
  ) : data === undefined || differences === undefined ? (
    <Note tone="amber">{t("admin.records.proposal_queue.this_change_can_t_be")}</Note>
  ) : (
    <>
      {data.now.version === data.change.baseVersion ? null : (
        <Note tone="amber">
          {t("admin.records.proposal_queue.the_record_has_been_saved_since", {
            version: data.now.version,
            baseVersion: data.change.baseVersion,
          })}
        </Note>
      )}
      {differences.length === 0 ? (
        <p>{t("admin.records.proposal_queue.the_proposed_fields_are_the")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>
              {t("admin.records.proposal_queue.what_the_change_of_title_would", {
                title: props.title,
              })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.records.proposal_queue.field")}</th>
                <th scope="col">{t("admin.records.proposal_queue.now")}</th>
                <th scope="col">{t("admin.records.proposal_queue.proposed")}</th>
              </tr>
            </thead>
            <tbody>
              {differences.map((d) => (
                <tr key={d.name}>
                  <td>{differenceLabel(d.name, template)}</td>
                  <td>
                    {d.change === "added"
                      ? t("admin.records.proposal_queue.none")
                      : valueText(d.before)}
                  </td>
                  <td>
                    {d.change === "removed"
                      ? t("admin.records.proposal_queue.none")
                      : valueText(d.after)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {numbers === undefined ? null : (
        <div>
          <p className={styles.lead}>
            {t("admin.records.proposal_queue.the_change_also_sets_the")}
          </p>
          {numbers.length === 0 ? (
            <p>{t("admin.records.proposal_queue.no_id_numbers_at_all")}</p>
          ) : (
            <ul>
              {numbers.map((line, index) => (
                <li key={`${String(index)}-${line}`}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

/** The button that shows and hides what a waiting change would do. */
function ProposalChanges(props: {
  readonly siteId: string;
  readonly change: Proposal;
  readonly title: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      role="group"
      aria-label={t("admin.records.proposal_queue.what_the_change_of_title_does", {
        title: props.title,
      })}
    >
      <Button
        variant="link"
        expanded={open}
        onPress={() => {
          setOpen(!open);
        }}
      >
        {open
          ? t("admin.records.proposal_queue.hide_what_this_change_does")
          : t("admin.records.proposal_queue.show_what_this_change_does")}
      </Button>
      {/* Always here, so what arrives in it is announced (not `role="status"`: the section's one status is its notice). */}
      <div aria-live="polite" className={styles.proposalChanges}>
        {open ? (
          <ProposalDifferences siteId={props.siteId} change={props.change} title={props.title} />
        ) : null}
      </div>
    </div>
  );
}

/** Why a withdrawal was refused, in words. */
function withdrawProblem(error: unknown): string {
  if (error instanceof ApiError) {
    const code = typeof error.body.error === "string" ? error.body.error : "";
    if (code === "not_permitted")
      return t("admin.records.proposal_queue.only_the_person_who_proposed_a");
    if (code === "not_pending")
      return t("admin.records.proposal_queue.this_change_has_already_been_decided");
    if (code === "not_found") {
      return t("admin.records.proposal_queue.this_change_is_no_longer_here");
    }
  }
  return problemText(error);
}

function ProposalRow(props: {
  readonly siteId: string;
  readonly change: Proposal;
  /** Whether the person may publish here: only then are the decisions offered. */
  readonly mayDecide: boolean;
  /** Whether the signed-in person proposed it: then they may withdraw it (S-098b). */
  readonly mine: boolean;
  readonly onDeciding: () => void;
  readonly onDecided: (message: string) => void;
}) {
  const { change } = props;
  const queries = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const title = change.recordTitle ?? t("admin.records.proposal_queue.a_deleted_record");
  const href = recordPath(props.siteId, change.recordId);

  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    setProblem(undefined);
    props.onDeciding();
    try {
      await decideProposal(props.siteId, change.id, decision, reason);
      props.onDecided(
        decision === "approve"
          ? t("admin.records.proposal_queue.approved_and_published_the_change_of", { title })
          : t("admin.records.proposal_queue.rejected_the_change_of_title_the", { title }),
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

  const withdraw = async () => {
    setBusy(true);
    setProblem(undefined);
    props.onDeciding();
    try {
      await withdrawProposal(props.siteId, change.id);
      props.onDecided(
        t("admin.records.proposal_queue.withdrawn_your_change_of_title_the", { title }),
      );
      await queries.invalidateQueries({ queryKey: proposalsKey });
    } catch (error) {
      setProblem(withdrawProblem(error));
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
        {t("admin.records.proposal_queue.proposed_proposed_at_from_version_base", {
          proposedAt: whenText(change.proposedAt),
          baseVersion: change.baseVersion,
        })}
        {change.reason === null ? null : (
          <> {t("admin.records.proposal_queue.reason_given_reason", { reason: change.reason })}</>
        )}
      </p>
      <ProposalChanges siteId={props.siteId} change={change} title={title} />
      {props.mayDecide ? (
        <div
          className={styles.proposalDecision}
          role="group"
          aria-label={t("admin.records.proposal_queue.decide_the_change_of_title", { title })}
        >
          <Field
            name={`reason-${change.id}`}
            label={t("admin.records.proposal_queue.your_reason_optional")}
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
              {t("admin.records.proposal_queue.approve")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                void decide("reject");
              }}
            >
              {t("admin.records.proposal_queue.reject")}
            </Button>
          </div>
        </div>
      ) : (
        <p className={styles.lead}>
          {t("admin.records.proposal_queue.someone_who_may_publish_on")}
        </p>
      )}
      {props.mine ? (
        <div
          className={styles.actions}
          role="group"
          aria-label={t("admin.records.proposal_queue.your_change_of_title", { title })}
        >
          <p className={styles.lead}>
            {t("admin.records.proposal_queue.you_proposed_this_change")}
          </p>
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              void withdraw();
            }}
          >
            {t("admin.records.proposal_queue.withdraw_my_change")}
          </Button>
        </div>
      ) : null}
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
  const me = useMe();
  const [moreProblem, setMoreProblem] = useState<string | undefined>(undefined);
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
  const here = (proposals.data?.pages ?? [])
    .flatMap((page) => page.changes)
    .filter((c) => c.siteId === props.siteId || c.siteId === null);
  // The list comes a page at a time (S-086): more wait than are shown here.
  const more = proposals.hasNextPage;
  const showMore = async () => {
    setMoreProblem(undefined);
    setNotice(undefined);
    const before = here.length;
    const result = await proposals.fetchNextPage();
    if (result.isError) {
      setMoreProblem(
        t("admin.records.proposal_queue.the_next_changes_couldn_t_be", {
          problem: problemText(result.error),
        }),
      );
      return;
    }
    const now = (result.data?.pages ?? [])
      .flatMap((page) => page.changes)
      .filter((c) => c.siteId === props.siteId || c.siteId === null).length;
    const added = now - before;
    setNotice(
      added === 0
        ? t("admin.records.proposal_queue.none_of_the_next_changes_are")
        : t("admin.records.proposal_queue.n_more_changes_shown", { added }),
    );
  };
  return (
    <section aria-labelledby="proposals-heading" aria-busy={proposals.isFetching}>
      <h2 id="proposals-heading" className={styles.sectionTitle} tabIndex={-1} ref={heading}>
        {t("admin.records.proposal_queue.changes_waiting_for_approval")}
      </h2>
      <div role="status">{notice === undefined ? null : <Note tone="green">{notice}</Note>}</div>
      <p className={styles.lead}>
        {t("admin.records.proposal_queue.edits_of_published_records_held")}
      </p>
      {proposals.isPending ? (
        <p role="status">{t("admin.records.proposal_queue.loading_the_changes_waiting_for")}</p>
      ) : proposals.isError ? (
        <div className={styles.actions}>
          <Note tone="amber" alert>
            {t("admin.records.proposal_queue.the_changes_couldn_t_be_loaded", {
              problem: problemText(proposals.error),
            })}
          </Note>
          <Button
            variant="secondary"
            onPress={() => {
              void proposals.refetch();
            }}
          >
            {t("admin.records.proposal_queue.load_the_changes_again")}
          </Button>
        </div>
      ) : here.length === 0 ? (
        <div className={styles.empty}>
          <EmptyPicture icons={["rubber-stamp", "catalog-card", "fountain-pen"]} />
          <p>
            {more
              ? t("admin.records.proposal_queue.none_of_the_changes_read")
              : t("admin.records.proposal_queue.no_changes_are_waiting_for")}
          </p>
        </div>
      ) : (
        <ul className={styles.proposals}>
          {here.map((change) => (
            <ProposalRow
              key={change.id}
              siteId={props.siteId}
              change={change}
              mayDecide={abilities.data?.review === true}
              mine={
                me.data?.userId !== undefined &&
                change.proposedBy !== undefined &&
                change.proposedBy === me.data.userId
              }
              onDeciding={deciding}
              onDecided={decided}
            />
          ))}
        </ul>
      )}
      {more && !proposals.isPending && !proposals.isError ? (
        <div className={styles.actions}>
          <p className={styles.lead}>
            {t("admin.records.proposal_queue.more_changes_are_waiting_than")}
          </p>
          <Button
            variant="secondary"
            isDisabled={proposals.isFetchingNextPage}
            onPress={() => {
              void showMore();
            }}
          >
            {t("admin.records.proposal_queue.show_more_changes")}
          </Button>
        </div>
      ) : null}
      {moreProblem === undefined ? null : (
        <Note tone="amber" alert>
          {moreProblem}
        </Note>
      )}
    </section>
  );
}
