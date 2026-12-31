/**
 * Settings › Templates (T-048a, D-010, D-072, D-076): the templates of the
 * organization the session works in, and an editor for one template's
 * fields.
 *
 * Saving sends the whole template with the version the edit started from
 * (`If-Match`, or `If-None-Match: *` for a new key). The server checks it
 * and may answer that the change needs confirming (fields records use,
 * values that would show at once on published records): the editor lists
 * what it said and sends the same template again with the confirmations
 * only when the person says so. An edit made on an old copy is refused, and
 * the editor offers the latest version instead of overwriting it.
 *
 * Template text (labels, help, keys) is shown as text by React, never as
 * HTML; a key goes into an address only once it matches core's key rule.
 */
import { CardTable } from "../components/CardTable";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useBlocker, useNavigate, useOutletContext, useParams } from "react-router";
import { isSessionEnding, useUnsavedChanges } from "../idle/unsaved";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api } from "../api";
import { t } from "../i18n";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import {
  FIELD_KINDS,
  KIND_LABELS,
  OFFERED_FIELD_KINDS,
  RECORD_KINDS,
  STAFF_ONLY_KINDS,
} from "../records/model";
import { RECORD_TITLE, languageChoices } from "../languageNames";
import records from "../records/Records.module.css";
import type { SettingsContext } from "./Settings";
import { useReauthenticated } from "../people/Reauth";
import { RecordLinks } from "./RecordLinks";
import { ROLE_NAMES } from "../people/types";
import { KeyTaken, Problems, RowButton } from "./Settings";
import {
  KIND_NAMES,
  MAX_SCREENS,
  NO_TRANSLATION,
  SUBFIELD_KINDS,
  TEMPLATE_KEY,
  calculationOf,
  confirmationOf,
  issueLine,
  issuesOf,
  moved,
  newFieldDraft,
  newScreenDraft,
  newTemplateDraft,
  templateDraft,
  templateFromDraft,
  type Confirmation,
  type FieldDraft,
  type ScreenDraft,
  type SubfieldDraft,
  type TemplateDraft,
} from "./templateForm";
import styles from "./Settings.module.css";
import { tx } from "../tx";

interface TemplateReply {
  readonly key: string;
  readonly version: number;
  readonly template: unknown;
}

/** The field key rule (core's `isFieldKey`). */
const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/;

const templatesKey = (organizationId: string) => ["system-templates", organizationId] as const;

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly isDisabled?: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <CheckboxField
      isSelected={props.isSelected}
      isDisabled={props.isDisabled ?? false}
      onChange={props.onChange}
    >
      <CheckboxButton className={styles.check}>
        <span className={styles.box} aria-hidden="true" />
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

function kindsText(kinds: unknown): string {
  if (!Array.isArray(kinds)) return "";
  return (kinds as unknown[])
    .map((k) => (typeof k === "string" ? (KIND_LABELS[k] ?? k) : ""))
    .filter((k) => k !== "")
    .join(", ");
}

/** Settings › Templates: the list. */
export function TemplateList() {
  const { me } = useOutletContext<SettingsContext>();
  const list = useQuery({
    queryKey: templatesKey(me.organizationId),
    queryFn: async () => (await api<{ templates: TemplateReply[] }>("/api/templates")).templates,
  });
  return (
    <section className={records.panel} aria-labelledby="templates-list">
      <div className={records.header}>
        <div>
          <h2 id="templates-list" className={records.sectionTitle}>
            {t("admin.settings.template_editor.templates_of_organization_name", {
              organizationName: me.organizationName,
            })}
          </h2>
          <p className={records.meta}>
            {t("admin.settings.template_editor.a_template_says_which_fields")}
          </p>
        </div>
        <TextLink href="/settings/new-template">
          {"+ "}
          {t("admin.settings.template_editor.new_template")}
        </TextLink>
      </div>
      <StartFromStandard organizationId={me.organizationId} />
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{t("admin.settings.template_editor.loading")}</p>
        ) : (
          <Problems error={list.error} />
        )
      ) : list.data.length === 0 ? (
        <p className={records.meta}>
          {t("admin.settings.template_editor.this_organization_has_no_templates")}
        </p>
      ) : (
        <div className={records.tableWrap}>
          <CardTable className={records.table}>
            <thead>
              <tr>
                <th scope="col">{t("admin.settings.template_editor.template")}</th>
                <th scope="col">{t("admin.settings.template_editor.for")}</th>
                <th scope="col">{t("admin.settings.template_editor.fields")}</th>
                <th scope="col">{t("admin.settings.template_editor.version")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((t) => {
                const template = (t.template ?? {}) as {
                  label?: unknown;
                  appliesTo?: unknown;
                  fields?: unknown;
                };
                const label = typeof template.label === "string" ? template.label : t.key;
                return (
                  <tr key={t.key}>
                    <td>
                      {TEMPLATE_KEY.test(t.key) ? (
                        <TextLink href={`/settings/templates/${t.key}`}>{label}</TextLink>
                      ) : (
                        label
                      )}
                      <div className={styles.muted}>{t.key}</div>
                    </td>
                    <td>{kindsText(template.appliesTo)}</td>
                    <td>{Array.isArray(template.fields) ? template.fields.length : 0}</td>
                    <td>{t.version}</td>
                  </tr>
                );
              })}
            </tbody>
          </CardTable>
        </div>
      )}
    </section>
  );
}

interface PresetReply {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly fields: number;
}

/**
 * Start a template from a built-in standard (T-137b, D-292): DACS, ISAD(G),
 * RAD, Spectrum or Dublin Core, copied under a new key with the standard's
 * Dublin Core mapping saved beside it. The server checks everything.
 */
