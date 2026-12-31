/**
 * "File records that need sorting" (T-181): Polybius's reconcile wizard,
 * built on the same pieces as the other wizards. The person picks one thing
 * to look for (no date, no rights, no place, never sent for review, a
 * possible duplicate); the records of the site are then read one at a time,
 * the ones without the problem are passed over, and each one that has it is
 * shown with the one question that fixes it, so a backlog is cleaned up in
 * short sessions: "Save and next", "Not sure, skip", or "Open the full
 * form". Nothing is saved until the person says so, and every save is the
 * ordinary record save (`PUT /api/records/:id` with the version it was read
 * at, or `submit-for-review`), so the server's checks, the approval step
 * and the change log all apply.
 *
 * S-476: a session works through the whole site, one of the person's saved
 * sets (T-147), or one collection and every unit filed below it; and
 * "Names typed as plain text" opens Link typed names, which groups the
 * records sharing a name so one answer links them all, and adds a new
 * person from the name after Add a person's check for similar names.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { ApiError, api, problemText, serverWords } from "../api";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { FieldInput } from "../records/FieldInput";
import { Choice } from "../records/controls";
import {
  draftOf,
  formValueOf,
  recordDraft,
  storedValueOf,
  type FieldDefinition,
  type FieldTemplate,
  type FormValue,
  type ListedRecord,
  type ReadRecordReply,
  type TemplateSummary,
} from "../records/model";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { DateInWordsHelper } from "./DateInWords";

export const RECONCILE = "reconcile";

/** What a session can look for. */
export const LOOK_FOR: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "date",
    get label() {
      return t("admin.wizard.reconcile.records_with_no_date");
    },
  },
  {
    id: "rights",
    get label() {
      return t("admin.wizard.reconcile.records_with_no_rights_statement");
    },
  },
  {
    id: "place",
    get label() {
      return t("admin.wizard.reconcile.records_with_no_place");
    },
  },
  {
    id: "review",
    get label() {
      return t("admin.wizard.reconcile.drafts_nobody_has_sent_for_review");
    },
  },
  {
    id: "duplicate",
    get label() {
      return t("admin.wizard.reconcile.records_that_may_be_duplicates");
    },
  },
  {
    id: "names",
    get label() {
      return t("admin.wizard.reconcile.names_typed_as_plain_text_a");
    },
  },
];

/** Where a session looks (S-476). */
export const SCOPES: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "site",
    get label() {
      return t("admin.wizard.reconcile.every_record_of_this_site");
    },
  },
  {
    id: "set",
    get label() {
      return t("admin.wizard.reconcile.one_of_my_saved_sets");
    },
  },
  {
    id: "collection",
    get label() {
      return t("admin.wizard.reconcile.one_collection_and_everything_filed_in");
    },
  },
];

interface SetEntry {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
}

interface UnitRow {
  readonly recordId: string;
  readonly title: string;
  readonly siteId: string | null;
  readonly state: string;
  readonly version: number;
  readonly parts: number;
}

/** A set's or a collection's record as the session reads it: its state is learnt when it is opened. */
export function listedFrom(
  r: { readonly id: string; readonly kind: string; readonly title: string },
  state = "",
  version = 0,
): ListedRecord {
  return {
    recordId: r.id,
    title: r.title,
    kind: r.kind,
    recordTypeKey: null,
    siteId: null,
    state,
    version,
    updatedAt: "",
  };
}

/** The kind of template field each "look for" asks to fill. */
const FIELD_KIND: Readonly<Record<string, FieldDefinition["kind"]>> = {
  date: "date",
  rights: "rights",
  place: "place",
};

/** A field with nothing in it. */
function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/**
 * The template field a record is missing for this kind of session: the first
 * field of the right kind that is empty and has nothing inherited to fill
 * it; undefined when the record has none to fill, or the session isn't
 * about a field.
 */
export function missingField(
  lookFor: string,
  reply: Pick<ReadRecordReply, "record" | "inherited">,
  template: FieldTemplate | undefined,
): FieldDefinition | undefined {
  const kind = FIELD_KIND[lookFor];
  if (kind === undefined || template === undefined) return undefined;
  return template.fields.find(
    (f) =>
      f.kind === kind &&
      !f.inherited &&
      isEmpty(reply.record.fields[f.key]) &&
      !reply.inherited.some((i) => i.key === f.key),
  );
}

/** Whether a listed record belongs in a "never reviewed" session: a draft. */
export function neverReviewed(record: Pick<ListedRecord, "state">): boolean {
  return record.state === "draft";
}

/** The question a field's problem is asked as. */
export function questionFor(field: FieldDefinition): string {
  switch (field.kind) {
    case "date":
      return t("admin.wizard.reconcile.what_is_the_field", { field: field.label.toLowerCase() });
    case "rights":
      return t("admin.wizard.reconcile.what_can_people_do_with_this");
    default:
      return `${field.label}?`;
  }
}

