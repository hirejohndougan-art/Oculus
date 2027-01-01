/**
 * Settings › ID numbers (T-047a, D-009, D-022, D-031, D-076, D-091): the
 * identifier types of the organization the session works in, and an editor
 * for one of them.
 *
 * Saving sends the whole type with the tag the edit started from
 * (`If-Match: "t-<tag>"`, or `If-None-Match: *` for a new key). The server
 * runs T-005a's change report and may answer that the change needs
 * confirming: changes records already use (a new format, a stricter
 * uniqueness rule, numbers made public), published records whose numbers
 * would show at once (D-076), and published records a new format takes off
 * the public sites until their numbers are fixed (S-033). The editor lists
 * what it said and sends the same type again with exactly those
 * confirmations only when the person says so. An edit made on an old copy is
 * refused, and the editor offers the latest version instead of overwriting.
 *
 * Type text (labels, keys, formats) is shown as text by React, never as
 * HTML; a key goes into an address only once it matches core's key rule.
 */
import { CardTable } from "../components/CardTable";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useBlocker, useNavigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { isSessionEnding, useUnsavedChanges } from "../idle/unsaved";
import { ApiError, api } from "../api";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import type { SettingsContext } from "./Settings";
import { RecordLinks } from "./RecordLinks";
import { Problems } from "./Settings";
import {
  NUMBERING_NAMES,
  SEPARATORS,
  TYPE_KEY,
  UNIQUENESS,
  UNIQUENESS_NAMES,
  isNewTypeKey,
  mergedConfirmation,
  newTypeDraft,
  numberingText,
  typeConfirmationOf,
  typeDraft,
  typeFromDraft,
  type Numbering,
  type Separator,
  type TypeConfirmation,
  type TypeDraft,
  type Uniqueness,
} from "./identifierTypeForm";
import { issuesOf } from "./templateForm";
import styles from "./Settings.module.css";
import { t as tr } from "../i18n";
import { tx } from "../tx";

interface TaggedType {
  readonly type: unknown;
  readonly tag: string;
}

interface SavedType extends TaggedType {
  readonly droppedFromPublic?: readonly string[];
}

const typesKey = (organizationId: string) => ["system-identifier-types", organizationId] as const;

function keyOf(tagged: TaggedType): string {
  const t = tagged.type as { key?: unknown } | null;
  return typeof t?.key === "string" ? t.key : "";
}

function labelOf(tagged: TaggedType): string {
  const t = tagged.type as { label?: unknown } | null;
  return typeof t?.label === "string" && t.label !== "" ? t.label : keyOf(tagged);
}