export function StartFromStandard(props: { readonly organizationId: string }) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const presets = useQuery({
    queryKey: ["template-presets"],
    queryFn: async () => (await api<{ presets: PresetReply[] }>("/api/template-presets")).presets,
    staleTime: Infinity,
  });
  const [preset, setPreset] = useState("");
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const reauth = useReauthenticated(t("admin.settings.template_editor.for_changes_to_templates"));
  const make = useMutation({
    mutationFn: () =>
      api<TemplateReply>(`/api/template-presets/${preset}`, {
        method: "POST",
        body: { key: key.trim(), ...(label.trim() === "" ? {} : { label: label.trim() }) },
      }),
    onSuccess: async (reply) => {
      await queries.invalidateQueries({ queryKey: templatesKey(props.organizationId) });
      await queries.invalidateQueries({ queryKey: ["templates", props.organizationId] });
      await queries.invalidateQueries({ queryKey: ["dublin-core-status", props.organizationId] });
      await navigate(`/settings/templates/${reply.key}`);
    },
  });
  const chosen = presets.data?.find((p) => p.key === preset);
  const keyProblem =
    key !== "" && !TEMPLATE_KEY.test(key.trim())
      ? t("admin.settings.template_editor.use_1_to_64_lower_case")
      : undefined;
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (make.isPending || preset === "" || !TEMPLATE_KEY.test(key.trim())) return;
    void reauth
      .run(async () => {
        await make.mutateAsync();
      })
      .catch(() => undefined);
  }
  if (presets.data === undefined) {
    return presets.error === null ? null : <Problems error={presets.error} />;
  }
  return (
    <form className={records.fieldset} aria-labelledby="start-from-standard" onSubmit={submit}>
      <h3 id="start-from-standard" className={records.legend}>
        {t("admin.settings.template_editor.start_from_a_standard")}
      </h3>
      <p className={records.meta}>{t("admin.settings.template_editor.a_new_template_with_a")}</p>
      <div className={records.grid}>
        <Choice
          label={t("admin.settings.template_editor.standard")}
          value={preset}
          options={presets.data.map((p) => ({ id: p.key, label: p.label }))}
          onChange={(v) => {
            setPreset(v);
            // The key follows the standard until the person types their own (S-2022).
            if ((key === "" || key === preset) && v !== "") setKey(v);
          }}
          placeholder={t("admin.settings.template_editor.choose_a_standard")}
          isRequired
          isDisabled={make.isPending}
          {...(chosen === undefined
            ? {}
            : {
                help: t("admin.settings.template_editor.description_fields_fields", {
                  description: chosen.description,
                  fields: chosen.fields,
                }),
              })}
        />
        <TextInput
          label={t("admin.settings.template_editor.key")}
          value={key}
          onChange={setKey}
          isRequired
          maxLength={64}
          isReadOnly={make.isPending}
          help={t("admin.settings.template_editor.records_name_their_template_by")}
          errors={keyProblem === undefined ? undefined : [keyProblem]}
        />
        <TextInput
          label={t("admin.settings.template_editor.name")}
          value={label}
          onChange={setLabel}
          maxLength={200}
          isReadOnly={make.isPending}
          help={t("admin.settings.template_editor.optional_the_standard_s_name")}
        />
      </div>
      {reauth.form}
      <Problems error={make.error} />
      <div>
        <Button type="submit" isDisabled={make.isPending || preset === ""}>
          {make.isPending
            ? t("admin.settings.template_editor.making_the_template")
            : t("admin.settings.template_editor.make_the_template")}
        </Button>
      </div>
    </form>
  );
}

/** Settings › Templates › one template (or a new one). */
export function TemplateScreen(props: { readonly isNew?: boolean }) {
  const { me } = useOutletContext<SettingsContext>();
  const { key = "" } = useParams();
  const known = props.isNew !== true && TEMPLATE_KEY.test(key);
  const [savedVersion, setSavedVersion] = useState<number>();
  const read = useQuery({
    queryKey: ["system-template", me.organizationId, key],
    queryFn: () => api<TemplateReply>(`/api/templates/${key}`),
    enabled: known,
    // The form starts fresh for each version: a background refetch would drop typed edits.
    refetchOnReconnect: false,
  });
  if (props.isNew === true) {
    return <TemplateForm key="new" organizationId={me.organizationId} />;
  }
  const missing = !known || (read.error instanceof ApiError && read.error.status === 404);
  if (missing) {
    return (
      <Note tone="amber">
        {tx("admin.settings.template_editor.there_is_no_template_with_that", {
          organizationName: me.organizationName,
          link: (
            <TextLink href="/settings/templates">
              {t("admin.settings.template_editor.back_to_the_templates")}
            </TextLink>
          ),
        })}
      </Note>
    );
  }
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.template_editor.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  return (
    <TemplateForm
      key={`${read.data.key}-${String(read.data.version)}`}
      organizationId={me.organizationId}
      stored={read.data}
      justSaved={savedVersion === read.data.version}
      onSaved={setSavedVersion}
    />
  );
}

