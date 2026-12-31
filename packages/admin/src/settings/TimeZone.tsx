/**
 * Settings › Time zone (T-034g; T-034e, D-103): the organization's time
 * zone, the day it is there now, and the form that changes it. The zone
 * decides the day an access restriction ends (a Texas evening is already
 * tomorrow in UTC), so a change is confirmed in the page first, saying what
 * it does. The server decides who may: system managers only, with a recent
 * sign-in, asked for here when the server wants one; it also decides which
 * names it knows (`422 unknown_time_zone`). The zone belongs to the
 * signed-in organization, which the page names.
 *
 * What the panel offers is fixed when it opens, as in Publishing: editing
 * the field or a refetch meanwhile doesn't change what confirming sends.
 */
import { useRef, useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOutletContext } from "react-router";
import { api } from "../api";
import { Button, Field, Note } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { Problems, type SettingsContext } from "./Settings";
import { adminLanguage, t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";

/** What `GET` and `PUT /api/organization/time-zone` answer. */
interface OrganizationTimeZone {
  readonly timeZone: string;
  /** The organization's day, `YYYY-MM-DD`; empty if the server no longer knows the zone. */
  readonly today: string;
}

export const TIME_ZONE_KEY = ["organization-time-zone"] as const;

/** `UTC` or an IANA Area/Location name: the shape the server takes (D-103). */
const ZONE_NAME =
  /^(UTC|(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+)?)$/;

/** Whether `value` has the shape of a zone name the server could take. */
export function looksLikeTimeZone(value: string): boolean {
  return value.length <= 64 && ZONE_NAME.test(value);
}

/** This browser's time zone, if it has the shape the server takes. */
function browserTimeZone(): string | undefined {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return looksLikeTimeZone(zone) ? zone : undefined;
  } catch {
    return undefined;
  }
}

/** A `YYYY-MM-DD` day in words; nothing for one that can't be read. */
function dayInWords(day: string): string | undefined {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (parts === null) return undefined;
  // Read as that calendar day itself, in no zone (never shifted by the browser's).
  const when = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  if (Number.isNaN(when.getTime())) return undefined;
  return when.toLocaleDateString(adminLanguage(), {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function TimeZoneSettings() {
  const queries = useQueryClient();
  const { me } = useOutletContext<SettingsContext>();
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  /** The zone the open panel would set; undefined while it is closed. */
  const [target, setTarget] = useState<string>();
  /** The zone this person's last change set, for the note. */
  const [changedTo, setChangedTo] = useState<string>();
  const read = useQuery({
    queryKey: TIME_ZONE_KEY,
    queryFn: () => api<OrganizationTimeZone>("/api/organization/time-zone"),
  });
  const change = useMutation({
    mutationFn: (timeZone: string) =>
      api<OrganizationTimeZone>("/api/organization/time-zone", {
        method: "PUT",
        body: { timeZone },
      }),
    onSuccess: (reply) => {
      setChangedTo(reply.timeZone);
      setTyped("");
      queries.setQueryData(TIME_ZONE_KEY, reply);
    },
  });
  const reauth = useReauthenticated(t("admin.settings.time_zone.to_change_the_time_zone"));
  const form = useRef<HTMLFormElement>(null);
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.time_zone.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  const { timeZone, today } = read.data;
  const day = dayInWords(today);
  const here = browserTimeZone();
  const busy = change.isPending || target !== undefined || reauth.form !== null;

  /**
   * A refusal made here goes under the field, and focus goes back to the
   * field, so the message is read out with it (the field's error text is
   * not a live region; review).
   */
  function refuse(message: string) {
    setProblem(message);
    form.current?.querySelector<HTMLInputElement>('input[name="timeZone"]')?.focus();
  }

  function ask(zone: string) {
    const wanted = zone.trim();
    setChangedTo(undefined);
    change.reset();
    if (!looksLikeTimeZone(wanted)) {
      refuse(t("admin.settings.time_zone.type_a_time_zone_as_an"));
      return;
    }
    if (wanted === timeZone) {
      refuse(t("admin.settings.time_zone.the_time_zone_is_already_time", { timeZone }));
      return;
    }
    setProblem(undefined);
    setTarget(wanted);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!busy) ask(typed);
  }

  return (
    <>
      <section className={records.panel} aria-labelledby="time-zone">
        <SettingsTitle id="time-zone" className={records.sectionTitle}>
          {t("admin.settings.time_zone.time_zone")}
        </SettingsTitle>
        <p className={records.meta}>
          {t("admin.settings.time_zone.for_organization_name_only", {
            organizationName: me.organizationName,
          })}
        </p>
        {day === undefined ? (
          <Note tone="amber">
            {t("admin.settings.time_zone.the_time_zone_is_time_zone", { timeZone })}
          </Note>
        ) : (
          <Note tone="blue">
            {t("admin.settings.time_zone.the_time_zone_is_time_zone_2", { timeZone, day })}
          </Note>
        )}
        <p className={records.meta}>
          {t("admin.settings.time_zone.an_access_restriction_that_ends")}
        </p>
        <div aria-live="polite">
          {changedTo === undefined ? null : (
            <Note tone="green">
              {t("admin.settings.time_zone.the_time_zone_is_now_changed", { changedTo })}
            </Note>
          )}
        </div>
      </section>
      <form
        ref={form}
        className={records.panel}
        onSubmit={submit}
        aria-labelledby="time-zone-change"
      >
        <h2 id="time-zone-change" className={records.sectionTitle}>
          {t("admin.settings.time_zone.change_the_time_zone")}
        </h2>
        <Field
          label={t("admin.settings.time_zone.new_time_zone")}
          name="timeZone"
          value={typed}
          onChange={(value) => {
            setTyped(value);
            setProblem(undefined);
          }}
          help={t("admin.settings.time_zone.an_area_and_a_place")}
          error={problem}
          maxLength={64}
          autoComplete="off"
        />
        <Problems error={change.error} />
        <div className={records.actions}>
          <Button type="submit" variant="secondary" isDisabled={busy}>
            {t("admin.settings.time_zone.change_the_time_zone")}
          </Button>
          {here === undefined || here === timeZone ? null : (
            <Button
              variant="link"
              isDisabled={busy}
              onPress={() => {
                setTyped(here);
                ask(here);
              }}
            >
              {t("admin.settings.time_zone.use_this_computer_s_time_zone", { here })}
            </Button>
          )}
        </div>
      </form>
      <ConfirmPanel
        isOpen={target !== undefined}
        title={t("admin.settings.time_zone.change_the_time_zone_to_target", {
          target: target ?? "",
        })}
        confirmLabel={t("admin.settings.time_zone.change_it")}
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
        <p>
          {t("admin.settings.time_zone.from_then_on_organization_name_s", {
            organizationName: me.organizationName,
            target,
          })}
        </p>
      </ConfirmPanel>
      {reauth.form}
    </>
  );
}
