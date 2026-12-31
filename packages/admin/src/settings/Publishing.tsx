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
import { adminLanguage, t } from "../i18n";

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
  return when.toLocaleDateString(adminLanguage(), {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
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
  const reauth = useReauthenticated(t("admin.settings.publishing.to_change_the_review_step"));
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.publishing.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  const { required, changedAt } = read.data;
  const day = changedAt === null ? undefined : dayOf(changedAt);
  return (
    <section className={records.panel} aria-labelledby="review-step">
      <h2 id="review-step" className={records.sectionTitle}>
        {t("admin.settings.publishing.review_before_publishing")}
      </h2>
      <p className={records.meta}>
        {t("admin.settings.publishing.for_organization_name_only", {
          organizationName: me.organizationName,
        })}
      </p>
      <p className={records.meta}>{t("admin.settings.publishing.asks_for_your_password")}</p>
      {required ? (
        <Note tone="green">{t("admin.settings.publishing.the_review_step_is_on")}</Note>
      ) : (
        <Note tone="blue">{t("admin.settings.publishing.the_review_step_is_off")}</Note>
      )}
      {day === undefined ? null : (
        <p className={records.meta}>
          {t("admin.settings.publishing.last_changed_on_day", { day })}
        </p>
      )}
      <div aria-live="polite">
        {changedTo === undefined ? null : (
          <Note tone="green">
            {changedTo
              ? t("admin.settings.publishing.the_review_step_is_now")
              : t("admin.settings.publishing.the_review_step_is_now_2")}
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
          {required
            ? t("admin.settings.publishing.turn_the_review_step_off")
            : t("admin.settings.publishing.turn_the_review_step_on")}
        </Button>
      </div>
      <ConfirmPanel
        isOpen={target !== undefined}
        title={
          target === true
            ? t("admin.settings.publishing.turn_the_review_step_on_2")
            : t("admin.settings.publishing.turn_the_review_step_off_2")
        }
        confirmLabel={
          target === true
            ? t("admin.settings.publishing.turn_it_on")
            : t("admin.settings.publishing.turn_it_off")
        }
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
          <p>{t("admin.settings.publishing.records_can_then_be_published")}</p>
        ) : (
          <p>{t("admin.settings.publishing.from_then_on_a_record")}</p>
        )}
      </ConfirmPanel>
      {reauth.form}
    </section>
  );
}
