/**
 * Settings › Templates › one template › Omeka details (S-222, D-306): the
 * admin's button for S-183's move (D-281). Copied Omeka items kept their
 * identifier, type, format, language, publisher, places, period, rights
 * holder and LCSH headings in the staff notes; the move adds public fields
 * for them and moves each named line there.
 *
 * The screen only shows the server's plan (`GET
 * /api/templates/:key/omeka-details`, which writes nothing) and sends back
 * which of the plan's records to move, each with the version the plan
 * showed, and the plan's template version (`POST`). It never sends a value
 * or a line of the notes: the server works out again what moves, moves only
 * whole lines naming one of the nine fields, leaves every other line of the
 * notes where it was, and refuses a template or record changed since the
 * plan (`version_conflict`). Each record is saved through the ordinary
 * record save with its reason, so its history keeps the version before the
 * move; a published record in an organization that reviews changes is
 * proposed instead and waits for a reviewer.
 *
 * Who: System settings is for system managers only, and the server checks
 * `catalog.definitions` itself. The move wants a recent sign-in (S-060a),
 * asked for in the page. At most 100 records a move (one-request mode's
 * time limit); after a move the plan is made again for the rest.
 *
 * Text from the server (titles, values, labels) is shown as text by React,
 * never as HTML; an address in a value is shown, never made a link.
 */
import { useRef, useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { useOutletContext, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { Problems, type SettingsContext } from "./Settings";
import { TEMPLATE_KEY, issuesOf } from "./templateForm";
import styles from "./Settings.module.css";

/** The most records one move names (the server's `MAX_OMEKA_MOVE_RECORDS`). */
export const OMEKA_MOVE_LIMIT = 100;

/**
 * The nine fields' labels, as core's `OMEKA_DETAIL_FIELDS` names them (a
 * test keeps the two in step; the admin doesn't load core).
 */
export const OMEKA_FIELD_LABELS: Readonly<Record<string, string>> = {
  identifier: "Identifier",
  resource_type: "Type",
  format: "Format",
  language: "Language",
  publisher: "Publisher",
  spatial: "Place covered",
  temporal: "Time period",
  rights_holder: "Rights holder",
  subject_uri: "Subject heading (LCSH)",
};

/** Why a line stays in the notes (core's `KeptReason`), in words. */
export const KEPT_REASONS: Readonly<Record<string, string>> = {
  no_field: "the template has no field for it",
  not_public: "that field is staff-only in this template",
  wrong_kind: "that field is of another kind in this template",
  unreadable: "a value doesn't fit the field, or the line holds a remark or another label as well",
  one_value: "the field takes one value and the line has several",
  has_value: "the field takes one value and already holds a different one",
};

/** What happened to a record, in words (`saved`, `proposed`, … or a refusal's code). */
export const MOVE_OUTCOMES: Readonly<Record<string, string>> = {
  saved: "Moved.",
  proposed: "Proposed: waits for a reviewer before the public sites show it.",
  unchanged: "Nothing left to move.",
  version_conflict: "Not moved: it was changed after the plan was made. Plan again.",
  waiting_for_review: "Not moved: a change of it already waits for review.",
};

export interface OmekaRecordPlan {
  readonly recordId: string;
  readonly title: string;
  readonly version: number;
  readonly waitingForReview: boolean;
  readonly mentionsOmeka: boolean;
  readonly moves: readonly { readonly field: string; readonly values: readonly unknown[] }[];
  readonly kept: readonly {
    readonly line: number;
    readonly field: string;
    readonly reason: string;
  }[];
  readonly changes: boolean;
}

export interface OmekaPlan {
  readonly templateKey: string;
  readonly templateVersion: number;
  readonly notesField: string;
  readonly fieldsToAdd: readonly string[];
  readonly fieldsInTheWay: readonly string[];
  readonly mappingToAdd: readonly { readonly field: string; readonly term: string }[];
  readonly unmappedFields: readonly string[];
  readonly mappingStored: boolean;
  readonly records: readonly OmekaRecordPlan[];
}

export interface OmekaMoved {
  readonly templateKey: string;
  readonly fieldsAdded: readonly string[];
  readonly templateVersion: number;
  readonly mappingAdded: readonly { readonly field: string; readonly term: string }[];
  readonly records: readonly {
    readonly recordId: string;
    readonly outcome: string;
    readonly fields: readonly string[];
  }[];
}

const fieldName = (key: string): string => OMEKA_FIELD_LABELS[key] ?? key;

/** A value as text: a link field's `{ url, label? }` as its label and address. */
export function valueText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const url = (value as Record<string, unknown>).url;
    const label = (value as Record<string, unknown>).label;
    if (typeof url === "string") {
      return typeof label === "string" && label !== "" ? `${label} (${url})` : url;
    }
  }
  return JSON.stringify(value);
}

