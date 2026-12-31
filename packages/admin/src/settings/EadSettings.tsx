/**
 * Settings › Finding aids (S-071c; S-071b, D-120): what every EAD file
 * Oculus writes for the signed-in organization says about who made it: its
 * agency code, its country code, its name, and the language its
 * descriptions are written in. Aggregators such as TARO ask for them. Every
 * one is optional; a box left empty clears that setting.
 *
 * The server decides who may (system managers, with a recent sign-in, asked
 * for here when the server wants one) and checks every value; its problems
 * are shown beside the box each is about, and listed together above the
 * button. The settings are saved from the version they were read at: if
 * someone else changed them meanwhile, the page says so and offers theirs.
 */
import { useState, type SubmitEvent } from "react";
import { useOutletContext } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { Problems, type SettingsContext } from "./Settings";
import { issuesOf } from "./templateForm";
import { adminLanguage, t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";

/** What `GET` and `PUT /api/organization/ead-settings` answer. */
interface StoredEadSettings {
  readonly settings: {
    readonly agencyCode?: string;
    readonly countryCode?: string;
    readonly agencyName?: string;
    readonly descriptionLanguage?: {
      readonly label: string;
      readonly code?: string;
      readonly scriptCode?: string;
    };
  };
  readonly version: number;
  readonly changedBy: string | null;
  readonly changedAt: string | null;
}

export const EAD_SETTINGS_KEY = ["ead-settings"] as const;
const PATH = "/api/organization/ead-settings";

/** The boxes of the form, by the path the server names a problem with. */
type Field =
  | "agencyCode"
  | "countryCode"
  | "agencyName"
  | "descriptionLanguage.label"
  | "descriptionLanguage.code"
  | "descriptionLanguage.scriptCode";
type Draft = Readonly<Record<Field, string>>;

function draftOf(stored: StoredEadSettings): Draft {
  const s = stored.settings;
  return {
    agencyCode: s.agencyCode ?? "",
    countryCode: s.countryCode ?? "",
    agencyName: s.agencyName ?? "",
    "descriptionLanguage.label": s.descriptionLanguage?.label ?? "",
    "descriptionLanguage.code": s.descriptionLanguage?.code ?? "",
    "descriptionLanguage.scriptCode": s.descriptionLanguage?.scriptCode ?? "",
  };
}

/** The settings as sent: every box as typed (trimmed), so the server says what's wrong with one. */
function bodyOf(draft: Draft) {
  const t = (field: Field): string => draft[field].trim();
  return {
    agencyCode: t("agencyCode"),
    countryCode: t("countryCode"),
    agencyName: t("agencyName"),
    descriptionLanguage: {
      label: t("descriptionLanguage.label"),
      code: t("descriptionLanguage.code"),
      scriptCode: t("descriptionLanguage.scriptCode"),
    },
  };
}

/** The server's problems for one box (`settings.<field>`), as its own sentences. */
function problemsFor(error: unknown, field: Field): readonly string[] {
  if (!(error instanceof ApiError) || error.code !== "invalid") return [];
  return issuesOf(error.body)
    .filter((i) => i.path[0] === "settings" && i.path.slice(1).join(".") === field)
    .map((i) => i.message);
}

/** The day the settings were changed, in words; nothing for a date that can't be read. */
function dayOf(iso: string): string | undefined {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return undefined;
  return when.toLocaleDateString(adminLanguage(), {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function EadSettings() {
  const [savedVersion, setSavedVersion] = useState<number>();
  const read = useQuery({
    queryKey: EAD_SETTINGS_KEY,
    queryFn: () => api<StoredEadSettings>(PATH),
    // The form starts fresh for each version: a background refetch would drop typed edits.
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.ead_settings.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  return (
    <EadSettingsForm
      key={read.data.version}
      stored={read.data}
      justSaved={savedVersion === read.data.version}
      onSaved={setSavedVersion}
    />
  );
}

function EadSettingsForm(props: {
  readonly stored: StoredEadSettings;
  /** The version shown is the one this person just saved (the form is new for each version). */
  readonly justSaved: boolean;
  readonly onSaved: (version: number) => void;
}) {
  const { stored } = props;
  const { me } = useOutletContext<SettingsContext>();
  const queries = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => draftOf(stored));
  const [edited, setEdited] = useState(false);
  const saved = props.justSaved && !edited;
  const set = (field: Field) => (value: string) => {
    setEdited(true);
    setDraft((d) => ({ ...d, [field]: value }));
  };
  const save = useMutation({
    mutationFn: () =>
      // Version 0 has never been changed: the first change says so.
      stored.version === 0
        ? api<StoredEadSettings>(PATH, {
            method: "PUT",
            body: { settings: bodyOf(draft) },
            ifNoneMatch: true,
          })
        : api<StoredEadSettings>(PATH, {
            method: "PUT",
            body: { settings: bodyOf(draft) },
            ifMatch: stored.version,
          }),
    onSuccess: (reply) => {
      props.onSaved(reply.version);
      setEdited(false);
      queries.setQueryData(EAD_SETTINGS_KEY, reply);
    },
  });
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  const reauth = useReauthenticated(
    t("admin.settings.ead_settings.to_change_the_finding_aid_settings"),
  );
  function submit(event: SubmitEvent) {
    event.preventDefault();
    void reauth
      .run(async () => {
        await save.mutateAsync();
      })
      .catch(() => undefined);
  }
  const errors = (field: Field) => problemsFor(save.error, field);
  const day = stored.changedAt === null ? undefined : dayOf(stored.changedAt);
  return (
    <>
      <form className={records.panel} onSubmit={submit} aria-labelledby="ead-settings" noValidate>
        <SettingsTitle id="ead-settings" className={records.sectionTitle}>
          {t("admin.settings.ead_settings.finding_aids_ead")}
        </SettingsTitle>
        <p className={records.meta}>
          {t("admin.settings.ead_settings.for_organization_name_only", {
            organizationName: me.organizationName,
          })}
        </p>
        <p className={records.lead}>
          {t("admin.settings.ead_settings.every_finding_aid_downloaded_as")}
        </p>
        {day === undefined ? null : (
          <p className={records.meta}>
            {t("admin.settings.ead_settings.last_changed_on_day", { day })}
          </p>
        )}
        <div className={records.grid}>
          <TextInput
            label={t("admin.settings.ead_settings.agency_code")}
            value={draft.agencyCode}
            onChange={set("agencyCode")}
            maxLength={40}
            errors={errors("agencyCode")}
            help={t("admin.settings.ead_settings.your_organization_s_iso_15511")}
          />
          <TextInput
            label={t("admin.settings.ead_settings.country_code")}
            value={draft.countryCode}
            onChange={set("countryCode")}
            maxLength={10}
            errors={errors("countryCode")}
            help={t("admin.settings.ead_settings.two_capital_letters_iso_3166")}
          />
          <TextInput
            label={t("admin.settings.ead_settings.organization_s_name_in_finding")}
            value={draft.agencyName}
            onChange={set("agencyName")}
            maxLength={200}
            errors={errors("agencyName")}
            help={t("admin.settings.ead_settings.the_name_of_the_organization")}
          />
        </div>
        <fieldset className={records.fieldset}>
          <legend className={records.legend}>
            {t("admin.settings.ead_settings.language_of_your_descriptions")}
          </legend>
          <p className={records.meta}>
            {t("admin.settings.ead_settings.the_language_the_finding_aids")}
          </p>
          <div className={records.grid}>
            <TextInput
              label={t("admin.settings.ead_settings.language")}
              value={draft["descriptionLanguage.label"]}
              onChange={set("descriptionLanguage.label")}
              maxLength={200}
              errors={errors("descriptionLanguage.label")}
              help={t("admin.settings.ead_settings.in_words_such_as_english")}
            />
            <TextInput
              label={t("admin.settings.ead_settings.language_code")}
              value={draft["descriptionLanguage.code"]}
              onChange={set("descriptionLanguage.code")}
              maxLength={10}
              errors={errors("descriptionLanguage.code")}
              help={t("admin.settings.ead_settings.three_lowercase_letters_iso_639")}
            />
            <TextInput
              label={t("admin.settings.ead_settings.script_code")}
              value={draft["descriptionLanguage.scriptCode"]}
              onChange={set("descriptionLanguage.scriptCode")}
              maxLength={10}
              errors={errors("descriptionLanguage.scriptCode")}
              help={t("admin.settings.ead_settings.four_letters_the_first_a")}
            />
          </div>
        </fieldset>
        {conflict ? (
          <div role="alert">
            <Note tone="amber">
              {t("admin.settings.ead_settings.someone_else_changed_these_settings")}{" "}
              <Button
                variant="link"
                onPress={() => {
                  void queries.invalidateQueries({ queryKey: EAD_SETTINGS_KEY });
                }}
              >
                {t("admin.settings.ead_settings.load_their_version")}
              </Button>
            </Note>
          </div>
        ) : (
          <Problems error={save.error} />
        )}
        <div aria-live="polite">
          {saved ? (
            <Note tone="green">
              {t("admin.settings.ead_settings.saved_finding_aids_downloaded_from")}
            </Note>
          ) : null}
        </div>
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("admin.settings.ead_settings.save_finding_aid_settings")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}
