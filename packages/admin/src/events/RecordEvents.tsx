/**
 * A record's collection management events on its page (T-159b1, D-331):
 * what happened to it and when (processed, rehoused, digitized, conserved,
 * appraised, restrictions reviewed, cataloged, or the organization's own),
 * who did it, the outcome and a note, the most recent first; and "Add an
 * event" for people who may edit the record.
 *
 * Events are never changed or deleted: a mistake is put right by adding a
 * later event that names it ("Puts right"), and both stay listed.
 *
 * Staff-only. The panel is shown only when the server answers (it decides
 * who may read). Every value is rendered as text by React, never as HTML.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note, TextLink } from "../components/ui";
import { recordPath } from "../records/model";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { errorText } from "../storage/Storage";
import { useRecordHeads } from "../storage/queries";
import { t } from "../i18n";
import { tx } from "../tx";

export const EVENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  get processed() {
    return t("admin.events.record_events.processed");
  },
  get rehoused() {
    return t("admin.events.record_events.rehoused");
  },
  get digitized() {
    return t("admin.events.record_events.digitized");
  },
  get conserved() {
    return t("admin.events.record_events.conserved");
  },
  get appraised() {
    return t("admin.events.record_events.appraised");
  },
  get restrictions_reviewed() {
    return t("admin.events.record_events.restrictions_reviewed");
  },
  get cataloged() {
    return t("admin.events.record_events.cataloged");
  },
  get other() {
    return t("admin.events.record_events.other_name_it");
  },
};

/** The longest one-line value (core's MAX_EVENT_LINE). */
const MAX_LINE = 200;
/** The longest note (core's MAX_STORAGE_NOTE_LENGTH). */
const MAX_NOTE = 2_000;

export interface CollectionEvent {
  readonly id: string;
  readonly recordId: string;
  readonly type: string;
  readonly label?: string;
  readonly on: string;
  readonly agentId?: string;
  readonly by?: string;
  readonly outcome?: string;
  readonly note?: string;
  readonly corrects?: string;
}