/** A record the move may name: it has something to move and nothing waiting for review. */
export const movable = (r: OmekaRecordPlan): boolean => r.changes && !r.waitingForReview;

/**
 * The records ticked at first: movable ones whose notes mention Omeka, up
 * to the limit. One whose notes don't is likely not a copied item (D-281),
 * so the person ticks it themselves after reading its values. A record the
 * person unticked stays unticked when the plan is made again.
 */
export function firstSelection(
  plan: OmekaPlan,
  unticked: ReadonlySet<string> = new Set(),
): ReadonlySet<string> {
  return new Set(
    plan.records
      .filter((r) => movable(r) && r.mentionsOmeka && !unticked.has(r.recordId))
      .slice(0, OMEKA_MOVE_LIMIT)
      .map((r) => r.recordId),
  );
}

/** The move's body: the plan's template version and each ticked record at its shown version. */
export function moveBody(
  plan: OmekaPlan,
  selected: ReadonlySet<string>,
): {
  expectedTemplateVersion: number;
  records: { recordId: string; version: number }[];
} {
  return {
    expectedTemplateVersion: plan.templateVersion,
    records: plan.records
      .filter((r) => selected.has(r.recordId) && movable(r))
      .slice(0, OMEKA_MOVE_LIMIT)
      .map((r) => ({ recordId: r.recordId, version: r.version })),
  };
}

const planKey = (organizationId: string, key: string) =>
  ["omeka-details", organizationId, key] as const;