function TemplateForm(props: {
  readonly organizationId: string;
  readonly stored?: TemplateReply;
  /** The version shown is the one this person just saved (the form is new for each version). */
  readonly justSaved?: boolean;
  readonly onSaved?: (version: number) => void;
}) {
  const { stored, organizationId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [newKey, setNewKey] = useState("");
  const [draft, setDraft] = useState<TemplateDraft>(() =>
    stored === undefined ? newTemplateDraft(organizationId) : templateDraft(stored.template),
  );
  const [asked, setAsked] = useState<Confirmation>();
  // Each answer that asks again shows the panel anew, so focus goes to what it now says (S-103a).
  const [asks, setAsks] = useState(0);
  const [edited, setEdited] = useState(false);
  const saved = props.justSaved === true && !edited;
  const key = stored?.key ?? newKey.trim();
  const leaving = useRef(false);
  // After a save the form is made anew for the new version, which drops the
  // focus: it goes to the "Saved." note, so the note is read out (S-103b).
  const savedNote = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (saved) savedNote.current?.focus();
  }, [saved]);

  // Leaving with unsaved changes: ask in the app; the browser asks on reload.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      edited &&
      !leaving.current &&
      !isSessionEnding() &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  // The idle warning says these changes will be lost (T-062, D-098).
  useUnsavedChanges(edited);
  useEffect(() => {
    if (!edited) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [edited]);

  const save = useMutation({
    mutationFn: (confirmation: Confirmation | undefined) =>
      api<TemplateReply>(`/api/templates/${key}`, {
        method: "PUT",
        body: {
          template: templateFromDraft(draft),
          ...(confirmation === undefined
            ? {}
            : {
                confirm: confirmation.confirm,
                ...(confirmation.publishedRecords === 0
                  ? {}
                  : confirmation.counted === true
                    ? { confirmPublishedCount: confirmation.publishedRecords }
                    : { confirmPublished: true }),
              }),
        },
        ...(stored === undefined ? { ifNoneMatch: true } : { ifMatch: stored.version }),
      }),
    onSuccess: async (reply) => {
      setAsked(undefined);
      // The record editor's copy of the templates is out of date too.
      await queries.invalidateQueries({ queryKey: templatesKey(organizationId) });
      await queries.invalidateQueries({ queryKey: ["templates", organizationId] });
      // So does the record editor's check of the template's Dublin Core mapping.
      await queries.invalidateQueries({ queryKey: ["dublin-core-status", organizationId] });
      // The save takes the entries of fields that went out of the mapping (S-1660).
      await queries.invalidateQueries({ queryKey: ["dublin-core", organizationId, reply.key] });
      props.onSaved?.(reply.version);
      queries.setQueryData(["system-template", organizationId, reply.key], reply);
      if (stored === undefined) {
        leaving.current = true;
        await navigate(`/settings/templates/${reply.key}`, { replace: true });
      }
    },
    onError: (error, sent) => {
      if (!(error instanceof ApiError && error.code === "confirmation_required")) return;
      const next = confirmationOf(issuesOf(error.body));
      // The server asks one thing at a time (published records first, then
      // changes records use): what the person already confirmed stays
      // confirmed. A new list of changes replaces the old one (the server
      // wants exactly that set).
      setAsks((n) => n + 1);
      setAsked(
        sent === undefined
          ? next
          : {
              confirm: next.confirm.length > 0 ? next.confirm : sent.confirm,
              messages: next.confirm.length > 0 ? next.messages : sent.messages,
              publishedRecords:
                next.publishedRecords > 0 ? next.publishedRecords : sent.publishedRecords,
              counted: (next.publishedRecords > 0 ? next.counted : sent.counted) === true,
              ...((next.publishedRecords > 0 ? next.publishedIds : sent.publishedIds) === undefined
                ? {}
                : {
                    publishedIds:
                      (next.publishedRecords > 0 ? next.publishedIds : sent.publishedIds) ?? [],
                  }),
            },
      );
    },
  });

  // Saving needs a recent sign-in (S-060a): the server asks for the password
  // and a code again, and the save runs again once they're entered.
  const reauth = useReauthenticated(t("admin.settings.template_editor.for_changes_to_templates"));
  // Each change to the draft starts a new generation: a save asked for an
  // earlier one (waiting for the password form, or answered by it after the
  // change) is dropped, never sent with the new draft (S-060a review).
  const generation = useRef(0);
  function send(confirmation: Confirmation | undefined) {
    const asked = generation.current;
    void reauth
      .run(async () => {
        if (generation.current !== asked) return;
        await save.mutateAsync(confirmation);
      })
      .catch(() => undefined);
  }

  const error = save.error;
  const conflict = error instanceof ApiError && error.status === 412;
  const confirming = error instanceof ApiError && error.code === "confirmation_required";
  const keyProblem =
    stored === undefined && newKey !== "" && !TEMPLATE_KEY.test(newKey.trim())
      ? t("admin.settings.template_editor.use_1_to_64_lower_case")
      : undefined;

  function change(next: Partial<TemplateDraft>) {
    // While a save is on its way the form stays as sent (S-103a): what the
    // server then asks to confirm, or saves, is what the person sees here.
    if (save.isPending) return;
    setEdited(true);
    setAsked(undefined);
    // A save waiting for the password form was for the draft as it was.
    generation.current += 1;
    reauth.cancel();
    if (save.error !== null) save.reset();
    setDraft((d) => ({ ...d, ...next }));
  }
  function changeField(index: number, next: Partial<FieldDraft>) {
    const uid = draft.fields[index]?.uid;
    // A field made required joins every screen, and stays there if made optional again.
    const screens =
      next.required === true && uid !== undefined
        ? draft.screens.map((sc) =>
            sc.fieldUids.includes(uid) ? sc : { ...sc, fieldUids: [...sc.fieldUids, uid] },
          )
        : draft.screens;
    change({
      fields: draft.fields.map((f, i) => (i === index ? { ...f, ...next } : f)),
      screens,
    });
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!TEMPLATE_KEY.test(key)) return;
    send(undefined);
  }

  const lines =
    error instanceof ApiError && error.code === "invalid"
      ? issuesOf(error.body).map((i) => issueLine(i, draft.fields, draft.screens))
      : [];

  return (
    <>
      <form
        className={records.layout}
        onSubmit={submit}
        aria-label={t("admin.settings.template_editor.template")}
        aria-busy={save.isPending}
      >
        <div className={records.panel}>
          <div>
            <BackLink href="/settings/templates">
              {t("admin.settings.template_editor.back_to_the_templates")}
            </BackLink>
            <h2 className={records.sectionTitle}>
              {stored === undefined
                ? t("admin.settings.template_editor.new_template")
                : draft.label || stored.key}
            </h2>
            {stored === undefined ? null : (
              <p className={records.meta}>
                {t("admin.settings.template_editor.key_key_version_version", {
                  key: stored.key,
                  version: stored.version,
                })}
                {TEMPLATE_KEY.test(stored.key) ? (
                  <>
                    {" · "}
                    <TextLink href={`/settings/templates/${stored.key}/dublin-core`}>
                      {t("admin.settings.template_editor.dublin_core_mapping")}
                    </TextLink>
                    {" · "}
                    <TextLink href={`/settings/templates/${stored.key}/omeka-details`}>
                      {t("admin.settings.template_editor.omeka_details_in_staff_notes")}
                    </TextLink>
                    {" · "}
                    <TextLink href={`/settings/templates/${stored.key}/starter-links`}>
                      {t("admin.settings.template_editor.starter_link_fields")}
                    </TextLink>
                  </>
                ) : null}
              </p>
            )}
          </div>
          <div className={records.grid}>
            {stored === undefined ? (
              <TextInput
                label={t("admin.settings.template_editor.key")}
                value={newKey}
                onChange={(v) => {
                  if (save.isPending) return;
                  setNewKey(v);
                  change({});
                }}
                isRequired
                maxLength={64}
                isReadOnly={save.isPending}
                help={t("admin.settings.template_editor.records_name_their_template_by")}
                errors={keyProblem === undefined ? undefined : [keyProblem]}
              />
            ) : null}
            <TextInput
              label={t("admin.settings.template_editor.name")}
              value={draft.label}
              onChange={(v) => {
                change({ label: v });
              }}
              isRequired
              maxLength={200}
              isReadOnly={save.isPending}
            />
            <TextInput
              className={records.wide}
              label={t("admin.settings.template_editor.description")}
              value={draft.description}
              onChange={(v) => {
                change({ description: v });
              }}
              multiline
              help={t("admin.settings.template_editor.optional_shown_to_staff_choosing")}
              isReadOnly={save.isPending}
            />
          </div>
          <fieldset className={records.fieldset}>
            <legend className={records.legend}>
              {t("admin.settings.template_editor.used_for")}
            </legend>
            <div className={styles.checks}>
              {RECORD_KINDS.map((kind) => (
                <Check
                  key={kind}
                  label={KIND_LABELS[kind] ?? kind}
                  isSelected={draft.appliesTo.includes(kind)}
                  onChange={(on) => {
                    change({
                      appliesTo: on
                        ? [...draft.appliesTo, kind]
                        : draft.appliesTo.filter((k) => k !== kind),
                    });
                  }}
                />
              ))}
            </div>
          </fieldset>

          <h3 className={records.sectionTitle}>{t("admin.settings.template_editor.fields")}</h3>
          {draft.fields.length === 0 ? (
            <p className={records.meta}>{t("admin.settings.template_editor.no_fields_yet")}</p>
          ) : (
            <ol
              className={styles.fieldList}
              aria-label={t("admin.settings.template_editor.fields")}
            >
              {draft.fields.map((field, index) => (
                <li key={field.uid}>
                  <FieldCard
                    field={field}
                    index={index}
                    count={draft.fields.length}
                    others={draft.fields.filter((_, i) => i !== index)}
                    onChange={(next) => {
                      changeField(index, next);
                    }}
                    onMove={(step) => {
                      change({ fields: moved(draft.fields, index, step) });
                    }}
                    onRemove={() => {
                      change({ fields: draft.fields.filter((_, i) => i !== index) });
                    }}
                  />
                </li>
              ))}
            </ol>
          )}
          <div>
            <Button
              variant="secondary"
              onPress={() => {
                change({ fields: [...draft.fields, newFieldDraft()] });
              }}
            >
              {"+ "}
              {t("admin.settings.template_editor.add_a_field")}
            </Button>
          </div>

          <ScreensEditor
            organizationId={organizationId}
            fields={draft.fields}
            screens={draft.screens}
            onChange={(screens) => {
              change({ screens });
            }}
          />
        </div>

        <div className={records.panel}>
          <h2 className={records.sectionTitle}>{t("admin.settings.template_editor.save")}</h2>
          <p className={records.meta}>
            {t("admin.settings.template_editor.the_server_checks_the_template")}
          </p>
          {conflict && stored === undefined ? (
            <KeyTaken />
          ) : conflict ? (
            <div role="alert">
              <Note tone="amber">
                {t("admin.settings.template_editor.someone_else_saved_this_template")}{" "}
                <Button
                  variant="link"
                  onPress={() => {
                    void queries.invalidateQueries({
                      queryKey: ["system-template", organizationId, key],
                    });
                  }}
                >
                  {t("admin.settings.template_editor.load_the_latest_version")}
                </Button>
              </Note>
            </div>
          ) : lines.length > 0 ? (
            <div role="alert">
              <Note tone="amber">
                {t("admin.settings.template_editor.the_template_wasn_t_saved")}
                <ul className={records.issues}>
                  {lines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </Note>
            </div>
          ) : confirming ? null : (
            <Problems error={error} />
          )}
          {saved ? (
            <div ref={savedNote} tabIndex={-1} role="status">
              <Note tone="green">{t("admin.settings.template_editor.saved")}</Note>
            </div>
          ) : null}
          <ConfirmPanel
            isOpen={blocker.state === "blocked"}
            title={t("admin.settings.template_editor.leave_without_saving")}
            confirmLabel={t("admin.settings.template_editor.leave_and_discard_my_changes")}
            cancelLabel={t("admin.settings.template_editor.stay_on_this_template")}
            danger
            onCancel={() => {
              blocker.reset?.();
            }}
            onConfirm={() => {
              blocker.proceed?.();
            }}
          >
            <p>{t("admin.settings.template_editor.you_have_changes_to_this")}</p>
          </ConfirmPanel>
          <ConfirmPanel
            key={asks}
            isOpen={asked !== undefined}
            title={t("admin.settings.template_editor.confirm_these_changes")}
            confirmLabel={t("admin.settings.template_editor.save_with_these_changes")}
            busy={save.isPending}
            onConfirm={() => {
              send(asked);
            }}
            onCancel={() => {
              setAsked(undefined);
              save.reset();
            }}
          >
            <ul>
              {(asked?.messages ?? []).map((m, i) => (
                <li key={i}>{m}</li>
              ))}
              {asked !== undefined && asked.publishedRecords > 0 ? (
                <li>
                  {t("admin.settings.template_editor.this_change_shows_values_at_once", {
                    publishedRecords: asked.publishedRecords,
                  })}
                  {asked.counted === true
                    ? t("admin.settings.identifier_types.that_is_too_many_to")
                    : null}
                  <RecordLinks
                    ids={asked.publishedIds ?? []}
                    label={t("admin.settings.template_editor.show_these_records")}
                  />
                </li>
              ) : null}
            </ul>
          </ConfirmPanel>
          <div className={records.actions}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={save.isPending || !TEMPLATE_KEY.test(key)}
            >
              {stored === undefined
                ? t("admin.settings.template_editor.create_template")
                : t("admin.settings.template_editor.save_template")}
            </Button>
          </div>
        </div>
      </form>
      {/* Outside the editor's form: a form can't hold another (S-060a). */}
      {reauth.form}
    </>
  );
}

