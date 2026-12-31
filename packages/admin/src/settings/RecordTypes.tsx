/**
 * Settings › Record types (T-047b2, D-037, D-053): the record types of the
 * organization the session works in, and an editor for one of them.
 *
 * A record type is a name catalogers choose ("Oral history", "Lantern
 * slide") for one of the six kinds of record, with the template a new
 * record of the type starts from. Saving sends the whole type with the
 * version the edit started from (`If-Match: "v<n>"`, or `If-None-Match: *`
 * for a new key). The server checks it (core's rules, against the default
 * template as stored) and answers that a change of kind needs confirming
 * when records of the type are of another kind: the editor shows what it
 * said and sends the same type again with exactly that confirmation only
 * when the person says so. An edit made on an old copy is refused, and the
 * editor offers the latest version instead of overwriting.
 *
 * Type text is shown as text by React, never as HTML; a key goes into an
 * address only once it matches the key rule.
 */
import { CardTable } from "../components/CardTable";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useBlocker, useNavigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isSessionEnding, useUnsavedChanges } from "../idle/unsaved";
import { ApiError, api } from "../api";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { IconPicker } from "../icons/IconPicker";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import { KIND_LABELS, RECORD_KINDS } from "../records/model";
import records from "../records/Records.module.css";
import type { SettingsContext } from "./Settings";
import { Problems } from "./Settings";
import { issuesOf } from "./templateForm";
import styles from "./Settings.module.css";
import { t } from "../i18n";
import { tx } from "../tx";

/** A record type as `GET /api/record-types` lists it. */
export interface ListedRecordType {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly kind: string;
  readonly defaultTemplateKey: string;
  readonly icon?: string;
  readonly version: number;
}

interface ListedTemplate {
  readonly key: string;
  readonly template: { readonly label?: unknown; readonly appliesTo?: unknown };
}

interface Draft {
  readonly label: string;
  readonly description: string;
  readonly icon: string;
  readonly kind: string;
  readonly defaultTemplateKey: string;
}

/** What the server asked to have confirmed: the `{ code, key }` pairs and their messages. */
export interface RecordTypeConfirmation {
  readonly confirm: readonly { readonly code: string; readonly key: string }[];
  readonly messages: readonly string[];
}

/** The key rule (core's `isRecordTypeKey`): lower case letters, digits, hyphens and underscores. */
export const RECORD_TYPE_KEY = /^[a-z][a-z0-9_-]{0,63}$/;

/** The confirmations in a `confirmation_required` answer's issues (`["confirm", code, key]`). */
export function recordTypeConfirmationOf(
  issues: readonly { readonly path: readonly (string | number)[]; readonly message: string }[],
): RecordTypeConfirmation {
  const confirm: { code: string; key: string }[] = [];
  const messages: string[] = [];
  for (const issue of issues) {
    const [first, code, key] = issue.path;
    if (first !== "confirm" || typeof code !== "string" || typeof key !== "string") continue;
    confirm.push({ code, key });
    messages.push(issue.message);
  }
  return { confirm, messages };
}

/** The fields an issue's path names, for the message to go on the field itself. */
const FIELDS = ["key", "label", "description", "icon", "kind", "defaultTemplateKey"] as const;
type FieldName = (typeof FIELDS)[number];

/** The server's issues by field, and those about no one field. */
export function recordTypeIssuesByField(
  issues: readonly { readonly path: readonly (string | number)[]; readonly message: string }[],
): { readonly byField: Readonly<Partial<Record<FieldName, string[]>>>; readonly other: string[] } {
  const byField: Partial<Record<FieldName, string[]>> = {};
  const other: string[] = [];
  for (const issue of issues) {
    // The route names the type `recordType` in a path about the body.
    const path = issue.path[0] === "recordType" ? issue.path.slice(1) : issue.path;
    const field = FIELDS.find((f) => f === path[0]);
    if (field === undefined) other.push(issue.message);
    else (byField[field] ??= []).push(issue.message);
  }
  return { byField, other };
}

const typesKey = (organizationId: string) => ["system-record-types", organizationId] as const;
const templatesKey = (organizationId: string) =>
  ["system-record-type-templates", organizationId] as const;

async function readTypes(): Promise<ListedRecordType[]> {
  return (await api<{ recordTypes: ListedRecordType[] }>("/api/record-types")).recordTypes;
}

