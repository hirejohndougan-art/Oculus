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
import { t } from "../i18n";
import { tx } from "../tx";

/** The most records one move names (the server's `MAX_OMEKA_MOVE_RECORDS`). */
export const OMEKA_MOVE_LIMIT = 100;

/**
 * The nine fields' labels, as core's `OMEKA_DETAIL_FIELDS` names them (a
 * test keeps the two in step; the admin doesn't load core).
 */
export const OMEKA_FIELD_LABELS: Readonly<Record<string, string>> = {
  get identifier() {
    return t("admin.settings.omeka_details.identifier");
  },
  get resource_type() {
    return t("admin.settings.omeka_details.type");
  },
  get format() {
    return t("admin.settings.omeka_details.format");
  },
  get language() {
    return t("admin.settings.omeka_details.language");
  },
  get publisher() {
    return t("admin.settings.omeka_details.publisher");
  },
  get spatial() {
    return t("admin.settings.omeka_details.place_covered");
  },
  get temporal() {
    return t("admin.settings.omeka_details.time_period");
  },
  get rights_holder() {
    return t("admin.settings.omeka_details.rights_holder");
  },
  get subject_uri() {
    return t("admin.settings.omeka_details.subject_heading_lcsh");
  },
};

/** Why a line stays in the notes (core's `KeptReason`), in words. */
export const KEPT_REASONS: Readonly<Record<string, string>> = {
  get no_field() {
    return t("admin.settings.omeka_details.the_template_has_no_field_for");
  },
  get not_public() {
    return t("admin.settings.omeka_details.that_field_is_staff_only_in");
  },
  get wrong_kind() {
    return t("admin.settings.omeka_details.that_field_is_of_another_kind");
  },
  get unreadable() {
    return t("admin.settings.omeka_details.a_value_doesn_t_fit_the");
  },
  get one_value() {
    return t("admin.settings.omeka_details.the_field_takes_one_value_and");
  },
  get has_value() {
    return t("admin.settings.omeka_details.the_field_takes_one_value_and_2");
  },
};