/** Settings › ID numbers: the list. */
export function IdentifierTypeList() {
  const { me } = useOutletContext<SettingsContext>();
  const list = useQuery({
    queryKey: typesKey(me.organizationId),
    queryFn: async () =>
      (await api<{ identifierTypes: TaggedType[] }>("/api/identifier-types")).identifierTypes,
  });
  return (
    <section className={records.panel} aria-labelledby="types-list">
      <div className={records.header}>
        <div>
          <h2 id="types-list" className={records.sectionTitle}>
            {tr("admin.settings.identifier_types.id_number_types_of_organization_name", {
              organizationName: me.organizationName,
            })}
          </h2>
          <p className={records.meta}>
            {tr("admin.settings.identifier_types.the_kinds_of_number_records")}
          </p>
        </div>
        <TextLink href="/settings/new-identifier-type">
          {"+ "}
          {tr("admin.settings.identifier_types.new_id_number_type")}
        </TextLink>
      </div>
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{tr("admin.settings.identifier_types.loading")}</p>
        ) : (
          <Problems error={list.error} />
        )
      ) : list.data.length === 0 ? (
        <p className={records.meta}>
          {tr("admin.settings.identifier_types.this_organization_has_no_id")}
        </p>
      ) : (
        <div className={records.tableWrap}>
          <CardTable className={records.table}>
            <thead>
              <tr>
                <th scope="col">{tr("admin.settings.identifier_types.type")}</th>
                <th scope="col">{tr("admin.settings.identifier_types.format")}</th>
                <th scope="col">{tr("admin.settings.identifier_types.new_numbers")}</th>
                <th scope="col">{tr("admin.settings.identifier_types.unique")}</th>
                <th scope="col">{tr("admin.settings.identifier_types.public")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((t) => {
                const key = keyOf(t);
                const draft = typeDraft(t.type);
                return (
                  <tr key={key}>
                    <td>
                      {TYPE_KEY.test(key) ? (
                        <TextLink href={`/settings/identifier-types/${key}`}>{labelOf(t)}</TextLink>
                      ) : (
                        labelOf(t)
                      )}
                      <div className={styles.muted}>{key}</div>
                    </td>
                    <td>
                      {draft.pattern === ""
                        ? tr("admin.settings.identifier_types.any")
                        : draft.pattern}
                    </td>
                    <td>{numberingText(t.type)}</td>
                    <td>{UNIQUENESS_NAMES[draft.uniqueness]}</td>
                    <td>
                      {draft.isPublic
                        ? tr("admin.settings.identifier_types.yes")
                        : tr("admin.settings.identifier_types.staff_only")}
                    </td>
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

/** Settings › ID numbers › one type (or a new one). */
export function IdentifierTypeScreen(props: { readonly isNew?: boolean }) {
  const { me } = useOutletContext<SettingsContext>();
  const { key = "" } = useParams();
  const known = props.isNew !== true && TYPE_KEY.test(key);
  const [savedAs, setSavedAs] = useState<{ tag: string; dropped: readonly string[] }>();
  /** The stored type the form was made from, and whether it has unsaved edits. */
  const [opened, setOpened] = useState<TaggedType>();
  const [edited, setEdited] = useState(false);
  // Types are read as a list (there is no single-type route); the one asked for is picked out.
  const list = useQuery({
    queryKey: typesKey(me.organizationId),
    queryFn: async () =>
      (await api<{ identifierTypes: TaggedType[] }>("/api/identifier-types")).identifierTypes,
    enabled: known,
    // The form starts fresh for each tag: a background refetch would drop typed edits.
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const latest = list.data?.find((t) => keyOf(t) === key);
  // The version the form shows (S-103c): the one it opened with, while it
  // holds unsaved edits and a newer one arrives from elsewhere (an old
  // cached list read again, another manager's save). Making the form anew
  // for the new tag would drop what was typed; the page says so instead and
  // offers the latest. This person's own save, and a form with nothing
  // typed, take the latest at once.
  const own = latest !== undefined && savedAs?.tag === latest.tag;
  const keep =
    latest !== undefined &&
    opened !== undefined &&
    keyOf(opened) === key &&
    opened.tag !== latest.tag &&
    edited &&
    !own;
  const stored = keep ? opened : latest;
  // Set while rendering, not in an effect: the form below is made from it at once.
  if (!keep && latest !== undefined && opened !== latest) setOpened(latest);
  if (props.isNew === true) {
    return (
      <TypeForm
        key="new"
        organizationId={me.organizationId}
        onSaved={(tag, dropped) => {
          setSavedAs({ tag, dropped });
        }}
      />
    );
  }
  if (!known || (list.data !== undefined && stored === undefined)) {
    return (
      <Note tone="amber">
        {tx("admin.settings.identifier_types.there_is_no_id_number_type", {
          organizationName: me.organizationName,
          link: (
            <TextLink href="/settings/identifier-types">
              {tr("admin.settings.identifier_types.back_to_the_id_number")}
            </TextLink>
          ),
        })}
      </Note>
    );
  }
  if (stored === undefined) {
    return list.error === null ? (
      <p role="status">{tr("admin.settings.identifier_types.loading")}</p>
    ) : (
      <Problems error={list.error} />
    );
  }
  return (
    <>
      {keep ? (
        <div role="alert">
          <Note tone="amber">
            {tr("admin.settings.identifier_types.this_id_number_type_was")}{" "}
            <Button
              variant="link"
              onPress={() => {
                setEdited(false);
              }}
            >
              {tr("admin.settings.identifier_types.load_the_latest_version_and")}
            </Button>
          </Note>
        </div>
      ) : null}
      <TypeForm
        key={`${key}-${stored.tag}`}
        organizationId={me.organizationId}
        typeKey={key}
        stored={stored}
        justSaved={savedAs?.tag === stored.tag}
        dropped={savedAs?.tag === stored.tag ? savedAs.dropped : []}
        onSaved={(tag, dropped) => {
          setSavedAs({ tag, dropped });
        }}
        onEdited={setEdited}
      />
    </>
  );
}

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <CheckboxField isSelected={props.isSelected} onChange={props.onChange}>
      <CheckboxButton className={styles.check}>
        <span className={styles.box} aria-hidden="true" />
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

function TypeForm(props: {
  readonly organizationId: string;
  readonly typeKey?: string;
  readonly stored?: TaggedType;
  /** The tag shown is the one this person just saved (the form is new for each tag). */
  readonly justSaved?: boolean;
  /** Published records the save just took off public sites (S-033). */
  readonly dropped?: readonly string[];
  readonly onSaved?: (tag: string, dropped: readonly string[]) => void;
  /** Told whether the form holds unsaved edits, each time that changes (S-103c). */
  readonly onEdited?: (edited: boolean) => void;
}) {
  const { stored, organizationId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [newKey, setNewKey] = useState("");
  const [draft, setDraft] = useState<TypeDraft>(() =>
    stored === undefined ? newTypeDraft(organizationId) : typeDraft(stored.type),
  );
  const [asked, setAsked] = useState<TypeConfirmation & { listChanged?: boolean }>();
  // Each answer that asks again shows the panel anew, so focus goes to what it now says.
  const [asks, setAsks] = useState(0);
  const [edited, setEdited] = useState(false);
  const saved = props.justSaved === true && !edited;
  const { onEdited } = props;
  useEffect(() => {
    onEdited?.(edited);
  }, [edited, onEdited]);
  const dropped = props.dropped ?? [];
  const key = props.typeKey ?? newKey.trim();
  const leaving = useRef(false);
  const sentKey = useRef("");
  // After a save the form is made anew for the new tag, which drops the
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
    mutationFn: (confirmation: TypeConfirmation | undefined) =>
      api<SavedType>(`/api/identifier-types/${key}`, {
        method: "PUT",
        body: {
          identifierType: typeFromDraft(draft),
          ...(confirmation === undefined
            ? {}
            : {
                ...(confirmation.confirm.length > 0 ? { confirm: confirmation.confirm } : {}),
                ...(confirmation.publishedRecords > 0
                  ? confirmation.counted === true
                    ? // Too many to list: the count itself is what is confirmed (S-118).
                      { confirmPublishedCount: confirmation.publishedRecords }
                    : { confirmPublished: true }
                  : {}),
                ...(confirmation.dropped.length > 0
                  ? { confirmDropped: confirmation.dropped }
                  : {}),
              }),
        },
        ...(stored === undefined ? { ifNoneMatch: true } : { ifMatchTag: stored.tag }),
      }),
    onSuccess: async (reply) => {
      setAsked(undefined);
      // Saved: nothing left to warn about (a save that changed nothing keeps the tag).
      setEdited(false);
      props.onSaved?.(reply.tag, reply.droppedFromPublic ?? []);
      await queries.invalidateQueries({ queryKey: typesKey(organizationId) });
      if (stored === undefined) {
        leaving.current = true;
        // The key that was sent, never one typed while the request ran.
        await navigate(`/settings/identifier-types/${sentKey.current}`, { replace: true });
      }
    },
    onError: (error, sent) => {
      if (!(error instanceof ApiError && error.code === "confirmation_required")) {
        // Any other answer ends the confirmation: the error note says what happened.
        setAsked(undefined);
        return;
      }
      const next = typeConfirmationOf(issuesOf(error.body));
      // An answer that asks for nothing this screen can show is a refusal, not a question.
      if (next.confirm.length === 0 && next.publishedRecords === 0 && next.dropped.length === 0) {
        setAsked(undefined);
        return;
      }
      const merged = mergedConfirmation(sent, next);
      setAsks((n) => n + 1);
      // Asked again only because the published records changed meanwhile: say so.
      const changed =
        sent !== undefined &&
        next.dropped.length > 0 &&
        (next.dropped.length !== sent.dropped.length ||
          next.dropped.some((id) => !sent.dropped.includes(id)));
      setAsked(changed ? { ...merged, listChanged: true } : merged);
    },
  });

  const error = save.error;
  const conflict = error instanceof ApiError && error.status === 412;
  const confirming = error instanceof ApiError && error.code === "confirmation_required";
  const keyProblem =
    stored === undefined && newKey !== "" && !isNewTypeKey(newKey.trim())
      ? tr("admin.settings.identifier_types.use_1_to_64_lower_case")
      : undefined;
  const keyOk = stored !== undefined ? TYPE_KEY.test(key) : isNewTypeKey(key);

  function change(next: Partial<TypeDraft>) {
    // While a save is on its way the form stays as sent: what the server
    // then asks to confirm, or saves, is what the person sees here.
    if (save.isPending) return;
    setEdited(true);
    setAsked(undefined);
    if (save.error !== null) save.reset();
    setDraft((d) => ({ ...d, ...next }));
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!keyOk) return;
    sentKey.current = key;
    save.mutate(undefined);
  }

  // `too_many_records`: more records use the type than a change may check at once.
  const issues =
    error instanceof ApiError && (error.code === "invalid" || error.code === "too_many_records")
      ? issuesOf(error.body)
      : [];
  const lines = issues.map((i) => i.message);
  // Each problem is also put on the field it names, so the field says so itself (S-103b).
  const problemsOf = (name: string): string[] | undefined => {
    const found = issues.filter((i) => i.path.includes(name)).map((i) => i.message);
    return found.length > 0 ? found : undefined;
  };

  return (
    <form
      className={records.layout}
      onSubmit={submit}
      aria-label={tr("admin.settings.identifier_types.id_number_type")}
    >
      <div className={records.panel}>
        <div>
          <BackLink href="/settings/identifier-types">
            {tr("admin.settings.identifier_types.back_to_the_id_number")}
          </BackLink>
          <h2 className={records.sectionTitle}>
            {stored === undefined
              ? tr("admin.settings.identifier_types.new_id_number_type")
              : draft.label || key}
          </h2>
          {stored === undefined ? null : (
            <p className={records.meta}>{tr("admin.settings.identifier_types.key_key", { key })}</p>
          )}
        </div>
        <div className={records.grid}>
          {stored === undefined ? (
            <TextInput
              label={tr("admin.settings.identifier_types.key")}
              value={newKey}
              isReadOnly={save.isPending}
              onChange={(v) => {
                if (save.isPending) return;
                setNewKey(v);
                change({});
              }}
              isRequired
              maxLength={64}
              help={tr("admin.settings.identifier_types.records_name_the_type_of")}
              errors={keyProblem === undefined ? problemsOf("key") : [keyProblem]}
            />
          ) : null}
          <TextInput
            label={tr("admin.settings.identifier_types.name")}
            isReadOnly={save.isPending}
            value={draft.label}
            onChange={(v) => {
              change({ label: v });
            }}
            isRequired
            errors={problemsOf("label")}
            maxLength={200}
            help={tr("admin.settings.identifier_types.what_staff_see_such_as")}
          />
          <TextInput
            label={tr("admin.settings.identifier_types.format")}
            isReadOnly={save.isPending}
            value={draft.pattern}
            onChange={(v) => {
              change({ pattern: v });
            }}
            maxLength={100}
            errors={problemsOf("pattern")}
            help={tr("admin.settings.identifier_types.optional_is_a_digit_a")}
          />
          <Choice
            label={tr("admin.settings.identifier_types.unique")}
            value={draft.uniqueness}
            options={UNIQUENESS.map((u) => ({ id: u, label: UNIQUENESS_NAMES[u] }))}
            onChange={(v) => {
              change({ uniqueness: v as Uniqueness });
            }}
          />
          <Choice
            label={tr("admin.settings.identifier_types.new_numbers")}
            value={draft.numbering}
            options={(["none", "year", "prefix"] as const).map((n) => ({
              id: n,
              label: NUMBERING_NAMES[n],
            }))}
            onChange={(v) => {
              change({ numbering: v as Numbering });
            }}
          />
          {draft.numbering === "year" ? (
            <Choice
              label={tr("admin.settings.identifier_types.between_the_year_and_the")}
              value={draft.separator}
              options={SEPARATORS.map((s) => ({ id: s, label: s }))}
              onChange={(v) => {
                change({ separator: v as Separator });
              }}
            />
          ) : null}
          {draft.numbering === "prefix" ? (
            <TextInput
              label={tr("admin.settings.identifier_types.starts_with")}
              isReadOnly={save.isPending}
              value={draft.prefix}
              onChange={(v) => {
                change({ prefix: v });
              }}
              isRequired
              errors={problemsOf("prefix")}
              maxLength={20}
            />
          ) : null}
          {draft.numbering === "none" ? null : (
            <TextInput
              label={tr("admin.settings.identifier_types.digits")}
              isReadOnly={save.isPending}
              value={draft.digits}
              onChange={(v) => {
                change({ digits: v });
              }}
              isRequired
              errors={problemsOf("digits")}
              maxLength={1}
              help={tr("admin.settings.identifier_types.how_many_digits_the_running")}
            />
          )}
        </div>
        <fieldset className={records.fieldset}>
          <legend className={records.legend}>
            {tr("admin.settings.identifier_types.public_sites")}
          </legend>
          <div className={styles.checks}>
            <Check
              label={tr("admin.settings.identifier_types.numbers_of_this_type_may")}
              isSelected={draft.isPublic}
              onChange={(on) => {
                change({ isPublic: on });
              }}
            />
          </div>
          <p className={records.meta}>
            {tr("admin.settings.identifier_types.left_off_numbers_of_this")}
          </p>
        </fieldset>
      </div>

      <div className={records.panel}>
        <h2 className={records.sectionTitle}>{tr("admin.settings.identifier_types.save")}</h2>
        <p className={records.meta}>
          {tr("admin.settings.identifier_types.the_server_checks_the_type")}
        </p>
        {conflict && stored === undefined ? (
          // A new type under a key in use: there is no version of it to load (S-2016).
          <div role="alert">
            <Note tone="amber">{tr("admin.settings.identifier_types.key_taken")}</Note>
          </div>
        ) : conflict ? (
          <div role="alert">
            <Note tone="amber">
              {tr("admin.settings.identifier_types.someone_else_changed_this_id")}{" "}
              <Button
                variant="link"
                onPress={() => {
                  // Asked for: what was typed goes, so the latest isn't held back (S-103c).
                  setEdited(false);
                  void queries.invalidateQueries({ queryKey: typesKey(organizationId) });
                }}
              >
                {tr("admin.settings.identifier_types.load_the_latest_version")}
              </Button>
            </Note>
          </div>
        ) : lines.length > 0 ? (
          <div role="alert">
            <Note tone="amber">
              {tr("admin.settings.identifier_types.the_id_number_type_wasn")}
              <ul className={records.issues}>
                {lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </Note>
          </div>
        ) : confirming && asked !== undefined ? null : (
          <Problems error={error} />
        )}
        {saved ? (
          <div ref={savedNote} tabIndex={-1} role="status">
            <Note tone="green">
              {tr("admin.settings.identifier_types.saved")}
              {dropped.length > 0
                ? ` ${tr("admin.settings.identifier_types.n_published_records_show_as_not", { dropped: dropped.length, count: dropped.length })}`
                : ""}
            </Note>
            <RecordLinks
              ids={dropped}
              label={tr("admin.settings.identifier_types.show_the_records_to_fix")}
            />
          </div>
        ) : null}
        <ConfirmPanel
          isOpen={blocker.state === "blocked"}
          title={tr("admin.settings.identifier_types.leave_without_saving")}
          confirmLabel={tr("admin.settings.identifier_types.leave_and_discard_my_changes")}
          cancelLabel={tr("admin.settings.identifier_types.stay_on_this_id_number_type")}
          danger
          onCancel={() => {
            blocker.reset?.();
          }}
          onConfirm={() => {
            blocker.proceed?.();
          }}
        >
          <p>{tr("admin.settings.identifier_types.you_have_changes_to_this")}</p>
        </ConfirmPanel>
        <ConfirmPanel
          key={asks}
          isOpen={asked !== undefined}
          title={tr("admin.settings.identifier_types.confirm_these_changes")}
          confirmLabel={tr("admin.settings.identifier_types.save_with_these_changes")}
          busy={save.isPending}
          danger={asked !== undefined && asked.dropped.length > 0}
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
            {asked !== undefined && asked.publishedRecords > 0 ? (
              <li>
                {tr("admin.settings.identifier_types.this_change_shows_at_once_on", {
                  publishedRecords: asked.publishedRecords,
                  what:
                    (asked.counted === true
                      ? tr("admin.settings.identifier_types.that_is_too_many_to")
                      : null) ?? "",
                })}
                <RecordLinks
                  ids={asked.publishedIds ?? []}
                  label={tr("admin.settings.identifier_types.show_these_records")}
                />
              </li>
            ) : null}
            {asked !== undefined && asked.dropped.length > 0 ? (
              <li>
                {asked.listChanged === true
                  ? tr("admin.settings.identifier_types.the_list_of_published_records")
                  : ""}
                {tr("admin.settings.identifier_types.now_n_published_records_would_show", {
                  count: asked.dropped.length,
                })}
                <RecordLinks
                  ids={asked.dropped}
                  label={tr("admin.settings.identifier_types.show_the_records_this_takes")}
                />
              </li>
            ) : null}
          </ul>
        </ConfirmPanel>
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending || !keyOk}>
            {stored === undefined
              ? tr("admin.settings.identifier_types.create_id_number_type")
              : tr("admin.settings.identifier_types.save_id_number_type")}
          </Button>
        </div>
      </div>
    </form>
  );
}