interface Current {
  readonly listed: ListedRecord;
  readonly reply: ReadRecordReply;
  readonly template: FieldTemplate | undefined;
  readonly field: FieldDefinition | undefined;
  readonly twins: readonly ListedRecord[];
}

type Move = { readonly done: true } | { readonly done: false; readonly current: Current };

export function Reconcile(props: { readonly siteId: string }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const templates = useTemplates(siteId);
  const [lookFor, setLookFor] = useState("");
  const [scope, setScope] = useState("site");
  const [scopeId, setScopeId] = useState("");
  const [started, setStarted] = useState(false);
  const queue = useRef<ListedRecord[]>([]);
  const next = useRef<string | null | undefined>(undefined);
  /** A collection's units still to read, each with the page to read next. */
  const units = useRef<{ id: string; after: string | undefined }[]>([]);
  const sets = useQuery({
    queryKey: ["sets", siteId],
    enabled: scope === "set",
    queryFn: () =>
      api<{ sets: readonly { id: string; name: string; size: number }[] }>("/api/sets", {
        site: siteId,
      }),
  });
  const collections = useQuery({
    queryKey: ["collections-top", siteId],
    enabled: scope === "collection",
    queryFn: () =>
      api<{ collections: readonly UnitRow[] }>("/api/collections?limit=100", { site: siteId }),
  });
  const position = useRef(0);
  const [looked, setLooked] = useState(0);
  const [fixed, setFixed] = useState(0);
  const [current, setCurrent] = useState<Current>();
  const [finished, setFinished] = useState(false);
  const [value, setValue] = useState<FormValue>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const templateOf = (key: string | undefined): FieldTemplate | undefined =>
    templates.data?.find((x: TemplateSummary) => x.key === key)?.template;

  /** Fills the queue from a set (once) or the next page of a collection's units; false when there is no more. */
  async function fillFromScope(): Promise<boolean> {
    if (scope === "set") {
      if (next.current === null) return false;
      const reply = await api<{ set: { records: readonly SetEntry[] } }>(
        `/api/sets/${encodeURIComponent(scopeId)}`,
        { site: siteId },
      );
      queue.current = [...queue.current, ...reply.set.records.map((r) => listedFrom(r))];
      next.current = null;
      return true;
    }
    if (next.current === undefined) {
      // The collection itself first, then what is filed in it.
      next.current = "walking";
      units.current = [{ id: scopeId, after: undefined }];
      const top = collections.data?.collections.find((c) => c.recordId === scopeId);
      if (top !== undefined) {
        queue.current = [
          ...queue.current,
          listedFrom(
            { id: top.recordId, kind: "archival_unit", title: top.title },
            top.state,
            top.version,
          ),
        ];
        return true;
      }
    }
    const unit = units.current[0];
    if (unit === undefined) return false;
    const query = new URLSearchParams({ limit: "25" });
    if (unit.after !== undefined) query.set("after", unit.after);
    const page = await api<{ parts: readonly UnitRow[]; next?: string }>(
      `/api/collections/${encodeURIComponent(unit.id)}/parts?${query.toString()}`,
      { site: siteId },
    );
    if (page.next === undefined) units.current.shift();
    else unit.after = page.next;
    for (const part of page.parts) {
      if (part.parts > 0) units.current.push({ id: part.recordId, after: undefined });
    }
    queue.current = [
      ...queue.current,
      ...page.parts.map((p) =>
        listedFrom({ id: p.recordId, kind: "archival_unit", title: p.title }, p.state, p.version),
      ),
    ];
    return true;
  }

  /** The next record that has the problem, reading the list a page at a time. */
  async function advance(): Promise<Move> {
    for (;;) {
      if (position.current >= queue.current.length && scope !== "site") {
        if (!(await fillFromScope())) return { done: true };
        continue;
      }
      if (position.current >= queue.current.length) {
        if (next.current === null) return { done: true };
        const query = new URLSearchParams({ limit: "25" });
        if (lookFor === "review") query.set("state", "draft");
        if (next.current !== undefined) query.set("after", next.current);
        const page = await api<{ records: ListedRecord[]; next: string | null }>(
          `/api/records?${query.toString()}`,
          { site: siteId },
        );
        queue.current = [...queue.current, ...page.records];
        next.current = page.next;
        if (page.records.length === 0 && page.next === null) return { done: true };
        continue;
      }
      const listed = queue.current[position.current];
      if (listed === undefined) return { done: true };
      let found: Current | undefined;
      try {
        found = await examine(listed);
      } catch (error) {
        // Gone, or closed to this person, since it was listed: passed over.
        // Any other failure leaves it next, to be tried again (S-1840).
        if (!(error instanceof ApiError && (error.status === 404 || error.status === 403))) {
          throw error;
        }
      }
      position.current += 1;
      setLooked((n) => n + 1);
      if (found !== undefined) return { done: false, current: found };
    }
  }

  /** One listed record opened: what to ask about it, or undefined when it hasn't the problem. */
  async function examine(listed: ListedRecord): Promise<Current | undefined> {
    if (listed.kind === "agent" && lookFor !== "duplicate") return undefined;
    const open = () =>
      api<ReadRecordReply>(`/api/records/${encodeURIComponent(listed.recordId)}`, { site: siteId });
    const shown = (
      reply: ReadRecordReply,
      more: Partial<Pick<Current, "field" | "twins">> = {},
    ): Current => ({
      listed,
      reply,
      template: templateOf(reply.record.templateKey),
      field: more.field,
      twins: more.twins ?? [],
    });
    if (lookFor === "review") {
      // A set's record says its state once it is opened.
      if (listed.state !== "" && !neverReviewed(listed)) return undefined;
      const reply = await open();
      return reply.can.edit && neverReviewed(reply) ? shown(reply) : undefined;
    }
    if (lookFor === "duplicate") {
      const found = await api<{ records: ListedRecord[] }>(
        `/api/records?${new URLSearchParams({ q: listed.title.slice(0, 200), limit: "5" }).toString()}`,
        { site: siteId },
      );
      // Each pair is shown once: from the one listed first.
      const before = new Set(queue.current.slice(0, position.current).map((q) => q.recordId));
      const twins = found.records.filter(
        (r) =>
          r.recordId !== listed.recordId &&
          !before.has(r.recordId) &&
          r.kind === listed.kind &&
          r.title.trim().toLowerCase() === listed.title.trim().toLowerCase(),
      );
      return twins.length === 0 ? undefined : shown(await open(), { twins });
    }
    const reply = await open();
    if (!reply.can.edit) return undefined;
    const field = missingField(lookFor, reply, templateOf(reply.record.templateKey));
    return field === undefined ? undefined : shown(reply, { field });
  }

  async function show() {
    setBusy(true);
    setProblem(undefined);
    try {
      const move = await advance();
      if (move.done) {
        setCurrent(undefined);
        setFinished(true);
      } else {
        setCurrent(move.current);
        setValue(
          move.current.field === undefined ? undefined : formValueOf(move.current.field, undefined),
        );
      }
    } catch (error) {
      // The record before is done with: it isn't left on the screen to be saved again.
      setCurrent(undefined);
      setProblem(serverWords(error));
    } finally {
      setBusy(false);
    }
  }

  const begun = useRef(false);
  useEffect(() => {
    if (!started || begun.current) return;
    begun.current = true;
    void show();
    // Once, when the person starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);

  async function save() {
    if (current === undefined || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const { reply, field, template } = current;
      const base = `/api/records/${encodeURIComponent(reply.record.id)}`;
      if (lookFor === "review") {
        await api(`${base}/submit-for-review`, {
          method: "POST",
          body: {},
          ifMatch: reply.version,
          site: siteId,
        });
      } else if (field !== undefined && value !== undefined) {
        if (storedValueOf(field, value) === undefined) {
          setProblem(t("admin.wizard.reconcile.answer_the_question_first_or_choose"));
          setBusy(false);
          return;
        }
        const draft = draftOf(reply.record, template);
        const record = recordDraft(
          { ...draft, fields: { ...draft.fields, [field.key]: value } },
          template,
          reply.record,
        );
        await api(base, { method: "PUT", body: { record }, ifMatch: reply.version, site: siteId });
      }
      setFixed((n) => n + 1);
      setBusy(false);
      await show();
    } catch (error) {
      setBusy(false);
      setProblem(
        error instanceof ApiError && error.status === 412
          ? t("admin.wizard.reconcile.someone_changed_this_record_since_you")
          : serverWords(error),
      );
    }
  }

  const title = <h1 className={styles.pageTitle}>{t("admin.wizard.reconcile.title")}</h1>;
  if (templates.isPending) return <p role="status">{t("common.loading")}</p>;
  if (!started) {
    return (
      <>
        {title}
        <p className={styles.lead}>{t("admin.wizard.reconcile.lead")}</p>
        <Choice
          label={t("admin.wizard.reconcile.look_for")}
          value={lookFor}
          options={LOOK_FOR}
          onChange={setLookFor}
        />
        {lookFor === "names" ? (
          <>
            <p>{t("admin.wizard.reconcile.names_help")}</p>
            <TextLink href={`/sites/${siteId}/link-names`}>
              {t("admin.wizard.reconcile.names_open")}
            </TextLink>
          </>
        ) : (
          <>
            <Choice
              label={t("admin.wizard.reconcile.scope")}
              value={scope}
              options={SCOPES}
              onChange={(v) => {
                setScope(v);
                setScopeId("");
              }}
            />
            {scope === "set" ? (
              sets.data === undefined ? (
                sets.isError ? (
                  <Note tone="amber">{problemText(sets.error)}</Note>
                ) : (
                  <p role="status">{t("common.loading")}</p>
                )
              ) : sets.data.sets.length === 0 ? (
                <p>{t("admin.wizard.reconcile.no_sets")}</p>
              ) : (
                <Choice
                  label={t("admin.wizard.reconcile.which_set")}
                  value={scopeId}
                  onChange={setScopeId}
                  options={[
                    { id: "", label: t("admin.wizard.reconcile.choose") },
                    ...sets.data.sets.map((x) => ({
                      id: x.id,
                      label: `${x.name} (${String(x.size)})`,
                    })),
                  ]}
                />
              )
            ) : null}
            {scope === "collection" ? (
              collections.data === undefined ? (
                collections.isError ? (
                  <Note tone="amber">{problemText(collections.error)}</Note>
                ) : (
                  <p role="status">{t("common.loading")}</p>
                )
              ) : collections.data.collections.length === 0 ? (
                <p>{t("admin.wizard.reconcile.no_collections")}</p>
              ) : (
                <Choice
                  label={t("admin.wizard.reconcile.which_collection")}
                  value={scopeId}
                  onChange={setScopeId}
                  options={[
                    { id: "", label: t("admin.wizard.reconcile.choose") },
                    ...collections.data.collections.map((x) => ({
                      id: x.recordId,
                      label: x.title,
                    })),
                  ]}
                />
              )
            ) : null}
            <div className={styles.actions}>
              <Button
                variant="primary"
                isDisabled={lookFor === "" || (scope !== "site" && scopeId === "")}
                onPress={() => {
                  setStarted(true);
                }}
              >
                {t("admin.wizard.reconcile.start")}
              </Button>
            </div>
          </>
        )}
      </>
    );
  }
  const summary = (
    <p role="status">
      {t("admin.wizard.reconcile.progress", { looked: String(looked), fixed: String(fixed) })}
    </p>
  );
  if (finished) {
    return (
      <>
        <BackLink href={`/sites/${siteId}/wizards`}>{t("wizard.back_to_wizards")}</BackLink>
        {title}
        {summary}
        <Note tone="green">{t("admin.wizard.reconcile.finished")}</Note>
      </>
    );
  }
  const record = current?.reply.record;
  const path = record === undefined ? "" : `/sites/${siteId}/records/${record.id}`;
  return (
    <>
      {title}
      {summary}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {current === undefined || record === undefined ? (
        problem === undefined ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Button variant="primary" isDisabled={busy} onPress={() => void show()}>
            {t("frame.try_again")}
          </Button>
        )
      ) : (
        // Made afresh for each record: words typed for one never wait at the next.
        <section key={record.id} aria-label={record.title}>
          <h2>
            <TextLink href={path}>{record.title || record.id}</TextLink>
          </h2>
          {lookFor === "review" ? (
            <p>{t("admin.wizard.reconcile.review_question")}</p>
          ) : lookFor === "duplicate" ? (
            <>
              <p>{t("admin.wizard.reconcile.duplicate_question")}</p>
              <ul>
                {current.twins.map((twin) => (
                  <li key={twin.recordId}>
                    <TextLink href={`/sites/${siteId}/records/${twin.recordId}`}>
                      {twin.title}
                    </TextLink>
                  </li>
                ))}
              </ul>
            </>
          ) : current.field === undefined || value === undefined ? null : (
            <>
              <h3>{questionFor(current.field)}</h3>
              <FieldInput
                field={current.field}
                value={value}
                onChange={setValue}
                onBlur={() => undefined}
                errors={undefined}
                inherited={undefined}
                siteId={siteId}
                isReadOnly={false}
              />
              {current.field.kind === "date" && !current.field.repeatable ? (
                <DateInWordsHelper
                  onUse={(edtf) => {
                    if (current.field !== undefined) {
                      setValue(formValueOf(current.field, edtf));
                    }
                  }}
                />
              ) : null}
            </>
          )}
          <div className={styles.actions}>
            {lookFor === "duplicate" ? null : (
              <Button variant="primary" isDisabled={busy} onPress={() => void save()}>
                {lookFor === "review"
                  ? t("admin.wizard.reconcile.send")
                  : t("admin.wizard.reconcile.save_next")}
              </Button>
            )}
            <Button variant="secondary" isDisabled={busy} onPress={() => void show()}>
              {lookFor === "duplicate"
                ? t("admin.wizard.reconcile.not_a_duplicate")
                : t("admin.wizard.reconcile.skip")}
            </Button>
            <Button
              variant="link"
              onPress={() => {
                void navigate(path);
              }}
            >
              {t("admin.wizard.reconcile.full_form")}
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