function FieldCard(props: {
  readonly field: FieldDraft;
  readonly index: number;
  readonly count: number;
  /** The template's other fields, for the smart rules (T-194b). */
  readonly others: readonly FieldDraft[];
  readonly onChange: (next: Partial<FieldDraft>) => void;
  readonly onMove: (step: -1 | 1) => void;
  readonly onRemove: () => void;
}) {
  const { field, index, count, onChange } = props;
  const name =
    field.label.trim() ||
    field.key ||
    t("admin.settings.template_editor.field_index", { index: index + 1 });
  // Money, email and phone are staff only unless the field opts in (S-296, D-463).
  const locked = STAFF_ONLY_KINDS.has(field.kind) && !field.publicOptIn;
  // A translation takes its kind, who sees it and its rules from its original (S-468).
  const translated = field.translationOf.field !== "";
  const keyProblem =
    field.isNew && field.key !== "" && !FIELD_KEY.test(field.key.trim())
      ? t("admin.settings.template_editor.use_1_to_64_lower_case_2")
      : undefined;
  return (
    <section className={styles.fieldCard} aria-label={name}>
      <div className={styles.fieldHead}>
        <span className={styles.fieldName}>{name}</span>
        <div className={records.actions}>
          <RowButton
            label={t("admin.settings.template_editor.move_up_name", { name })}
            isDisabled={index === 0}
            onPress={() => {
              props.onMove(-1);
            }}
          >
            {t("admin.settings.template_editor.move_up")}
          </RowButton>
          <RowButton
            label={t("admin.settings.template_editor.move_down_name", { name })}
            isDisabled={index === count - 1}
            onPress={() => {
              props.onMove(1);
            }}
          >
            {t("admin.settings.template_editor.move_down")}
          </RowButton>
          <RowButton
            label={t("admin.settings.template_editor.remove_name", { name })}
            onPress={props.onRemove}
          >
            {t("admin.settings.template_editor.remove")}
          </RowButton>
        </div>
      </div>
      <div className={records.grid}>
        <TextInput
          label={t("admin.settings.template_editor.key")}
          value={field.key}
          onChange={(v) => {
            onChange({ key: v });
          }}
          isReadOnly={!field.isNew}
          isRequired
          maxLength={64}
          help={
            field.isNew
              ? t("admin.settings.template_editor.records_store_the_value_under")
              : t("admin.settings.template_editor.records_store_the_value_under_2")
          }
          errors={keyProblem === undefined ? undefined : [keyProblem]}
        />
        <TextInput
          label={t("admin.settings.template_editor.label")}
          value={field.label}
          onChange={(v) => {
            onChange({ label: v });
          }}
          isRequired
          maxLength={200}
        />
        {translated ? null : (
          <>
            <Choice
              label={t("admin.settings.template_editor.kind")}
              value={field.kind}
              options={FIELD_KINDS.filter(
                (k) => k === field.kind || OFFERED_FIELD_KINDS.includes(k),
              ).map((k) => ({ id: k, label: KIND_NAMES[k] }))}
              onChange={(v) => {
                const kind = FIELD_KINDS.find((k) => k === v);
                // Money, email and phone start staff only (D-335; S-296, D-463).
                if (kind !== undefined) {
                  onChange(
                    STAFF_ONLY_KINDS.has(kind)
                      ? { kind, visibility: "staff", publicOptIn: false }
                      : { kind },
                  );
                }
              }}
            />
            <Choice
              label={t("admin.settings.template_editor.who_sees_it")}
              value={locked ? "staff" : field.visibility}
              isDisabled={locked}
              help={locked ? t("templates.public_opt_in.locked") : undefined}
              options={[
                { id: "staff", label: t("admin.settings.template_editor.staff_only") },
                { id: "public", label: t("admin.settings.template_editor.public_once_published") },
              ]}
              onChange={(v) => {
                onChange({ visibility: v === "public" ? "public" : "staff" });
              }}
            />
          </>
        )}
        <TextInput
          className={records.wide}
          label={t("admin.settings.template_editor.help")}
          value={field.help}
          onChange={(v) => {
            onChange({ help: v });
          }}
          multiline
          help={t("admin.settings.template_editor.optional_shown_beside_the_field")}
        />
      </div>
      {translated ? null : (
        <div className={styles.checks}>
          <Check
            label={t("admin.settings.template_editor.required")}
            isSelected={field.required}
            onChange={(v) => {
              onChange({ required: v });
            }}
          />
          <Check
            label={t("admin.settings.template_editor.can_repeat")}
            isSelected={field.repeatable}
            onChange={(v) => {
              onChange({ repeatable: v });
            }}
          />
          <Check
            label={t("admin.settings.template_editor.passed_down_to_lower_levels")}
            isSelected={field.inherited}
            onChange={(v) => {
              onChange({ inherited: v });
            }}
          />
        </div>
      )}
      {field.kind === "text" || field.kind === "long_text" ? (
        <TextInput
          label={t("admin.settings.template_editor.longest_value_allowed_characters")}
          value={field.maxLength}
          onChange={(v) => {
            onChange({ maxLength: v });
          }}
          help={t("admin.settings.template_editor.optional_leave_empty_for_the")}
        />
      ) : null}
      {field.kind === "number" ? (
        <div className={records.grid}>
          <TextInput
            label={t("admin.settings.template_editor.smallest_value_allowed")}
            value={field.min}
            onChange={(v) => {
              onChange({ min: v });
            }}
            help={t("admin.settings.template_editor.optional")}
          />
          <TextInput
            label={t("admin.settings.template_editor.largest_value_allowed")}
            value={field.max}
            onChange={(v) => {
              onChange({ max: v });
            }}
            help={t("admin.settings.template_editor.optional")}
          />
        </div>
      ) : null}
      {field.kind === "date" ||
      field.kind === "number" ||
      field.kind === "measurement" ||
      field.kind === "duration" ? (
        <div className={styles.checks}>
          <Check
            label={t("admin.settings.template_editor.offer_as_a_sort_on")}
            isSelected={field.sortable}
            isDisabled={field.visibility !== "public"}
            onChange={(v) => {
              onChange({ sortable: v });
            }}
          />
          <p className={records.meta}>
            {field.visibility === "public"
              ? field.kind === "date"
                ? t("admin.settings.template_editor.visitors_can_sort_search_results")
                : t("admin.settings.template_editor.visitors_can_sort_search_results_2")
              : t("admin.settings.template_editor.only_a_public_field_can")}
          </p>
        </div>
      ) : null}
      {STAFF_ONLY_KINDS.has(field.kind) ? (
        <div className={styles.checks}>
          <Check
            label={t("templates.public_opt_in.label")}
            isSelected={field.publicOptIn}
            onChange={(v) => {
              onChange(v ? { publicOptIn: true } : { publicOptIn: false, visibility: "staff" });
            }}
          />
          <p className={records.meta}>
            {field.publicOptIn ? t("templates.public_opt_in.on") : t("templates.public_opt_in.off")}
          </p>
        </div>
      ) : null}
      {field.kind === "list" ? <OptionsEditor field={field} onChange={onChange} /> : null}
      {field.kind === "group" ? <SubfieldsEditor field={field} onChange={onChange} /> : null}
      {field.kind === "text" || field.kind === "long_text" ? (
        <TranslationEditor field={field} others={props.others} onChange={onChange} />
      ) : null}
      {translated ? null : (
        <SmartRulesEditor field={field} others={props.others} onChange={onChange} />
      )}
    </section>
  );
}