/** What happened to a record, in words (`saved`, `proposed`, … or a refusal's code). */
export const MOVE_OUTCOMES: Readonly<Record<string, string>> = {
  get saved() {
    return t("admin.settings.omeka_details.moved");
  },
  get proposed() {
    return t("admin.settings.omeka_details.proposed_waits_for_a_reviewer_before");
  },
  get unchanged() {
    return t("admin.settings.omeka_details.nothing_left_to_move");
  },
  get version_conflict() {
    return t("admin.settings.omeka_details.not_moved_it_was_changed_after");
  },
  get waiting_for_review() {
    return t("admin.settings.omeka_details.not_moved_a_change_of_it");
  },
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
  readonly fieldsHeld: readonly string[];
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
  const back = (
    <TextLink href={`/settings/templates/${key}`}>
      {t("admin.settings.omeka_details.back_to_the_template")}
    </TextLink>
  );
  const refusedWith =
    plan.error instanceof ApiError ? issuesOf(plan.error.body).map((i) => i.code) : [];
  if (
    !known ||
    (plan.error instanceof ApiError && plan.error.status === 404) ||
    refusedWith.includes("unknown_template")
  ) {
    return (
      <Note tone="amber">
        {tx("admin.settings.omeka_details.there_is_no_template_with_that", {
          organizationName: me.organizationName,
          link: (
            <TextLink href="/settings/templates">
              {t("admin.settings.omeka_details.back_to_the_templates")}
            </TextLink>
          ),
        })}
      </Note>
    );
  }
  if (plan.error instanceof ApiError && plan.error.code === "not_permitted") {
    return (
      <Note tone="amber">
        {tx("admin.settings.omeka_details.only_system_managers_can_move_the", { back })}
      </Note>
    );
  }
  if (refusedWith.includes("not_staff_notes")) {
    return (
      <Note tone="blue">
        {tx("admin.settings.omeka_details.this_template_has_no_staff_only", { back })}
      </Note>
    );
  }
  if (plan.data === undefined) {
    return plan.error === null ? (
      <p role="status">{t("admin.settings.omeka_details.loading")}</p>
    ) : (
      <Problems error={plan.error} />
    );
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
  const reauth = useReauthenticated(t("admin.settings.omeka_details.to_move_the_omeka_details_to"));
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
            <TextLink href={`/settings/templates/${key}`}>
              {"← "}
              {t("admin.settings.omeka_details.back_to_the_template")}
            </TextLink>
            <h2 className={records.sectionTitle}>
              {t("admin.settings.omeka_details.omeka_details_for_key", { key })}
            </h2>
            <p className={records.meta}>
              {t("admin.settings.omeka_details.items_copied_from_omeka_kept")}
            </p>
            <p className={records.meta}>
              {t("admin.settings.omeka_details.template_version_template_version_notes_field", {
                templateVersion: plan.templateVersion,
                notesField: plan.notesField,
              })}
            </p>
          </div>

          <div aria-live="polite">{moved === undefined ? null : <MovedNote moved={moved} />}</div>
          {conflict ? (
            <div role="alert">
              <Note tone="amber">
                {t("admin.settings.omeka_details.the_template_or_a_record")}{" "}
                <Button variant="link" onPress={planAgain}>
                  {t("admin.settings.omeka_details.plan_again")}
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
            <Note tone="blue">{t("admin.settings.omeka_details.nothing_to_move_no_record")}</Note>
          ) : (
            <section aria-labelledby="omeka-template">
              <h3 id="omeka-template" className={records.sectionTitle}>
                {t("admin.settings.omeka_details.the_template")}
              </h3>
              <dl>
                <FieldList
                  title={t("admin.settings.omeka_details.public_fields_to_add")}
                  keys={plan.fieldsToAdd}
                />
                <FieldList
                  title={t("admin.settings.omeka_details.dublin_core_terms_to_add")}
                  keys={plan.mappingToAdd.map((e) => e.field)}
                />
                <FieldList
                  title={t("admin.settings.starter_links.held_records_still_hold_values")}
                  keys={plan.fieldsHeld}
                />
                <FieldList
                  title={t("admin.settings.omeka_details.left_alone_a_field_of")}
                  keys={plan.fieldsInTheWay}
                />
                <FieldList
                  title={t("admin.settings.omeka_details.public_but_not_in_dublin")}
                  keys={plan.unmappedFields}
                />
              </dl>
              {plan.mappingStored ? null : (
                <Note tone="amber">
                  {t("admin.settings.omeka_details.this_template_has_no_dublin")}{" "}
                  <TextLink href={`/settings/templates/${key}/dublin-core`}>
                    {t("admin.settings.omeka_details.dublin_core")}
                  </TextLink>
                </Note>
              )}
            </section>
          )}
        </div>

        {plan.records.length === 0 ? null : (
          <div className={records.panel}>
            <h3 className={records.sectionTitle}>
              {t("admin.settings.omeka_details.records_records_number", {
                records: plan.records.length,
              })}
            </h3>
            <p className={records.meta}>
              {t("admin.settings.omeka_details.tick_the_records_to_move_up", {
                OMEKA_MOVE_LIMIT,
                selected: selected.size,
                movableCount,
              })}
            </p>
            <ol
              className={styles.fieldList}
              aria-label={t("admin.settings.omeka_details.records_whose_notes_name_omeka")}
            >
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
          <h3 className={records.sectionTitle}>{t("admin.settings.omeka_details.move")}</h3>
          <p className={records.meta}>
            {t("admin.settings.omeka_details.published_records_show_the_moved")}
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
                ? t("admin.settings.omeka_details.add_the_fields_only")
                : t("admin.settings.omeka_details.move_the_details_of_n_records", {
                    records: body.records.length,
                  })}
            </Button>
            <TextLink href={`/settings/templates/${key}`}>
              {t("admin.settings.omeka_details.back_to_the_template")}
            </TextLink>
          </div>
          <ConfirmPanel
            isOpen={asking}
            title={t("admin.settings.omeka_details.move_the_omeka_details")}
            confirmLabel={t("admin.settings.omeka_details.move_them")}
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
                ? t("admin.settings.omeka_details.the_template_has_every_field")
                : t("admin.settings.omeka_details.the_template_gains_n_public_fields", {
                    fieldsToAdd: plan.fieldsToAdd.length,
                    fieldsToAdd2: plan.fieldsToAdd.map(fieldName).join(", "),
                  })}{" "}
              {body.records.length === 0
                ? t("admin.settings.omeka_details.no_record_is_moved")
                : t("admin.settings.omeka_details.n_records_move_the_values_listed", {
                    records: body.records.length,
                  })}
            </p>
            {plan.mappingToAdd.length === 0 ? null : (
              <p>
                {t("admin.settings.omeka_details.dublin_core_gains_mapping_to_add", {
                  mappingToAdd: plan.mappingToAdd
                    .map((e) =>
                      t("admin.settings.omeka_details.field_as_term", {
                        field: fieldName(e.field),
                        term: e.term,
                      }),
                    )
                    .join(", "),
                })}
              </p>
            )}
            {body.records.length === 0 ? null : (
              <ul aria-label={t("admin.settings.omeka_details.records_to_move")}>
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
          label={t("admin.settings.omeka_details.title_record_id_version_version", {
            title,
            recordId: r.recordId,
            version: r.version,
          })}
          isSelected={props.isSelected && movable(r)}
          isDisabled={props.isDisabled}
          onChange={props.onChange}
        />
        {r.waitingForReview ? (
          <p className={records.meta}>{t("admin.settings.omeka_details.a_change_of_it_already")}</p>
        ) : null}
        {r.mentionsOmeka ? null : (
          <p className={records.meta}>
            {t("admin.settings.omeka_details.its_notes_don_t_mention")}
          </p>
        )}
        {r.moves.length === 0 ? null : (
          <dl aria-label={t("admin.settings.omeka_details.moves_to_public_fields")}>
            {r.moves.map((m) => (
              <div key={m.field}>
                <dt>{fieldName(m.field)}</dt>
                <dd>{m.values.map(valueText).join("; ")}</dd>
              </div>
            ))}
          </dl>
        )}
        {r.kept.length === 0 ? null : (
          <ul aria-label={t("admin.settings.omeka_details.stays_in_the_staff_notes")}>
            {r.kept.map((k) => (
              <li key={`${String(k.line)}-${k.field}`}>
                {t("admin.settings.omeka_details.line_line_field_stays_in_the", {
                  line: k.line,
                  field: fieldName(k.field),
                  reason: KEPT_REASONS[k.reason] ?? k.reason,
                })}
              </li>
            ))}
          </ul>
        )}
        {!r.changes ? (
          <p className={records.meta}>
            {t("admin.settings.omeka_details.nothing_of_it_would_move")}
          </p>
        ) : r.moves.length === 0 ? (
          <p className={records.meta}>
            {t("admin.settings.omeka_details.its_notes_repeat_values_its")}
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
      {t("admin.settings.omeka_details.done")}
      {moved.fieldsAdded.length === 0
        ? ""
        : ` ${t("admin.settings.omeka_details.fields_added_fields_added", { fieldsAdded: moved.fieldsAdded.map(fieldName).join(", ") })}`}
      {` ${t("admin.settings.omeka_details.moved_count_number_waiting_for_a", { count: count("saved"), count2: count("proposed") })}`}
      {count("unchanged") === 0
        ? ""
        : ` ${t("admin.settings.omeka_details.nothing_left_to_move_count_number", { count: count("unchanged") })}`}
      {other.length === 0 ? null : (
        <>
          {` ${t("admin.settings.omeka_details.not_moved")}`}
          <ul className={records.issues}>
            {other.map((r) => (
              <li key={r.recordId}>
                {r.recordId}:{" "}
                {MOVE_OUTCOMES[r.outcome] ??
                  t("admin.settings.omeka_details.not_moved_outcome", { outcome: r.outcome })}
              </li>
            ))}
          </ul>
        </>
      )}
    </Note>
  );
}
