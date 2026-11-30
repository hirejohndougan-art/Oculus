/**
 * Settings › Publishing (S-085a; T-035a, D-137): whether records are
 * reviewed before they are published, and the switch that turns the step on
 * or off. The server decides who may: system managers only, with a recent
 * sign-in, which is asked for here when the server wants one. Turning it
 * on or off is confirmed in the page first, saying what changes.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { Problems } from "./Settings";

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
  const [confirming, setConfirming] = useState(false);
  const [changed, setChanged] = useState(false);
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
    onSuccess: (reply) => {
      setChanged(true);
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
        {changed ? (
          <Note tone="green">
            {required ? "The review step is now on." : "The review step is now off."}
          </Note>
        ) : null}
      </div>
      <Problems error={change.error} />
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={change.isPending || confirming}
          onPress={() => {
            setChanged(false);
            setConfirming(true);
          }}
        >
          {required ? "Turn the review step off" : "Turn the review step on"}
        </Button>
      </div>
      <ConfirmPanel
        isOpen={confirming}
        title={required ? "Turn the review step off?" : "Turn the review step on?"}
        confirmLabel={required ? "Turn it off" : "Turn it on"}
        busy={change.isPending}
        onCancel={() => {
          setConfirming(false);
        }}
        onConfirm={() => {
          setConfirming(false);
          void reauth
            .run(async () => {
              await change.mutateAsync(!required);
            })
            .catch(() => undefined);
        }}
      >
        {required ? (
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