/**
 * "This field translates" in a text field's card (S-468, D-792): the title,
 * or another one-value text field, in a language. Everything else follows the
 * original; the server checks it when the template is saved.
 */
function TranslationEditor(props: {
  readonly field: FieldDraft;
  readonly others: readonly FieldDraft[];
  readonly onChange: (next: Partial<FieldDraft>) => void;
}) {
  const { field, others, onChange } = props;
  const { field: of, language } = field.translationOf;
  const key = field.key.trim();
  // A field others translate can't itself be a translation.
  if (key !== "" && others.some((o) => o.translationOf.field === key)) return null;
  const originals = others.filter(
    (o) =>
      o.key.trim() !== "" &&
      (o.kind === "text" || o.kind === "long_text") &&
      !o.repeatable &&
      o.calculate.kind === "" &&
      o.translationOf.field === "",
  );
  const known = of === "" || of === RECORD_TITLE || originals.some((o) => o.key.trim() === of);
  return (
    <div className={records.grid}>
      <Choice
        label={t("admin.settings.translated_field.this_field_translates")}
        value={of}
        options={[
          { id: "", label: t("admin.settings.translated_field.nothing") },
          { id: RECORD_TITLE, label: t("admin.settings.translated_field.the_title") },
          ...originals.map((o) => ({ id: o.key.trim(), label: o.label.trim() || o.key })),
          ...(known ? [] : [{ id: of, label: of }]),
        ]}
        help={
          of === ""
            ? t("admin.settings.translated_field.what_it_is_for")
            : t("admin.settings.translated_field.follows_its_original")
        }
        onChange={(v) => {
          onChange({
            translationOf: v === "" ? NO_TRANSLATION : { field: v, language: language || "es" },
          });
        }}
      />
      {of === "" ? null : (
        <Choice
          label={t("admin.settings.translated_field.language")}
          value={language}
          options={languageChoices(language)}
          onChange={(v) => {
            onChange({ translationOf: { field: of, language: v } });
          }}
        />
      )}
    </div>
  );
}