function templateLabel(t: ListedTemplate): string {
  return typeof t.template.label === "string" && t.template.label !== "" ? t.template.label : t.key;
}

function appliesTo(t: ListedTemplate, kind: string): boolean {
  return Array.isArray(t.template.appliesTo) && (t.template.appliesTo as unknown[]).includes(kind);
}

/** Settings › Record types: the list. */
export function RecordTypeList() {
  const { me } = useOutletContext<SettingsContext>();
  const list = useQuery({ queryKey: typesKey(me.organizationId), queryFn: readTypes });
  return (
    <section className={records.panel} aria-labelledby="record-types-list">
      <div className={records.header}>
        <div>
          <h2 id="record-types-list" className={records.sectionTitle}>
            {t("admin.settings.record_types.record_types_of_organization_name", {
              organizationName: me.organizationName,
            })}
          </h2>
          <p className={records.meta}>
            {t("admin.settings.record_types.the_names_catalogers_choose_from")}
          </p>
        </div>
        <TextLink href="/settings/new-record-type">
          {"+ "}
          {t("admin.settings.record_types.new_record_type")}
        </TextLink>
      </div>
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{t("admin.settings.record_types.loading")}</p>
        ) : (
          <Problems error={list.error} />
        )
      ) : list.data.length === 0 ? (
        <p className={records.meta}>
          {t("admin.settings.record_types.this_organization_has_no_record")}
        </p>
      ) : (
        <div className={records.tableWrap}>
          <CardTable className={records.table}>
            <thead>
              <tr>
                <th scope="col">{t("admin.settings.record_types.type")}</th>
                <th scope="col">{t("admin.settings.record_types.kind_of_record")}</th>
                <th scope="col">{t("admin.settings.record_types.starts_from_template")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((t) => (
                <tr key={t.key}>
                  <td>
                    {RECORD_TYPE_KEY.test(t.key) ? (
                      <TextLink href={`/settings/record-types/${t.key}`}>
                        {t.label || t.key}
                      </TextLink>
                    ) : (
                      t.label || t.key
                    )}
                    <div className={styles.muted}>{t.key}</div>
                  </td>
                  <td>{KIND_LABELS[t.kind] ?? t.kind}</td>
                  <td>{t.defaultTemplateKey}</td>
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
      )}
    </section>
  );
}