export interface CollectionEventView {
  readonly event: CollectionEvent;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

export const eventsKey = (recordId: string) => ["record-events", recordId] as const;

/** An event's name in words: the organization's own for "other". */
export function eventName(event: Pick<CollectionEvent, "type" | "label">): string {
  if (event.type === "other") return event.label ?? t("admin.events.record_events.other");
  return EVENT_TYPE_LABELS[event.type] ?? event.type;
}

/** Today in the browser's time zone, `YYYY-MM-DD` (the server checks against the organization's). */
export function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export interface EventForm {
  readonly type: string;
  readonly label: string;
  readonly on: string;
  readonly agentId: string;
  readonly by: string;
  readonly outcome: string;
  readonly note: string;
  readonly corrects: string;
}

/**
 * What is sent for the form: trimmed, empty boxes left out, the label only
 * for "other", and who did it as an agent record or in words, never both.
 */
export function eventBody(form: EventForm): Record<string, string> {
  const body: Record<string, string> = { type: form.type, on: form.on.trim() };
  const put = (key: string, value: string) => {
    const v = value.trim();
    if (v !== "") body[key] = v;
  };
  if (form.type === "other") put("label", form.label);
  if (form.agentId !== "") body.agentId = form.agentId;
  else put("by", form.by);
  put("outcome", form.outcome);
  put("note", form.note);
  if (form.corrects !== "") body.corrects = form.corrects;
  return body;
}

const EMPTY: Omit<EventForm, "on"> = {
  type: "",
  label: "",
  agentId: "",
  by: "",
  outcome: "",
  note: "",
  corrects: "",
};

function AddEvent(props: {
  readonly recordId: string;
  readonly events: readonly CollectionEventView[];
  readonly onDone: (saved: boolean) => void;
}) {
  const queries = useQueryClient();
  const [form, setForm] = useState<EventForm>({ ...EMPTY, on: localToday() });
  const [agentTitle, setAgentTitle] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<EventForm>) => {
    setForm({ ...form, ...patch });
  };

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/api/records/${encodeURIComponent(props.recordId)}/events`, {
        method: "POST",
        body: { event: eventBody(form) },
      });
      await queries.invalidateQueries({ queryKey: eventsKey(props.recordId) });
      props.onDone(true);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const ready =
    form.type !== "" &&
    form.on.trim() !== "" &&
    (form.type !== "other" || form.label.trim() !== "");

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("admin.events.record_events.add_an_event")}</legend>
      <Choice
        label={t("admin.events.record_events.what_happened")}
        value={form.type}
        options={Object.entries(EVENT_TYPE_LABELS).map(([id, label]) => ({ id, label }))}
        onChange={(type) => {
          set({ type });
        }}
        isRequired
      />
      {form.type === "other" ? (
        <TextInput
          label={t("admin.events.record_events.name_for_it")}
          value={form.label}
          onChange={(label) => {
            set({ label });
          }}
          maxLength={MAX_LINE}
          help={t("admin.events.record_events.for_example_pest_inspection")}
          isRequired
        />
      ) : null}
      <TextInput
        label={t("admin.events.record_events.day_it_happened")}
        value={form.on}
        onChange={(on) => {
          set({ on });
        }}
        maxLength={10}
        help={t("admin.events.record_events.yyyy_mm_dd_not_after")}
        isRequired
      />
      {form.agentId === "" ? (
        <>
          <TextInput
            label={t("admin.events.record_events.who_did_it_in_words")}
            value={form.by}
            onChange={(by) => {
              set({ by });
            }}
            maxLength={MAX_LINE}
            help={t("admin.events.record_events.or_find_a_person_or")}
          />
          <CatalogPicker
            label={t("admin.events.record_events.find_who_did_it_in")}
            want="agent"
            verb={t("admin.events.record_events.choose")}
            onChoose={(hit) => {
              setAgentTitle(hit.title);
              set({ agentId: hit.recordId, by: "" });
            }}
          />
        </>
      ) : (
        <p>
          {tx("admin.events.record_events.who_did_it_name", {
            name: <strong>{agentTitle}</strong>,
          })}{" "}
          <Button
            variant="secondary"
            onPress={() => {
              setAgentTitle("");
              set({ agentId: "" });
            }}
          >
            {t("admin.events.record_events.change")}
          </Button>
        </p>
      )}
      <TextInput
        label={t("admin.events.record_events.outcome")}
        value={form.outcome}
        onChange={(outcome) => {
          set({ outcome });
        }}
        maxLength={MAX_LINE}
        help={t("admin.events.record_events.one_line_for_example_moved")}
      />
      <TextInput
        label={t("admin.events.record_events.note")}
        value={form.note}
        onChange={(note) => {
          set({ note });
        }}
        maxLength={MAX_NOTE}
        multiline
      />
      {props.events.length === 0 ? null : (
        <Choice
          label={t("admin.events.record_events.puts_right_an_earlier_event")}
          value={form.corrects}
          options={[
            { id: "", label: t("admin.events.record_events.no_a_new_event") },
            ...props.events.map((v) => ({
              id: v.event.id,
              label: `${eventName(v.event)}, ${v.event.on}`,
            })),
          ]}
          onChange={(corrects) => {
            set({ corrects });
          }}
          help={t("admin.events.record_events.events_are_never_changed_to")}
        />
      )}
      <div className={styles.actions}>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy || !ready}>
          {t("admin.events.record_events.add_the_event")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone(false);
          }}
          isDisabled={busy}
        >
          {t("admin.events.record_events.cancel")}
        </Button>
      </div>
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </fieldset>
  );
}

function Who(props: { readonly event: CollectionEvent }) {
  const heads = useRecordHeads(props.event.agentId === undefined ? [] : [props.event.agentId]);
  const id = props.event.agentId;
  if (id !== undefined) {
    const head = heads.get(id);
    const title = head?.title ?? t("admin.events.record_events.a_person_or_organization");
    const siteId = head?.siteId ?? null;
    const href = siteId === null ? undefined : recordPath(siteId, id);
    return (
      <>
        {t("admin.events.record_events.by")}{" "}
        {href === undefined ? title : <TextLink href={href}>{title}</TextLink>}
      </>
    );
  }
  return props.event.by === undefined ? null : (
    <>{t("admin.events.record_events.by_by", { by: props.event.by })}</>
  );
}

export function RecordEvents(props: {
  readonly recordId: string;
  readonly canAdd: boolean;
  readonly userId?: string | undefined;
}) {
  const enc = encodeURIComponent(props.recordId);
  const list = useQuery({
    queryKey: eventsKey(props.recordId),
    queryFn: () =>
      api<{ events: readonly CollectionEventView[] }>(`/api/records/${enc}/events`).then(
        (reply) => reply.events,
      ),
    retry: false,
  });
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  if (list.data === undefined) return null;
  const events = list.data;
  const byId = new Map(events.map((v) => [v.event.id, v.event]));
  const corrected = new Set(
    events.map((v) => v.event.corrects).filter((c): c is string => c !== undefined),
  );
  const titleId = `events-${props.recordId}`;

  return (
    <RecordPanel
      titleId={titleId}
      title={t("admin.events.record_events.events")}
      status={t("records.panel.count", { count: events.length })}
    >
      <p className={styles.meta}>{t("admin.events.record_events.what_was_done_to_it")}</p>
      {events.length === 0 ? (
        <p className={styles.meta}>{t("admin.events.record_events.no_events_recorded_yet")}</p>
      ) : (
        <ul aria-label={t("admin.events.record_events.events")}>
          {events.map((v) => {
            const e = v.event;
            const target = e.corrects === undefined ? undefined : byId.get(e.corrects);
            return (
              <li key={e.id}>
                <strong>{eventName(e)}</strong>, {e.on} <Who event={e} />
                {e.outcome === undefined ? null : <>: {e.outcome}</>}
                {corrected.has(e.id) ? (
                  <>
                    {" "}
                    <span className={styles.meta}>
                      {t("admin.events.record_events.put_right_by_a_later_event")}
                    </span>
                  </>
                ) : null}
                {target === undefined ? null : (
                  <div className={styles.meta}>
                    {t("admin.events.record_events.puts_right_target_on", {
                      target: eventName(target),
                      on: target.on,
                    })}
                  </div>
                )}
                {e.note === undefined ? null : <div>{e.note}</div>}
                <div className={styles.meta}>
                  {t("admin.events.record_events.written_down_recorded_at_what", {
                    recordedAt: v.recordedAt.slice(0, 10),
                    what:
                      props.userId !== undefined && v.recordedBy === props.userId
                        ? t("admin.events.record_events.by_you")
                        : "",
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {added ? <p role="status">{t("admin.events.record_events.event_added")}</p> : null}
      {!props.canAdd ? null : adding ? (
        <AddEvent
          recordId={props.recordId}
          events={events}
          onDone={(saved) => {
            setAdding(false);
            setAdded(saved);
          }}
        />
      ) : (
        <Button
          variant="secondary"
          onPress={() => {
            setAdded(false);
            setAdding(true);
          }}
        >
          {t("admin.events.record_events.add_an_event")}
        </Button>
      )}
    </RecordPanel>
  );
}