/** The kinds each test reads, and each calculation's target and sources (D-612). */
const COMPARABLE: ReadonlySet<string> = new Set(["text", "list", "number", "yes_no"]);
const ONE_OF: ReadonlySet<string> = new Set(["text", "list"]);
const JOIN_PARTS: ReadonlySet<string> = new Set(["text", "list", "date", "number"]);

/**
 * Smart forms in a field's card (T-194b, D-612): "Show this field" (always,
 * or only while another field passes a test) and "Fills itself" (a total,
 * years or days between two dates, or parts joined). The server checks the
 * rules when the template is saved; the choices here only offer what fits.
 */
function SmartRulesEditor(props: {
  readonly field: FieldDraft;
  readonly others: readonly FieldDraft[];
  readonly onChange: (next: Partial<FieldDraft>) => void;
}) {
  const { field, others, onChange } = props;
  const named = others.filter((o) => o.key.trim() !== "");
  const nameOf = (o: FieldDraft) => o.label.trim() || o.key;
  const rule = field.showWhen;
  const source = named.find((o) => o.key.trim() === rule.field);
  const tests = [
    { id: "filled", label: t("smart.test.filled") },
    { id: "empty", label: t("smart.test.empty") },
    ...(source !== undefined && COMPARABLE.has(source.kind)
      ? [
          { id: "equals", label: t("smart.test.equals") },
          { id: "not_equals", label: t("smart.test.not_equals") },
        ]
      : []),
    ...(source !== undefined && ONE_OF.has(source.kind)
      ? [{ id: "one_of", label: t("smart.test.one_of") }]
      : []),
  ];
  const calc = calculationOf(field);
  const kinds = [
    ...(field.kind === "number"
      ? [
          { id: "sum", label: t("smart.calc.sum") },
          { id: "years_between", label: t("smart.calc.years_between") },
          { id: "days_between", label: t("smart.calc.days_between") },
        ]
      : []),
    ...(field.kind === "text" || field.kind === "long_text"
      ? [{ id: "join", label: t("smart.calc.join") }]
      : []),
  ];
  const plain = named.filter((o) => o.calculate.kind === "" && !o.repeatable);
  const dates = plain.filter((o) => o.kind === "date");
  const sources =
    calc.kind === "sum"
      ? named.filter((o) => o.kind === "number" && o.calculate.kind === "")
      : calc.kind === "join"
        ? plain.filter((o) => JOIN_PARTS.has(o.kind))
        : [];
  // Fields a rule still names that the template no longer has, or no longer
  // fit it: shown by their key, so the person can see and change them (S-2021).
  const gone = (key: string, offered: readonly FieldDraft[]) =>
    key === "" || offered.some((o) => o.key.trim() === key) ? [] : [{ id: key, label: key }];
  const lost =
    calc.kind === "sum" || calc.kind === "join"
      ? calc.fields.filter((key) => !sources.some((o) => o.key.trim() === key))
      : [];
  const setCalc = (next: Partial<FieldDraft["calculate"]>) => {
    onChange({ calculate: { ...calc, ...next } });
  };
  return (
    <div className={records.grid}>
      <Choice
        label={t("smart.show")}
        value={rule.field}
        placeholder={t("smart.show.always")}
        options={[
          { id: "", label: t("smart.show.always") },
          ...named.map((o) => ({
            id: o.key.trim(),
            label: t("smart.show.when", { field: nameOf(o) }),
          })),
          ...gone(rule.field, named).map((o) => ({
            id: o.id,
            label: t("smart.show.when", { field: o.label }),
          })),
        ]}
        onChange={(v) => {
          onChange({ showWhen: { field: v, test: "filled", value: "", values: "" } });
        }}
        help={t("smart.show.help")}
      />
      {rule.field === "" ? null : (
        <Choice
          label={t("smart.test")}
          value={rule.test}
          options={tests}
          onChange={(v) => {
            onChange({ showWhen: { ...rule, test: v } });
          }}
        />
      )}
      {rule.field !== "" && (rule.test === "equals" || rule.test === "not_equals") ? (
        source?.kind === "list" || source?.kind === "yes_no" ? (
          <Choice
            label={t("smart.value")}
            value={rule.value}
            options={
              source.kind === "list"
                ? source.options
                    .filter((o) => o.value.trim() !== "")
                    .map((o) => ({ id: o.value.trim(), label: o.label.trim() || o.value }))
                : [
                    { id: "true", label: t("smart.yes") },
                    { id: "false", label: t("smart.no") },
                  ]
            }
            onChange={(v) => {
              onChange({ showWhen: { ...rule, value: v } });
            }}
          />
        ) : (
          <TextInput
            label={t("smart.value")}
            value={rule.value}
            onChange={(v) => {
              onChange({ showWhen: { ...rule, value: v } });
            }}
            maxLength={500}
          />
        )
      ) : null}
      {rule.field !== "" && rule.test === "one_of" ? (
        <TextInput
          label={t("smart.values")}
          value={rule.values}
          multiline
          onChange={(v) => {
            onChange({ showWhen: { ...rule, values: v } });
          }}
          help={
            source?.kind === "list"
              ? t("smart.values.list_help", {
                  values: source.options.map((o) => o.value.trim()).join(", "),
                })
              : t("smart.values.help")
          }
        />
      ) : null}
      {kinds.length === 0 ? null : (
        <Choice
          label={t("smart.calc")}
          value={calc.kind}
          placeholder={t("smart.calc.none")}
          options={[{ id: "", label: t("smart.calc.none") }, ...kinds]}
          onChange={(v) => {
            onChange({ calculate: { kind: v, fields: [], separator: "" } });
          }}
          help={t("smart.calc.help")}
        />
      )}
      {calc.kind === "years_between" || calc.kind === "days_between" ? (
        <>
          {(["smart.calc.from", "smart.calc.to"] as const).map((label, i) => (
            <Choice
              key={label}
              label={t(label)}
              value={calc.fields[i] ?? ""}
              options={[
                ...dates.map((o) => ({ id: o.key.trim(), label: nameOf(o) })),
                ...gone(calc.fields[i] ?? "", dates),
              ]}
              onChange={(v) => {
                const next = [calc.fields[0] ?? "", calc.fields[1] ?? ""];
                next[i] = v;
                setCalc({ fields: next });
              }}
            />
          ))}
        </>
      ) : null}
      {calc.kind === "sum" || calc.kind === "join" ? (
        <div className={styles.checks} role="group" aria-label={t("smart.calc.fields")}>
          {sources.map((o) => {
            const key = o.key.trim();
            return (
              <Check
                key={o.uid}
                label={nameOf(o)}
                isSelected={calc.fields.includes(key)}
                onChange={(on) => {
                  // In the template's order, so a join reads as the form does.
                  const chosen = new Set(calc.fields);
                  if (on) chosen.add(key);
                  else chosen.delete(key);
                  setCalc({
                    fields: [
                      ...sources.map((x) => x.key.trim()).filter((k) => chosen.has(k)),
                      ...lost,
                    ],
                  });
                }}
              />
            );
          })}
          {lost.map((key) => (
            <Check
              key={`lost-${key}`}
              label={key}
              isSelected
              onChange={() => {
                setCalc({ fields: calc.fields.filter((k) => k !== key) });
              }}
            />
          ))}
        </div>
      ) : null}
      {calc.kind === "join" ? (
        <TextInput
          label={t("smart.calc.separator")}
          value={calc.separator}
          maxLength={10}
          onChange={(v) => {
            setCalc({ separator: v });
          }}
          help={t("smart.calc.separator_help")}
        />
      ) : null}
    </div>
  );
}