/** Settings › Record types › one type (or a new one). */
export function RecordTypeScreen(props: { readonly isNew?: boolean }) {
  const { me } = useOutletContext<SettingsContext>();
  const { key = "" } = useParams();
  const known = props.isNew !== true && RECORD_TYPE_KEY.test(key);
  const [savedVersion, setSavedVersion] = useState<number>();
  /** The stored type the form was made from, and whether it has unsaved edits (S-2016). */
  const [opened, setOpened] = useState<ListedRecordType>();
  const [edited, setEdited] = useState(false);
  // Types are read as a list (there is no single-type route); the one asked for is picked out.
  const list = useQuery({
    queryKey: typesKey(me.organizationId),
    queryFn: readTypes,
    enabled: known,
    // The form starts fresh for each version: a background refetch would drop typed edits.
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const latest = list.data?.find((t) => t.key === key);
  // As the ID number types' form (S-103c): while it holds unsaved edits and
  // a newer version arrives from elsewhere, it stays on the version it
  // opened with, and says so, rather than drop what was typed.
  const keep =
    latest !== undefined &&
    opened?.key === key &&
    opened.version !== latest.version &&
    edited &&
    savedVersion !== latest.version;
  const stored = keep ? opened : latest;
  // Set while rendering, not in an effect: the form below is made from it at once.
  if (!keep && latest !== undefined && opened !== latest) setOpened(latest);
  if (props.isNew === true) {
    return <TypeForm key="new" organizationId={me.organizationId} onSaved={setSavedVersion} />;
  }
  if (!known || (list.data !== undefined && stored === undefined)) {
    return (
      <Note tone="amber">
        {tx("admin.settings.record_types.there_is_no_record_type_with", {
          organizationName: me.organizationName,
          link: (
            <TextLink href="/settings/record-types">
              {t("admin.settings.record_types.back_to_the_record_types")}
            </TextLink>
          ),
        })}
      </Note>
    );
  }
  if (stored === undefined) {
    return list.error === null ? (
      <p role="status">{t("admin.settings.record_types.loading")}</p>
    ) : (
      <Problems error={list.error} />
    );
  }
  return (
    <>
      {keep ? (
        <div role="alert">
          <Note tone="amber">
            {t("admin.settings.record_types.this_record_type_was_changed")}{" "}
            <Button
              variant="link"
              onPress={() => {
                setEdited(false);
              }}
            >
              {t("admin.settings.record_types.load_the_latest_version_and")}
            </Button>
          </Note>
        </div>
      ) : null}
      <TypeForm
        key={`${key}-${String(stored.version)}`}
        organizationId={me.organizationId}
        stored={stored}
        justSaved={savedVersion === stored.version}
        onSaved={setSavedVersion}
        onEdited={setEdited}
      />
    </>
  );
}

function TypeForm(props: {
  readonly organizationId: string;
  readonly stored?: ListedRecordType;
  /** The version shown is the one this person just saved (the form is new for each version). */
  readonly justSaved?: boolean;
  readonly onSaved?: (version: number) => void;
  /** Told whether the form holds unsaved edits, each time that changes. */
  readonly onEdited?: (edited: boolean) => void;
}) {
  const { stored, organizationId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [newKey, setNewKey] = useState("");
  const [draft, setDraft] = useState<Draft>(() => ({
    label: stored?.label ?? "",
    description: stored?.description ?? "",
    icon: stored?.icon ?? "",
    kind: stored?.kind ?? "object",
    defaultTemplateKey: stored?.defaultTemplateKey ?? "",
  }));
  const [asked, setAsked] = useState<RecordTypeConfirmation>();
  // Each answer that asks again shows the panel anew, so focus goes to what it now says.
  const [asks, setAsks] = useState(0);
  const [edited, setEdited] = useState(false);
  const saved = props.justSaved === true && !edited;
  const { onEdited } = props;
  useEffect(() => {
    onEdited?.(edited);
  }, [edited, onEdited]);
  const key = stored?.key ?? newKey.trim();
  const leaving = useRef(false);
  const sentKey = useRef("");

  const templates = useQuery({
    queryKey: templatesKey(organizationId),
    queryFn: async () => (await api<{ templates: ListedTemplate[] }>("/api/templates")).templates,
  });
  const fitting = (templates.data ?? []).filter((t) => appliesTo(t, draft.kind));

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
    mutationFn: (confirmation: RecordTypeConfirmation | undefined) =>
      api<{ key: string; version: number }>(`/api/record-types/${key}`, {
        method: "PUT",
        body: {
          recordType: {
            label: draft.label,
            ...(draft.description.trim() === "" ? {} : { description: draft.description }),
            ...(draft.icon === "" ? {} : { icon: draft.icon }),
            kind: draft.kind,
            defaultTemplateKey: draft.defaultTemplateKey,
          },
          ...(confirmation === undefined || confirmation.confirm.length === 0
            ? {}
            : { confirm: confirmation.confirm }),
        },
        ...(stored === undefined ? { ifNoneMatch: true } : { ifMatch: stored.version }),
      }),
    onSuccess: async (reply) => {
      setAsked(undefined);
      setEdited(false);
      props.onSaved?.(reply.version);
      await queries.invalidateQueries({ queryKey: typesKey(organizationId) });
      // The record screens' own list of types.
      await queries.invalidateQueries({ queryKey: ["record-types"] });
      if (stored === undefined) {
        leaving.current = true;
        // The key that was sent, never one typed while the request ran.
        await navigate(`/settings/record-types/${sentKey.current}`, { replace: true });
      }
    },
    onError: (error) => {
      if (!(error instanceof ApiError && error.code === "confirmation_required")) {
        // Any other answer ends the confirmation: the error note says what happened.
        setAsked(undefined);
        return;
      }
      const next = recordTypeConfirmationOf(issuesOf(error.body));
      // An answer that asks for nothing this screen can show is a refusal, not a question.
      if (next.confirm.length === 0) {
        setAsked(undefined);
        return;
      }
      setAsks((n) => n + 1);
      setAsked(next);
    },
  });

  const error = save.error;
  const conflict = error instanceof ApiError && error.status === 412;
  const confirming = error instanceof ApiError && error.code === "confirmation_required";
  const keyProblem =
    stored === undefined && newKey !== "" && !RECORD_TYPE_KEY.test(newKey.trim())
      ? t("admin.settings.record_types.use_1_to_64_lower_case")
      : undefined;
  const keyOk = RECORD_TYPE_KEY.test(key);
  const refused =
    error instanceof ApiError && (error.code === "invalid" || error.code === "too_many_records")
      ? recordTypeIssuesByField(issuesOf(error.body))
      : undefined;

  function change(next: Partial<Draft>) {
    // While a save is on its way the form stays as sent: what the server
    // then asks to confirm, or saves, is what the person sees here.
    if (save.isPending) return;
    setEdited(true);
    setAsked(undefined);
    if (save.error !== null) save.reset();
    setDraft((d) => {
      const merged = { ...d, ...next };
      // Another kind: the chosen template stays only if it is for that kind too.
      if (next.kind !== undefined && next.kind !== d.kind) {
        const still = (templates.data ?? []).some(
          (t) => t.key === merged.defaultTemplateKey && appliesTo(t, merged.kind),
        );
        if (!still) return { ...merged, defaultTemplateKey: "" };
      }
      return merged;
    });
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!keyOk || draft.defaultTemplateKey === "") return;
    sentKey.current = key;
    save.mutate(undefined);
  }

  const kindChanged = stored !== undefined && draft.kind !== stored.kind;
  return (
    <form
      className={records.layout}
      onSubmit={submit}
      aria-label={t("admin.settings.record_types.record_type")}
    >
      <div className={records.panel}>
        <div>
          <BackLink href="/settings/record-types">
            {t("admin.settings.record_types.back_to_the_record_types")}
          </BackLink>
          <h2 className={records.sectionTitle}>
            {stored === undefined
              ? t("admin.settings.record_types.new_record_type")
              : draft.label || key}
          </h2>
          {stored === undefined ? null : (
            <p className={records.meta}>{t("admin.settings.record_types.key_key", { key })}</p>
          )}
        </div>
        <div className={records.grid}>
          {stored === undefined ? (
            <TextInput
              label={t("admin.settings.record_types.key")}
              value={newKey}
              isReadOnly={save.isPending}
              onChange={(v) => {
                if (save.isPending) return;
                setNewKey(v);
                change({});
              }}
              isRequired
              maxLength={64}
              help={t("admin.settings.record_types.records_name_their_type_by")}
              errors={keyProblem !== undefined ? [keyProblem] : (refused?.byField.key ?? undefined)}
            />
          ) : null}
          <TextInput
            label={t("admin.settings.record_types.name")}
            isReadOnly={save.isPending}
            value={draft.label}
            onChange={(v) => {
              change({ label: v });
            }}
            isRequired
            maxLength={200}
            help={t("admin.settings.record_types.what_catalogers_see_such_as")}
            errors={refused?.byField.label}
          />
          <TextInput
            label={t("admin.settings.record_types.description")}
            isReadOnly={save.isPending}
            value={draft.description}
            onChange={(v) => {
              change({ description: v });
            }}
            multiline
            maxLength={2000}
            help={t("admin.settings.record_types.optional_help_for_catalogers_choosing")}
            errors={refused?.byField.description}
          />
          <IconPicker
            label={t("admin.settings.record_types.icon")}
            value={draft.icon}
            isDisabled={save.isPending}
            noneMeans={t("admin.settings.record_types.no_icon_chosen_the_type_s")}
            onChange={(icon) => {
              change({ icon });
            }}
          />
          {refused?.byField.icon === undefined ? null : (
            <Note tone="amber">{refused.byField.icon.join(" ")}</Note>
          )}
          <Choice
            label={t("admin.settings.record_types.kind_of_record")}
            value={draft.kind}
            options={RECORD_KINDS.map((k) => ({ id: k, label: KIND_LABELS[k] ?? k }))}
            onChange={(v) => {
              change({ kind: v });
            }}
            isRequired
            isDisabled={save.isPending}
            help={t("admin.settings.record_types.every_record_of_this_type")}
            errors={refused?.byField.kind}
          />
          <Choice
            label={t("admin.settings.record_types.starts_from_template")}
            value={draft.defaultTemplateKey}
            options={fitting.map((t) => ({ id: t.key, label: templateLabel(t) }))}
            onChange={(v) => {
              change({ defaultTemplateKey: v });
            }}
            isRequired
            isDisabled={save.isPending || templates.data === undefined}
            placeholder={
              templates.data === undefined
                ? t("admin.settings.record_types.loading")
                : fitting.length === 0
                  ? t("admin.settings.record_types.no_template_for_this_kind")
                  : t("admin.settings.record_types.choose_a_template")
            }
            help={t("admin.settings.record_types.the_template_a_new_record")}
            errors={refused?.byField.defaultTemplateKey}
          />
        </div>
        {templates.error === null ? null : <Problems error={templates.error} />}
        {templates.data !== undefined && fitting.length === 0 ? (
          <Note tone="amber">
            {tx("admin.settings.record_types.no_template_applies_to_kind_records", {
              kind: (KIND_LABELS[draft.kind] ?? draft.kind).toLowerCase(),
              link: (
                <TextLink href="/settings/templates">
                  {t("admin.settings.record_types.make_one_under_templates")}
                </TextLink>
              ),
            })}
          </Note>
        ) : null}
        {kindChanged ? (
          <Note tone="blue">{t("admin.settings.record_types.records_already_of_this_type")}</Note>
        ) : null}
      </div>

      <div className={records.panel}>
        <h2 className={records.sectionTitle}>{t("admin.settings.record_types.save")}</h2>
        <p className={records.meta}>
          {t("admin.settings.record_types.the_server_checks_the_type")}
        </p>
        {conflict && stored === undefined ? (
          // A new type under a key in use: there is no version of it to load (S-2016).
          <div role="alert">
            <Note tone="amber">{t("admin.settings.record_types.key_taken")}</Note>
          </div>
        ) : conflict ? (
          <div role="alert">
            <Note tone="amber">
              {t("admin.settings.record_types.someone_else_changed_this_record")}{" "}
              <Button
                variant="link"
                onPress={() => {
                  // Asked for: what was typed goes, so the latest isn't held back.
                  setEdited(false);
                  void queries.invalidateQueries({ queryKey: typesKey(organizationId) });
                }}
              >
                {t("admin.settings.record_types.load_the_latest_version")}
              </Button>
            </Note>
          </div>
        ) : refused !== undefined ? (
          <div role="alert">
            <Note tone="amber">
              {refused.other.length === 0 ? (
                t("admin.settings.record_types.the_record_type_wasn_t")
              ) : (
                <>
                  {t("admin.settings.record_types.the_record_type_wasn_t_saved")}
                  <ul className={records.issues}>
                    {refused.other.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
            </Note>
          </div>
        ) : confirming && asked !== undefined ? null : (
          <Problems error={error} />
        )}
        {saved ? (
          <div aria-live="polite">
            <Note tone="green">{t("admin.settings.record_types.saved")}</Note>
          </div>
        ) : null}
        <ConfirmPanel
          isOpen={blocker.state === "blocked"}
          title={t("admin.settings.record_types.leave_without_saving")}
          confirmLabel={t("admin.settings.record_types.leave_and_discard_my_changes")}
          cancelLabel={t("admin.settings.record_types.stay_on_this_record_type")}
          danger
          onCancel={() => {
            blocker.reset?.();
          }}
          onConfirm={() => {
            blocker.proceed?.();
          }}
        >
          <p>{t("admin.settings.record_types.you_have_changes_to_this")}</p>
        </ConfirmPanel>
        <ConfirmPanel
          key={asks}
          isOpen={asked !== undefined}
          title={t("admin.settings.record_types.confirm_this_change")}
          confirmLabel={t("admin.settings.record_types.save_with_this_change")}
          busy={save.isPending}
          danger
          onConfirm={() => {
            save.mutate(asked);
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
          </ul>
        </ConfirmPanel>
        <div className={records.actions}>
          <Button
            type="submit"
            variant="primary"
            isDisabled={save.isPending || !keyOk || draft.defaultTemplateKey === ""}
          >
            {stored === undefined
              ? t("admin.settings.record_types.create_record_type")
              : t("admin.settings.record_types.save_record_type")}
          </Button>
        </div>
      </div>
    </form>
  );
}
