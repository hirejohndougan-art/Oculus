/**
 * Publishing by itself on a set day and time (T-207m; John, 2026-12-25), under
 * Publish: for one exhibit, or for the site's own design. The time is on the
 * organization's own clocks, and nothing here works it out for another zone.
 * Setting it goes through every check a publish has; its warnings are shown
 * and accepted as they are there.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { confirmationOf, issuesOf, type Confirmation } from "../settings/templateForm";
import { sitePagesKey } from "./pageLists";

interface PublishDateView {
  readonly timeZone: string;
  /** Now on the organization's clocks, `YYYY-MM-DDTHH:MM`. */
  readonly now: string;
  readonly date: {
    readonly state: "waiting" | "failed";
    readonly local: string;
    readonly by: string;
    readonly reason?: string;
    readonly changedSince: boolean;
  } | null;
}

/** "January 5, 2027 at 9:00 AM", as the organization's clocks show it. */
const said = (local: string) =>
  new Date(`${local}:00Z`).toLocaleString(document.documentElement.lang || "en", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  });
/** Nine the next morning, to start from. */
const tomorrow = (now: string) =>
  `${new Date(Date.parse(`${now}:00Z`) + 86_400_000).toISOString().slice(0, 10)}T09:00`;

interface DateOf {
  readonly siteId: string;
  /** Left out for the site's own design. */
  readonly exhibitId?: string;
  /** The draft as it is seen here: what the date is set for. */
  readonly tag: string;
  /** Whether there is anything to publish. */
  readonly waits: boolean;
}

/** The date set for this draft, if there is one. */
function useSetDate({ siteId, exhibitId, tag, waits }: DateOf) {
  const at =
    `/api/sites/${encodeURIComponent(siteId)}` +
    (exhibitId === undefined ? "" : `/exhibits/${encodeURIComponent(exhibitId)}`) +
    "/publish-date";
  // Under the site's pages, so whatever changes one of them reads this again.
  const key = [...sitePagesKey(siteId), "publish-date", exhibitId ?? "site", tag];
  const read = useQuery({
    queryKey: key,
    queryFn: () => api<PublishDateView>(at),
    enabled: waits,
  });
  return { at, key, now: waits ? read.data : undefined };
}

/** Says that the draft goes live by itself, and when; nothing without a date (S-2800). */
export function PublishDateNote(props: DateOf) {
  const { now } = useSetDate(props);
  if (now === undefined || now.date === null) return null;
  const { local, by, state, changedSince } = now.date;
  const words = { when: said(local), zone: now.timeZone, name: by };
  const which = state === "failed" ? "failed" : changedSince ? "changed" : "waits";
  return <span>{t(`publish_date.${which}`, words)}</span>;
}