function OptionsEditor(props: {
  readonly field: FieldDraft;
  readonly onChange: (next: Partial<FieldDraft>) => void;
}) {
  const { field, onChange } = props;
  const set = (index: number, next: Partial<{ value: string; label: string }>) => {
    onChange({ options: field.options.map((o, i) => (i === index ? { ...o, ...next } : o)) });
  };
  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>{t("admin.settings.template_editor.choices")}</legend>
      {field.options.length === 0 ? (
        <p className={records.meta}>{t("admin.settings.template_editor.no_choices_yet")}</p>
      ) : null}
      {field.options.map((option, index) => (
        <div key={index} className={styles.row}>
          <TextInput
            className={styles.grow}
            label={t("admin.settings.template_editor.choice_index_stored_as", { index: index + 1 })}
            value={option.value}
            onChange={(v) => {
              set(index, { value: v });
            }}
            isRequired
          />
          <TextInput
            className={styles.grow}
            label={t("admin.settings.template_editor.choice_index_shown_as", { index: index + 1 })}
            value={option.label}
            onChange={(v) => {
              set(index, { label: v });
            }}
            isRequired
          />
          <RowButton
            label={t("admin.settings.template_editor.remove_choice_index", { index: index + 1 })}
            onPress={() => {
              onChange({ options: field.options.filter((_, i) => i !== index) });
            }}
          >
            {t("admin.settings.template_editor.remove")}
          </RowButton>
        </div>
      ))}
      <div>
        <Button
          variant="secondary"
          onPress={() => {
            onChange({ options: [...field.options, { value: "", label: "" }] });
          }}
        >
          {"+ "}
          {t("admin.settings.template_editor.add_a_choice")}
        </Button>
      </div>
    </fieldset>
  );
}