/** Settings › Templates › one template › Omeka details. */
export function OmekaDetailsScreen() {
  const { me } = useOutletContext<SettingsContext>();
  const { key = "" } = useParams();
  const known = TEMPLATE_KEY.test(key);
  // Kept here: the form is made again for each new plan, so its own state goes.
  const [moved, setMoved] = useState<OmekaMoved>();
  // Records the person unticked on this screen: not ticked again by a new plan.
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<unknown>();
  const plan = useQuery({
    queryKey: planKey(me.organizationId, key),
    queryFn: () => api<OmekaPlan>(`/api/templates/${key}/omeka-details`),
    enabled: known,
    // The ticks are made for one plan: a background refetch would drop them.
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const back = <TextLink href={`/settings/templates/${key}`}>Back to the template</TextLink>;
  const refusedWith =
    plan.error instanceof ApiError ? issuesOf(plan.error.body).map((i) => i.code) : [];
  if (
    !known ||
    (plan.error instanceof ApiError && plan.error.status === 404) ||
    refusedWith.includes("unknown_template")
  ) {
    return (
      <Note tone="amber">
        There is no template with that key in {me.organizationName}.{" "}
        <TextLink href="/settings/templates">Back to the templates</TextLink>
      </Note>
    );
  }
  if (plan.error instanceof ApiError && plan.error.code === "not_permitted") {
    return <Note tone="amber">Only system managers can move the Omeka details. {back}</Note>;
  }
  if (refusedWith.includes("not_staff_notes")) {
    return (
      <Note tone="blue">
        This template has no staff-only notes field called staff_notes, so there are no Omeka
        details to move from it. {back}
      </Note>
    );
  }
  if (plan.data === undefined) {
    return plan.error === null ? <p role="status">Loading…</p> : <Problems error={plan.error} />;
  }
  return (
    <MoveForm
      key={`${key}-${String(plan.data.templateVersion)}-${String(plan.dataUpdatedAt)}`}
      organizationId={me.organizationId}
      plan={plan.data}
      moved={moved}
      onMoved={setMoved}
      problem={problem}
      unticked={unticked}
      onUntick={(id, off) => {
        const next = new Set(unticked);
        if (off) next.add(id);
        else next.delete(id);
        setUnticked(next);
      }}
      onProblem={setProblem}
    />
  );
}

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly isDisabled: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <CheckboxField
      isSelected={props.isSelected}
      isDisabled={props.isDisabled}
      onChange={props.onChange}
    >
      <CheckboxButton className={styles.check}>
        <span className={styles.box} aria-hidden="true" />
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

function FieldList(props: { readonly title: string; readonly keys: readonly string[] }) {
  if (props.keys.length === 0) return null;
  return (
    <>
      <dt>{props.title}</dt>
      <dd>{props.keys.map(fieldName).join(", ")}</dd>
    </>
  );
}

function MoveForm(props: {
  readonly organizationId: string;
  readonly plan: OmekaPlan;
  readonly moved: OmekaMoved | undefined;
  readonly onMoved: (moved: OmekaMoved | undefined) => void;
  /** Kept above the form, which is made again for the new plan after a move. */
  readonly problem: unknown;
  readonly onProblem: (problem: unknown) => void;
  readonly unticked: ReadonlySet<string>;
  readonly onUntick: (recordId: string, unticked: boolean) => void;
}) {
  const { organizationId, plan } = props;
  const queries = useQueryClient();
  const [selected, setSelected] = useState<ReadonlySet<string>>(() =>
    firstSelection(plan, props.unticked),
  );
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const { problem } = props;
  // The ticks are kept when the confirmation opens and locked until it
  // closes, so the move (after a password form too) sends what the person
  // confirmed and nothing ticked or unticked since (S-222 review).
  const ticks = useRef(selected);
  const locked = busy || asking;
  const reauth = useReauthenticated("To move the Omeka details to public fields");
  const key = plan.templateKey;
  const movableCount = plan.records.filter(movable).length;
  const full = selected.size >= OMEKA_MOVE_LIMIT;
  const body = moveBody(plan, selected);
  const conflict = problem instanceof ApiError && problem.code === "version_conflict";

  function planAgain() {
    void queries.invalidateQueries({ queryKey: planKey(organizationId, key) });
  }

  async function move() {
    props.onProblem(undefined);
    props.onMoved(undefined);
    try {
      await reauth.run(async () => {
        setBusy(true);
        try {
          const done = await api<OmekaMoved>(`/api/templates/${key}/omeka-details`, {
            body: moveBody(plan, ticks.current),
          });
          props.onMoved(done);
          setAsking(false);
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setAsking(false);
          props.onProblem(error);
        } finally {
          setBusy(false);
        }
        // The plan is made again, after a refusal too (part of a move may
        // have been saved, such as the fields): the rest, and what changed.
        planAgain();
        await queries.invalidateQueries({ queryKey: ["system-template", organizationId, key] });
        await queries.invalidateQueries({ queryKey: ["dublin-core", organizationId, key] });
      });
    } catch (error) {
      props.onProblem(error);
    }
  }
  const problemLines =
    problem instanceof ApiError && problem.code !== "version_conflict"
      ? issuesOf(problem.body).map((i) => i.message)
      : [];

  const moved = props.moved;
  const nothing =
    plan.records.length === 0 && plan.fieldsToAdd.length === 0 && plan.mappingToAdd.length === 0;

  return (
    <>
      <div className={records.layout}>
        <div className={records.panel}>
          <div>
            <TextLink href={`/settings/templates/${key}`}>← Back to the template</TextLink>
            <h2 className={records.sectionTitle}>Omeka details for {key}</h2>
            <p className={records.meta}>
              Items copied from Omeka kept some details in their staff notes: the item&apos;s
              number, type, format, language, publisher, places, time period, rights holder and
              subject headings. Moving them adds public fields for these to the template and moves
              each line naming one of them out of the notes into its field. Every other line of the
              notes stays where it is and stays staff-only, the rights lines among them. A line
              whose values the public field already holds leaves the notes too. Each record keeps
              its earlier versions in its history.
            </p>
            <p className={records.meta}>
              Template version {plan.templateVersion} · notes field {plan.notesField}
            </p>
          </div>

          <div aria-live="polite">{moved === undefined ? null : <MovedNote moved={moved} />}</div>
          {conflict ? (
            <div role="alert">
              <Note tone="amber">
                The template or a record was changed after this plan was made, so nothing more was
                moved.{" "}
                <Button variant="link" onPress={planAgain}>
                  Plan again
                </Button>
              </Note>
            </div>
          ) : problem === undefined ? null : (
            <div role="alert">
              <Note tone="amber">
                {problemText(problem)}
                {problemLines.length === 0 ? null : (
                  <ul className={records.issues}>
                    {problemLines.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
              </Note>
            </div>
          )}

          {nothing ? (
            <Note tone="blue">
              Nothing to move: no record of this template names an Omeka detail in its staff notes,
              and the template has every field already.
            </Note>
          ) : (
            <section aria-labelledby="omeka-template">
              <h3 id="omeka-template" className={records.sectionTitle}>
                The template
              </h3>
              <dl>
                <FieldList title="Public fields to add" keys={plan.fieldsToAdd} />
                <FieldList
                  title="Dublin Core terms to add (fields no record holds a value in yet)"
                  keys={plan.mappingToAdd.map((e) => e.field)}
                />
                <FieldList
                  title="Left alone: a field of that name is staff-only or of another kind"
                  keys={plan.fieldsInTheWay}
                />
                <FieldList
                  title="Public but not in Dublin Core yet: map them yourself in Dublin Core settings"
                  keys={plan.unmappedFields}
                />
              </dl>
              {plan.mappingStored ? null : (
                <Note tone="amber">
                  This template has no Dublin Core mapping yet, so its records aren&apos;t shown on
                  any public site. The move adds no Dublin Core terms; set up the mapping first if
                  you want them.{" "}
                  <TextLink href={`/settings/templates/${key}/dublin-core`}>Dublin Core</TextLink>
                </Note>
              )}
            </section>
          )}
        </div>

        {plan.records.length === 0 ? null : (
          <div className={records.panel}>
            <h3 className={records.sectionTitle}>Records ({plan.records.length})</h3>
            <p className={records.meta}>
              Tick the records to move, up to {OMEKA_MOVE_LIMIT} at a time. Records whose notes
              don&apos;t mention Omeka are not ticked: their labels may mean something else, so read
              their values first. {selected.size} of {movableCount} ticked.
            </p>
            <ol className={styles.fieldList} aria-label="Records whose notes name Omeka details">
              {plan.records.map((r) => (
                <RecordPlan
                  key={r.recordId}
                  record={r}
                  isSelected={selected.has(r.recordId)}
                  isDisabled={locked || !movable(r) || (full && !selected.has(r.recordId))}
                  onChange={(on) => {
                    const next = new Set(selected);
                    if (on) next.add(r.recordId);
                    else next.delete(r.recordId);
                    props.onUntick(r.recordId, !on);
                    setSelected(next);
                  }}
                />
              ))}
            </ol>
          </div>
        )}

        <div className={records.panel}>
          <h3 className={records.sectionTitle}>Move</h3>
          <p className={records.meta}>
            Published records show the moved values on the public sites once saved. If your
            organization reviews changes, a published record&apos;s move waits for a reviewer
            instead.
          </p>
          <div className={records.actions}>
            <Button
              variant="primary"
              isDisabled={
                locked ||
                (body.records.length === 0 &&
                  plan.fieldsToAdd.length === 0 &&
                  plan.mappingToAdd.length === 0)
              }
              onPress={() => {
                ticks.current = selected;
                props.onProblem(undefined);
                setAsking(true);
              }}
            >
              {body.records.length === 0
                ? "Add the fields only"
                : `Move the details of ${String(body.records.length)} ${body.records.length === 1 ? "record" : "records"}`}
            </Button>
            <TextLink href={`/settings/templates/${key}`}>Back to the template</TextLink>
          </div>
          <ConfirmPanel
            isOpen={asking}
            title="Move the Omeka details?"
            confirmLabel="Move them"
            busy={busy}
            onConfirm={() => {
              void move();
            }}
            onCancel={() => {
              // A move waiting for the password form was for these ticks: dropped.
              reauth.cancel();
              setAsking(false);
            }}
          >
            <p>
              {plan.fieldsToAdd.length === 0
                ? "The template has every field already."
                : `The template gains ${String(plan.fieldsToAdd.length)} public ${plan.fieldsToAdd.length === 1 ? "field" : "fields"}: ${plan.fieldsToAdd.map(fieldName).join(", ")}.`}{" "}
              {body.records.length === 0
                ? "No record is moved."
                : `${String(body.records.length)} ${body.records.length === 1 ? "record moves" : "records move"} the values listed, as the plan shows them now; anything changed since is left alone.`}
            </p>
            {plan.mappingToAdd.length === 0 ? null : (
              <p>
                Dublin Core gains{" "}
                {plan.mappingToAdd.map((e) => `${fieldName(e.field)} as ${e.term}`).join(", ")}.
              </p>
            )}
            {body.records.length === 0 ? null : (
              <ul aria-label="Records to move">
                {plan.records
                  .filter((r) => body.records.some((b) => b.recordId === r.recordId))
                  .map((r) => (
                    <li key={r.recordId}>{r.title === "" ? r.recordId : r.title}</li>
                  ))}
              </ul>
            )}
          </ConfirmPanel>
        </div>
      </div>
      {reauth.form}
    </>
  );
}

function RecordPlan(props: {
  readonly record: OmekaRecordPlan;
  readonly isSelected: boolean;
  readonly isDisabled: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  const r = props.record;
  const title = r.title === "" ? r.recordId : r.title;
  return (
    <li className={styles.row} aria-label={title}>
      <div className={styles.grow}>
        <Check
          label={`${title} (${r.recordId}, version ${String(r.version)})`}
          isSelected={props.isSelected && movable(r)}
          isDisabled={props.isDisabled}
          onChange={props.onChange}
        />
        {r.waitingForReview ? (
          <p className={records.meta}>
            A change of it already waits for review, so it is left alone until that is decided.
          </p>
        ) : null}
        {r.mentionsOmeka ? null : (
          <p className={records.meta}>
            Its notes don&apos;t mention Omeka: check these are Omeka details before ticking it.
          </p>
        )}
        {r.moves.length === 0 ? null : (
          <dl aria-label="Moves to public fields">
            {r.moves.map((m) => (
              <div key={m.field}>
                <dt>{fieldName(m.field)}</dt>
                <dd>{m.values.map(valueText).join("; ")}</dd>
              </div>
            ))}
          </dl>
        )}
        {r.kept.length === 0 ? null : (
          <ul aria-label="Stays in the staff notes">
            {r.kept.map((k) => (
              <li key={`${String(k.line)}-${k.field}`}>
                Line {k.line} ({fieldName(k.field)}) stays in the staff notes:{" "}
                {KEPT_REASONS[k.reason] ?? k.reason}.
              </li>
            ))}
          </ul>
        )}
        {!r.changes ? (
          <p className={records.meta}>Nothing of it would move.</p>
        ) : r.moves.length === 0 ? (
          <p className={records.meta}>
            Its notes repeat values its public fields already hold: those lines leave the notes, and
            nothing new is shown.
          </p>
        ) : null}
      </div>
    </li>
  );
}

function MovedNote(props: { readonly moved: OmekaMoved }) {
  const { moved } = props;
  const count = (outcome: string) => moved.records.filter((r) => r.outcome === outcome).length;
  const other = moved.records.filter(
    (r) => r.outcome !== "saved" && r.outcome !== "proposed" && r.outcome !== "unchanged",
  );
  return (
    <Note tone="green">
      Done.
      {moved.fieldsAdded.length === 0
        ? ""
        : ` Fields added: ${moved.fieldsAdded.map(fieldName).join(", ")}.`}
      {` Moved: ${String(count("saved"))}. Waiting for a reviewer: ${String(count("proposed"))}.`}
      {count("unchanged") === 0 ? "" : ` Nothing left to move: ${String(count("unchanged"))}.`}
      {other.length === 0 ? null : (
        <>
          {" Not moved:"}
          <ul className={records.issues}>
            {other.map((r) => (
              <li key={r.recordId}>
                {r.recordId}: {MOVE_OUTCOMES[r.outcome] ?? `Not moved (${r.outcome}).`}
              </li>
            ))}
          </ul>
        </>
      )}
    </Note>
  );
}
