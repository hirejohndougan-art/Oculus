/**
 * Settings › Publishing (S-085a; T-035a, D-137): whether records are
 * reviewed before they are published, and the switch that turns the step on
 * or off. The server decides who may: system managers only, with a recent
 * sign-in, which is asked for here when the server wants one. Turning it
 * on or off is confirmed in the page first, saying what changes. The step
 * belongs to the signed-in organization, which the page names.
 *
 * What the panel offers is fixed when it opens (S-085a review): if the
 * setting changes meanwhile (another manager, a refetch), confirming still
 * sends what was asked, never the opposite.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import records from "../records/Records.module.css";
import { useOutletContext } from "react-router";
import { useReauthenticated } from "../people/Reauth";
import { Problems, type SettingsContext } from "./Settings";

/** What `GET` and `PUT /api/organization/approval-step` answer. */
interface ApprovalStep {
  readonly required: boolean;
  readonly changedBy: string | null;
  readonly changedAt: string | null;
}

export const APPROVAL_STEP_KEY = ["approval-step"] as const;

/** The day a setting was changed, in words; nothing for a date that can't be read. */
function dayOf(iso: string): string | undefined {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return undefined;
  return when.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

export function PublishingSettings() {
  const queries = useQueryClient();
  const { me } = useOutletContext<SettingsContext>();
  /** The value the open panel would set; undefined while it is closed. */
  const [target, setTarget] = useState<boolean>();
  /** The value this person's last change set, for the note. */
  const [changedTo, setChangedTo] = useState<boolean>();
  const read = useQuery({
    queryKey: APPROVAL_STEP_KEY,
    queryFn: () => api<ApprovalStep>("/api/organization/approval-step"),
  });
  const change = useMutation({
    mutationFn: (required: boolean) =>
      api<ApprovalStep>("/api/organization/approval-step", {
        method: "PUT",
        body: { required },
      }),
    onSuccess: (reply, sent) => {
      setChangedTo(sent);
      queries.setQueryData(APPROVAL_STEP_KEY, reply);
    },
  });
  const reauth = useReauthenticated("To change the review step");
  if (read.data === undefined) {
    return read.error === null ? <p role="status">Loading…</p> : <Problems error={read.error} />;
  }
  const { required, changedAt } = read.data;
  const day = changedAt === null ? undefined : dayOf(changedAt);
  return (
    <section className={records.panel} aria-labelledby="review-step">
      <h2 id="review-step" className={records.sectionTitle}>
        Review before publishing
      </h2>
      <p className={records.meta}>For {me.organizationName} only.</p>
      {required ? (
        <Note tone="green">
          The review step is on. A record is published only after it has been marked ready for
          review, and changes to published records wait for approval.
        </Note>
      ) : (
        <Note tone="blue">
          The review step is off. Anyone who may publish can publish a record straight from a draft.
        </Note>
      )}
      {day === undefined ? null : <p className={records.meta}>Last changed on {day}.</p>}
      <div aria-live="polite">
        {changedTo === undefined ? null : (
          <Note tone="green">
            {changedTo ? "The review step is now on." : "The review step is now off."}
          </Note>
        )}
      </div>
      <Problems error={change.error} />
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={change.isPending || target !== undefined || reauth.form !== null}
          onPress={() => {
            setChangedTo(undefined);
            setTarget(!required);
          }}
        >
          {required ? "Turn the review step off" : "Turn the review step on"}
        </Button>
      </div>
      <ConfirmPanel
        isOpen={target !== undefined}
        title={target === true ? "Turn the review step on?" : "Turn the review step off?"}
        confirmLabel={target === true ? "Turn it on" : "Turn it off"}
        busy={change.isPending}
        onCancel={() => {
          setTarget(undefined);
        }}
        onConfirm={() => {
          const sent = target;
          setTarget(undefined);
          if (sent === undefined) return;
          void reauth
            .run(async () => {
              await change.mutateAsync(sent);
            })
            .catch(() => undefined);
        }}
      >
        {target !== true ? (
          <p>
            Records can then be published straight from a draft again. Records and changes already
            waiting for review stay as they are until someone publishes or approves them.
          </p>
        ) : (
          <p>
            From then on a record must be marked ready for review before it is published, and
            changes to published records wait for approval. Records that are already published stay
            published.
          </p>
        )}
      </ConfirmPanel>
      {reauth.form}
    </section>
  );
}