/** A group's parts (T-155d): key, label, kind, required, and a list part's choices. */
function SubfieldsEditor(props: {
  readonly field: FieldDraft;
  readonly onChange: (next: Partial<FieldDraft>) => void;
}) {
  const { field, onChange } = props;
  const set = (index: number, next: Partial<SubfieldDraft>) => {
    onChange({
      subfields: field.subfields.map((sub, i) => (i === index ? { ...sub, ...next } : sub)),
    });
  };
  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>
        {t("admin.settings.template_editor.parts_of_the_group")}
      </legend>
      <p className={records.meta}>{t("admin.settings.template_editor.each_value_of_this_field")}</p>
      {field.subfields.length === 0 ? (
        <p className={records.meta}>{t("admin.settings.template_editor.no_parts_yet")}</p>
      ) : null}
      {field.subfields.map((sub, index) => {
        const n = String(index + 1);
        return (
          <div key={index} className={records.fieldset}>
            <div className={styles.row}>
              <TextInput
                className={styles.grow}
                label={t("admin.settings.template_editor.part_n_key", { n })}
                value={sub.key}
                maxLength={64}
                onChange={(v) => {
                  set(index, { key: v });
                }}
                isRequired
              />
              <TextInput
                className={styles.grow}
                label={t("admin.settings.template_editor.part_n_name", { n })}
                value={sub.label}
                maxLength={200}
                onChange={(v) => {
                  set(index, { label: v });
                }}
                isRequired
              />
              <Choice
                label={t("admin.settings.template_editor.part_n_kind", { n })}
                value={sub.kind}
                options={SUBFIELD_KINDS.map((k) => ({ id: k, label: KIND_NAMES[k] }))}
                onChange={(v) => {
                  set(index, { kind: v as SubfieldDraft["kind"] });
                }}
              />
              <Choice
                label={t("admin.settings.template_editor.part_n_required", { n })}
                value={sub.required ? "yes" : "no"}
                options={[
                  { id: "no", label: t("admin.settings.template_editor.optional_2") },
                  { id: "yes", label: t("admin.settings.template_editor.required") },
                ]}
                onChange={(v) => {
                  set(index, { required: v === "yes" });
                }}
              />
              <RowButton
                label={t("admin.settings.template_editor.remove_part_n", { n })}
                onPress={() => {
                  onChange({ subfields: field.subfields.filter((_, i) => i !== index) });
                }}
              >
                {t("admin.settings.template_editor.remove")}
              </RowButton>
            </div>
            {sub.kind === "list" ? (
              <TextInput
                label={t("admin.settings.template_editor.part_n_choices", { n })}
                value={sub.choices}
                multiline
                help={t("admin.settings.template_editor.one_per_line_what_is")}
                onChange={(v) => {
                  set(index, { choices: v });
                }}
              />
            ) : null}
          </div>
        );
      })}
      <div>
        <Button
          variant="secondary"
          onPress={() => {
            onChange({
              subfields: [
                ...field.subfields,
                { key: "", label: "", kind: "text", required: false, choices: "" },
              ],
            });
          }}
        >
          {"+ "}
          {t("admin.settings.template_editor.add_a_part")}
        </Button>
      </div>
    </fieldset>
  );
}

/**
 * Screens for roles (T-155e, D-318): a simpler record form for some roles,
 * listing the fields they see. The roles offered are the built-in ones and
 * the organization's custom roles (when this person may read them), and any
 * a screen already names. A required field stays on every screen.
 */
function ScreensEditor(props: {
  readonly organizationId: string;
  readonly fields: readonly FieldDraft[];
  readonly screens: readonly ScreenDraft[];
  readonly onChange: (screens: readonly ScreenDraft[]) => void;
}) {
  const { fields, screens, onChange } = props;
  const custom = useQuery({
    queryKey: ["custom-roles", props.organizationId] as const,
    queryFn: async () =>
      (await api<{ roles: { key: string; label: string }[] }>("/api/custom-roles")).roles,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const roleNames = new Map<string, string>(Object.entries(ROLE_NAMES));
  for (const role of custom.data ?? []) roleNames.set(role.key, role.label);
  for (const sc of screens)
    for (const role of sc.roles) if (!roleNames.has(role)) roleNames.set(role, role);
  const fieldName = (field: FieldDraft, at: number): string => {
    const name =
      field.label.trim() ||
      field.key.trim() ||
      t("admin.settings.template_editor.field_value", { value: at + 1 });
    return field.required ? t("admin.settings.template_editor.name_required", { name }) : name;
  };
  const set = (index: number, next: Partial<ScreenDraft>) => {
    onChange(screens.map((sc, i) => (i === index ? { ...sc, ...next } : sc)));
  };
  return (
    <>
      <h3 className={records.sectionTitle}>
        {t("admin.settings.template_editor.screens_for_roles")}
      </h3>
      <p className={records.meta}>
        {t("admin.settings.template_editor.a_simpler_record_form_for")}
      </p>
      {screens.length === 0 ? (
        <p className={records.meta}>{t("admin.settings.template_editor.no_screens")}</p>
      ) : null}
      {screens.map((sc, index) => {
        const n = String(index + 1);
        const name = sc.label.trim() || t("admin.settings.template_editor.screen_n", { n });
        return (
          <fieldset key={sc.uid} className={records.fieldset}>
            <legend className={records.legend}>{name}</legend>
            <div className={styles.row}>
              <TextInput
                className={styles.grow}
                label={t("admin.settings.template_editor.screen_n_name", { n })}
                value={sc.label}
                maxLength={200}
                onChange={(v) => {
                  set(index, { label: v });
                }}
                isRequired
              />
              <RowButton
                label={t("admin.settings.template_editor.remove_screen_n", { n })}
                onPress={() => {
                  onChange(screens.filter((_, i) => i !== index));
                }}
              >
                {t("admin.settings.template_editor.remove")}
              </RowButton>
            </div>
            <fieldset className={records.fieldset}>
              <legend className={records.legend}>
                {t("admin.settings.template_editor.roles_using_name", { name })}
              </legend>
              {[...roleNames].map(([role, label]) => {
                const owner = screens.findIndex((other) => other.roles.includes(role));
                return (
                  <Check
                    key={role}
                    label={label}
                    isSelected={sc.roles.includes(role)}
                    // A role already on another screen is chosen there.
                    isDisabled={owner !== -1 && owner !== index}
                    onChange={(on) => {
                      set(index, {
                        roles: on ? [...sc.roles, role] : sc.roles.filter((r) => r !== role),
                      });
                    }}
                  />
                );
              })}
            </fieldset>
            <fieldset className={records.fieldset}>
              <legend className={records.legend}>
                {t("admin.settings.template_editor.fields_on_name", { name })}
              </legend>
              {fields.length === 0 ? (
                <p className={records.meta}>{t("admin.settings.template_editor.no_fields_yet")}</p>
              ) : null}
              {fields.map((field, f) => (
                <Check
                  key={field.uid}
                  label={fieldName(field, f)}
                  isSelected={field.required || sc.fieldUids.includes(field.uid)}
                  isDisabled={field.required}
                  onChange={(on) => {
                    set(index, {
                      fieldUids: on
                        ? [...sc.fieldUids, field.uid]
                        : sc.fieldUids.filter((u) => u !== field.uid),
                    });
                  }}
                />
              ))}
            </fieldset>
          </fieldset>
        );
      })}
      {screens.length < MAX_SCREENS ? (
        <div>
          <Button
            variant="secondary"
            onPress={() => {
              onChange([...screens, newScreenDraft(screens, fields)]);
            }}
          >
            {"+ "}
            {t("admin.settings.template_editor.add_a_screen")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