export function PublishDate(
  props: DateOf & {
    /** The day and the time stand ready to be filled in, with no button that opens them (S-2800). */
    readonly inline?: boolean;
  },
) {
  const { exhibitId, tag, inline = false } = props;
  const { at, key, now } = useSetDate(props);
  const queries = useQueryClient();
  const [typed, setTyped] = useState<string>();
  const [warnings, setWarnings] = useState<Confirmation>();
  const [dropped, setDropped] = useState(false);
  const change = useMutation({
    mutationFn: (to: { readonly at: string; readonly confirm?: Confirmation["confirm"] } | null) =>
      to === null
        ? api<PublishDateView>(at, { method: "DELETE" })
        : api<PublishDateView>(at, {
            method: "PUT",
            body: { at: to.at, ...(to.confirm === undefined ? {} : { confirm: to.confirm }) },
            ifMatchDraft: tag,
          }),
    onSuccess: (now, to) => {
      queries.setQueryData(key, now);
      setTyped(undefined);
      setWarnings(undefined);
      setDropped(to === null);
    },
    onError: (error) => {
      const asked =
        error instanceof ApiError && error.code === "confirmation_required"
          ? confirmationOf(issuesOf(error.body))
          : undefined;
      setWarnings(asked !== undefined && asked.confirm.length > 0 ? asked : undefined);
    },
  });
  if (now === undefined) return null;
  const { date, timeZone: zone } = now;
  const words = date === null ? undefined : { when: said(date.local), zone, name: date.by };
  const asking = typed !== undefined || (inline && date === null);
  const value = typed ?? tomorrow(now.now);
  const [day = "", time = ""] = value.split("T");
  const type = (to: string) => {
    setWarnings(undefined);
    setTyped(to);
  };
  const error = warnings === undefined ? change.error : null;
  return (
    <div>
      <div role="status">
        {date === null || words === undefined ? (
          dropped ? (
            <p className={records.meta}>{t("publish_date.dropped")}</p>
          ) : null
        ) : date.state === "failed" ? (
          <Note tone="amber">
            {t("publish_date.failed", words)}
            {date.reason === undefined ? null : ` ${date.reason}`}
          </Note>
        ) : date.changedSince ? (
          <Note tone="amber">{t("publish_date.changed", words)}</Note>
        ) : (
          <Note tone="blue">{t("publish_date.waits", words)}</Note>
        )}
      </div>
      {asking ? (
        <form
          onSubmit={(event: SubmitEvent) => {
            event.preventDefault();
            change.mutate({ at: value });
          }}
        >
          {inline ? (
            <div className={settings.row}>
              <Field
                label={t("publish_date.day")}
                name="publish-day"
                type="date"
                value={day}
                onChange={(to) => {
                  type(`${to}T${time}`);
                }}
              />
              <Field
                label={t("publish_date.time")}
                name="publish-time"
                type="time"
                value={time}
                onChange={(to) => {
                  type(`${day}T${to}`);
                }}
              />
            </div>
          ) : (
            <Field
              label={t("publish_date.when")}
              name={`publish-date-${exhibitId ?? "site"}`}
              type="datetime-local"
              value={value}
              onChange={type}
            />
          )}
          <p className={records.meta}>{t("publish_date.zone", { zone })}</p>
          {warnings === undefined ? null : (
            <div role="alert">
              <Note tone="amber">
                {t("admin.sitedesign.site_design.the_accessibility_check_found_things")}
                <ul className={records.issues}>
                  {warnings.messages.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </Note>
            </div>
          )}
          <div className={settings.row}>
            {warnings === undefined ? (
              <Button
                type="submit"
                variant="primary"
                isDisabled={change.isPending || day === "" || time === ""}
              >
                {t("publish_date.set")}
              </Button>
            ) : (
              <Button
                variant="primary"
                isDisabled={change.isPending}
                onPress={() => {
                  change.mutate({ at: value, confirm: warnings.confirm });
                }}
              >
                {t("publish_date.set_anyway")}
              </Button>
            )}
            {inline && date === null && warnings === undefined ? null : (
              <Button
                variant="secondary"
                onPress={() => {
                  change.reset();
                  setWarnings(undefined);
                  setTyped(undefined);
                }}
              >
                {t("publish_date.cancel")}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <div className={settings.row}>
          {date?.changedSince === true ? (
            <Button
              variant="secondary"
              isDisabled={change.isPending}
              onPress={() => {
                // Its warnings, if any, need the form to be shown and accepted in.
                setTyped(date.local);
                change.mutate({ at: date.local });
              }}
            >
              {t("publish_date.again")}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onPress={() => {
              change.reset();
              setDropped(false);
              setTyped(date?.state === "waiting" ? date.local : tomorrow(now.now));
            }}
          >
            {t(date === null ? "publish_date.open" : "publish_date.change")}
          </Button>
          {date === null ? null : (
            <Button
              variant="secondary"
              isDisabled={change.isPending}
              onPress={() => {
                change.mutate(null);
              }}
            >
              {t("publish_date.drop")}
            </Button>
          )}
        </div>
      )}
      <Problems error={error} />
    </div>
  );
}
