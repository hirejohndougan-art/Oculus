/**
 * Working on a set's records together (T-147d; the routes are T-147b and
 * T-147c1, D-353): change one field across them, or publish or withdraw
 * them. Both always preview first, ten records at a time, and save only the
 * records the person ticks, at the version the preview showed; the server
 * saves each through the ordinary save or publish (its checks, the approval
 * step) and answers record by record. A batch edit's undo restores what
 * the save answered; publishing's undo is withdrawing, and the reverse.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, StatePill, TextInput } from "../records/controls";
import { placeText, type PageUses } from "../records/PageUses";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { StageBatchPanel } from "../stages/StageBatch";
import { LabelPrinter } from "../storage/Labels";
import { t } from "../i18n";
import { setKey, type SetView } from "./queries";
import {
  DEFAULT_CALL_SIZE,
  afterUndo,
  callSizeOf,
  sendInCalls,
  withSteps,
  type UndoBatch,
  type UndoStep,
} from "./batch-calls";

interface Issue {
  readonly path: readonly (string | number)[];
  readonly code: string;
  readonly message: string;
}

interface Change {
  readonly field: string;
  readonly before: unknown;
  readonly after: unknown;
}

export interface EditPreviewRow {
  readonly id: string;
  readonly title: string;
  readonly version: number;
  readonly editable: boolean;
  readonly changes: readonly Change[];
  readonly issues: readonly Issue[];
}

export interface StatePreviewRow {
  readonly id: string;
  readonly title: string;
  readonly version: number;
  readonly state: string;
  readonly applies: boolean;
  readonly permitted: boolean;
  /** Pages and exhibits that would lose it (T-207i). */
  readonly usedOn?: PageUses;
}

interface Preview<Row> {
  readonly rows: readonly Row[];
  readonly total: number;
  readonly next?: string;
  /** How many records the server takes in a call (S-425). */
  readonly limit?: number;
}

type ApplyResult =
  | { readonly id: string; readonly outcome: "saved"; readonly from: number; readonly to: number }
  | { readonly id: string; readonly outcome: "proposed"; readonly changeId: string }
  | {
      readonly id: string;
      readonly outcome: "unchanged" | "published" | "withdrawn" | "restored";
    }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] }
  /** The call's time ran out first (S-424); the screen sends it again, and shows this only if it never got through. */
  | { readonly id: string; readonly outcome: "not_reached" };

type Op = "set" | "clear" | "add" | "replace";

const OPS: readonly { id: Op; label: string }[] = [
  {
    id: "set",
    get label() {
      return t("admin.sets.batch_panels.set_it_to");
    },
  },
  {
    id: "add",
    get label() {
      return t("admin.sets.batch_panels.add_a_value_to_it_a");
    },
  },
  {
    id: "replace",
    get label() {
      return t("admin.sets.batch_panels.replace_text_in_it");
    },
  },
  {
    id: "clear",
    get label() {
      return t("admin.sets.batch_panels.clear_it");
    },
  },
];

const OUTCOME_LABELS: Readonly<Record<string, string>> = {
  get saved() {
    return t("admin.sets.batch_panels.saved");
  },
  get proposed() {
    return t("admin.sets.batch_panels.waiting_for_review");
  },
  get unchanged() {
    return t("admin.sets.batch_panels.already_so");
  },
  get published() {
    return t("admin.sets.batch_panels.published");
  },
  get withdrawn() {
    return t("admin.sets.batch_panels.withdrawn");
  },
  get restored() {
    return t("admin.sets.batch_panels.put_back");
  },
  get refused() {
    return t("admin.sets.batch_panels.not_saved");
  },
};

/** A value as people read it: text as written, anything else as JSON. */
export function shownValue(value: unknown): string {
  if (value === null || value === undefined) return t("admin.reports.reports.empty");
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function Tick(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly isDisabled?: boolean;
  readonly onChange: (v: boolean) => void;
}) {
  return (
    <CheckboxField
      isSelected={props.isSelected}
      onChange={props.onChange}
      isDisabled={props.isDisabled === true}
    >
      <CheckboxButton>
        <span aria-hidden="true">{props.isSelected ? "☑ " : "☐ "}</span>
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

function Results(props: {
  readonly results: readonly ApplyResult[];
  readonly titles: ReadonlyMap<string, string>;
}) {
  return (
    <ul aria-label={t("admin.sets.batch_panels.what_happened")}>
      {props.results.map((r) => (
        <li key={r.id}>
          {props.titles.get(r.id) ?? r.id}:{" "}
          {r.outcome === "not_reached"
            ? t("batch.not_reached")
            : (OUTCOME_LABELS[r.outcome] ?? r.outcome)}
          {r.outcome === "refused" ? ` (${r.issues.map((i) => i.message).join(" ")})` : null}
        </li>
      ))}
    </ul>
  );
}

export function BatchPanels(props: { readonly siteId: string; readonly set: SetView }) {
  if (props.set.records.length === 0) return null;
  return (
    <>
      <EditPanel siteId={props.siteId} set={props.set} />
      <StatePanel siteId={props.siteId} set={props.set} />
      <StageBatchPanel siteId={props.siteId} set={props.set} />
      {/* Labels for the set's records, books' spine and pocket labels too (T-149d). */}
      <LabelPrinter
        title={t("labels.set_title")}
        locationIds={[]}
        recordIds={props.set.records.map((r) => r.id)}
        fileName={props.set.name}
        books
      />
    </>
  );
}

function EditPanel(props: { readonly siteId: string; readonly set: SetView }) {
  const { siteId, set } = props;
  const queries = useQueryClient();
  const templates = useTemplates(siteId);
  const [field, setField] = useState("");
  const [op, setOp] = useState<Op>("set");
  const [value, setValue] = useState("");
  const [find, setFind] = useState("");
  const [anyCase, setAnyCase] = useState(false);
  const [wholeWords, setWholeWords] = useState(false);
  const [asJson, setAsJson] = useState(false);
  const [reason, setReason] = useState("");
  // With the edit it is a preview of: that one is saved, never what was typed since (S-2000).
  const [looked, setLooked] = useState<
    { readonly edit: Record<string, unknown>; readonly reply: Preview<EditPreviewRow> } | undefined
  >();
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [results, setResults] = useState<readonly ApplyResult[] | undefined>();
  const [batches, setBatches] = useState<readonly UndoBatch[]>([]);
  const undo = batches.at(-1)?.steps ?? [];
  const [undone, setUndone] = useState<readonly ApplyResult[] | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  // How many records the server takes in a call, from its last preview (S-425).
  const [callSize, setCallSize] = useState(DEFAULT_CALL_SIZE);

  const fieldOptions = [
    ...new Map(
      (templates.data ?? []).flatMap((t) =>
        t.template.fields.map((f) => [f.key, { id: f.key, label: `${f.label} (${f.key})` }]),
      ),
    ).values(),
  ].sort((a, b) => a.label.localeCompare(b.label));

  const edit = (): Record<string, unknown> | string => {
    if (field === "") return t("admin.sets.batch_panels.choose_a_field");
    if (op === "clear") return { field, op };
    if (op === "replace") {
      return {
        field,
        op,
        find,
        value,
        ...(anyCase ? { matchCase: false } : {}),
        ...(wholeWords ? { wholeWords: true } : {}),
      };
    }
    if (!asJson) return { field, op, value };
    try {
      return { field, op, value: JSON.parse(value) as unknown };
    } catch {
      return t("admin.sets.batch_panels.the_value_isn_t_json_untick");
    }
  };
  const preview =
    looked !== undefined && JSON.stringify(looked.edit) === JSON.stringify(edit())
      ? looked.reply
      : undefined;

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };

  const look = (after: string | undefined, history: (string | undefined)[]) =>
    attempt(async () => {
      const e = edit();
      if (typeof e === "string") {
        setProblem(e);
        return;
      }
      const reply = await api<Preview<EditPreviewRow>>(
        `/api/sets/${encodeURIComponent(set.id)}/batch-edit/preview`,
        {
          method: "POST",
          site: siteId,
          body: { edits: [e], ...(after === undefined ? {} : { after }) },
        },
      );
      setLooked({ edit: e, reply });
      setCallSize(callSizeOf(reply.limit));
      setPages(history);
      setResults(undefined);
      setTicked(
        new Set(
          reply.rows
            .filter((r) => r.editable && r.changes.length > 0 && r.issues.length === 0)
            .map((r) => r.id),
        ),
      );
    });

  const apply = () =>
    attempt(async () => {
      if (looked === undefined || preview === undefined) return;
      const e = looked.edit;
      const records = preview.rows
        .filter((r) => ticked.has(r.id))
        .map((r) => ({ id: r.id, version: r.version }));
      setResults([]);
      setUndone(undefined);
      const undoSteps = (done: readonly ApplyResult[]): UndoStep[] =>
        done.flatMap((r): UndoStep[] =>
          r.outcome === "saved"
            ? [{ id: r.id, from: r.from, to: r.to }]
            : r.outcome === "proposed"
              ? [{ id: r.id, changeId: r.changeId }]
              : [],
        );
      let shown: readonly ApplyResult[] = [];
      let made = batches;
      try {
        await sendInCalls(
          records,
          callSize,
          async (chunk) =>
            (
              await api<{ results: ApplyResult[] }>(
                `/api/sets/${encodeURIComponent(set.id)}/batch-edit/apply`,
                {
                  method: "POST",
                  site: siteId,
                  body: {
                    edits: [e],
                    records: chunk,
                    ...(reason.trim() === "" ? {} : { reason: reason.trim() }),
                  },
                },
              )
            ).results,
          (done) => {
            // What each call did is shown and can be undone even if a later call fails.
            shown = [...shown, ...done];
            made = withSteps(made, { edit: JSON.stringify(e), field }, undoSteps(done));
            setResults(shown);
            setBatches(made);
          },
        );
      } finally {
        await queries.invalidateQueries({ queryKey: setKey(siteId, set.id) });
      }
    });

  const takeBack = (confirmMadePublic: boolean) =>
    attempt(async () => {
      let left = batches;
      const out: ApplyResult[] = [];
      await sendInCalls(
        undo,
        callSize,
        async (steps) =>
          (
            await api<{ results: ApplyResult[] }>(
              `/api/sets/${encodeURIComponent(set.id)}/batch-edit/undo`,
              {
                method: "POST",
                site: siteId,
                body: {
                  steps,
                  ...(confirmMadePublic ? { confirmMadePublic: [batches.at(-1)?.field] } : {}),
                },
              },
            )
          ).results,
        (done) => {
          // A step the calls had no time for (S-424) was sent again above; a refused one stays to be taken back.
          out.push(...done);
          left = afterUndo(left, done);
          setUndone([...out]);
          setBatches(left);
        },
      );
    });

  const titles = new Map([
    ...set.records.map((r) => [r.id, r.title] as const),
    ...(preview?.rows ?? []).map((r) => [r.id, r.title] as const),
  ]);
  const needsPublicConfirm =
    undone?.some(
      (r) => r.outcome === "refused" && r.issues.some((i) => i.code === "public_field_restored"),
    ) === true;

  return (
    <section className={styles.panel} aria-labelledby="batch-edit-title">
      <h2 id="batch-edit-title" className={styles.sectionTitle}>
        {t("admin.sets.batch_panels.change_a_field_across_the")}
      </h2>
      <p className={styles.meta}>{t("admin.sets.batch_panels.each_record_is_saved_on")}</p>
      <div className={styles.grid}>
        <Choice
          label={t("admin.sets.batch_panels.field")}
          value={field}
          onChange={setField}
          options={fieldOptions}
        />
        <Choice
          label={t("admin.sets.batch_panels.change")}
          value={op}
          onChange={(v) => {
            setOp(v as Op);
          }}
          options={OPS.map((o) => ({ id: o.id, label: o.label }))}
        />
        {op === "replace" ? (
          <TextInput
            label={t("admin.sets.batch_panels.find_exactly_as_written")}
            value={find}
            onChange={setFind}
          />
        ) : null}
        {op === "replace" ? (
          <Tick
            label={t("admin.sets.batch_panels.any_case")}
            isSelected={anyCase}
            onChange={setAnyCase}
          />
        ) : null}
        {op === "replace" ? (
          <Tick
            label={t("admin.sets.batch_panels.whole_words_only")}
            isSelected={wholeWords}
            onChange={setWholeWords}
          />
        ) : null}
        {op === "clear" ? null : (
          <TextInput
            label={
              op === "replace"
                ? t("admin.sets.batch_panels.replace_with")
                : t("admin.sets.batch_panels.value")
            }
            value={value}
            onChange={setValue}
          />
        )}
        {op === "set" || op === "add" ? (
          <Tick
            label={t("admin.sets.batch_panels.the_value_is_json_for")}
            isSelected={asJson}
            onChange={setAsJson}
          />
        ) : null}
        <TextInput
          label={t("admin.sets.batch_panels.why_for_the_change_log")}
          value={reason}
          onChange={setReason}
        />
      </div>
      <Button
        variant="secondary"
        isDisabled={busy}
        onPress={() => void look(undefined, [undefined])}
      >
        {t("admin.sets.batch_panels.preview_the_change")}
      </Button>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {preview === undefined ? null : (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>
                {t("admin.sets.batch_panels.preview_rows_number_of_the_total", {
                  rows: preview.rows.length,
                  total: preview.total,
                  pages: pages.length,
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.sets.batch_panels.save")}</th>
                  <th scope="col">{t("admin.sets.batch_panels.record")}</th>
                  <th scope="col">{t("admin.sets.batch_panels.before")}</th>
                  <th scope="col">{t("admin.sets.batch_panels.after")}</th>
                  <th scope="col">{t("admin.sets.batch_panels.notes")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Tick
                        label={t("admin.sets.batch_panels.save_title", { title: r.title })}
                        isSelected={ticked.has(r.id)}
                        isDisabled={!r.editable || r.changes.length === 0}
                        onChange={(on) => {
                          const next = new Set(ticked);
                          if (on) next.add(r.id);
                          else next.delete(r.id);
                          setTicked(next);
                        }}
                      />
                    </td>
                    <td>{r.title}</td>
                    <td>{r.changes.map((c) => shownValue(c.before)).join("; ")}</td>
                    <td>
                      {r.changes.length === 0
                        ? t("admin.sets.batch_panels.no_change")
                        : r.changes.map((c) => shownValue(c.after)).join("; ")}
                    </td>
                    <td>
                      {r.editable ? null : t("admin.sets.batch_panels.you_may_only_read_this")}
                      {r.issues.map((i) => i.message).join(" ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={busy || ticked.size === 0}
              onPress={() => void apply()}
            >
              {t("admin.sets.batch_panels.save_the_n_ticked_records", { ticked: ticked.size })}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy || pages.length <= 1}
              onPress={() => {
                const back = pages.slice(0, -1);
                void look(back.at(-1), back);
              }}
            >
              {t("admin.sets.batch_panels.previous_page")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy || preview.next === undefined}
              onPress={() => void look(preview.next, [...pages, preview.next])}
            >
              {t("admin.sets.batch_panels.next_page")}
            </Button>
          </div>
        </>
      )}
      {results === undefined ? null : <Results results={results} titles={titles} />}
      {undo.length > 0 ? (
        <Button variant="secondary" isDisabled={busy} onPress={() => void takeBack(false)}>
          {t("admin.sets.batch_panels.undo_this_batch_n_records", { undo: undo.length })}
        </Button>
      ) : null}
      {undone === undefined ? null : <Results results={undone} titles={titles} />}
      {needsPublicConfirm && undo.length > 0 ? (
        <>
          <Note tone="amber">{t("admin.sets.batch_panels.putting_some_records_back_would")}</Note>
          <Button variant="primary" isDisabled={busy} onPress={() => void takeBack(true)}>
            {t("admin.sets.batch_panels.undo_anyway_and_publish_the")}
          </Button>
        </>
      ) : null}
    </section>
  );
}

/** The pages and exhibits a withdrawn record would leave (T-207i), in a table's cell. */
function UsedOn(props: { readonly found: PageUses }) {
  const { uses, unnamed } = props.found;
  const hidden = unnamed.reduce((sum, one) => sum + one.count, 0);
  return (
    <>
      <span>{t("records.page_uses.short")}</span>
      <ul>
        {uses.map((use) => (
          <li key={`${use.siteId} ${use.id}`}>{placeText(use)}</li>
        ))}
        {hidden === 0 ? null : <li>{t("records.page_uses.unnamed", { count: hidden })}</li>}
      </ul>
    </>
  );
}

function StatePanel(props: { readonly siteId: string; readonly set: SetView }) {
  const { siteId, set } = props;
  const queries = useQueryClient();
  const [action, setAction] = useState<"publish" | "withdraw">("publish");
  const [preview, setPreview] = useState<Preview<StatePreviewRow> | undefined>();
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [results, setResults] = useState<readonly ApplyResult[] | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [callSize, setCallSize] = useState(DEFAULT_CALL_SIZE);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };

  const look = (
    which: "publish" | "withdraw",
    after: string | undefined,
    history: (string | undefined)[],
  ) =>
    attempt(async () => {
      const reply = await api<Preview<StatePreviewRow>>(
        `/api/sets/${encodeURIComponent(set.id)}/batch-state/preview`,
        {
          method: "POST",
          site: siteId,
          body: { action: which, ...(after === undefined ? {} : { after }) },
        },
      );
      setPreview(reply);
      setCallSize(callSizeOf(reply.limit));
      setPages(history);
      setConfirming(false);
      setResults(undefined);
      setTicked(new Set(reply.rows.filter((r) => r.applies && r.permitted).map((r) => r.id)));
    });

  const apply = () =>
    attempt(async () => {
      if (preview === undefined) return;
      const records = preview.rows
        .filter((r) => ticked.has(r.id))
        .map((r) => ({ id: r.id, version: r.version }));
      setResults([]);
      setConfirming(false);
      let shown: readonly ApplyResult[] = [];
      try {
        await sendInCalls(
          records,
          callSize,
          async (chunk) =>
            (
              await api<{ results: ApplyResult[] }>(
                `/api/sets/${encodeURIComponent(set.id)}/batch-state/apply`,
                { method: "POST", site: siteId, body: { action, records: chunk, confirm: true } },
              )
            ).results,
          (done) => {
            shown = [...shown, ...done];
            setResults(shown);
          },
        );
      } finally {
        await queries.invalidateQueries({ queryKey: setKey(siteId, set.id) });
      }
    });

  const titles = new Map((preview?.rows ?? []).map((r) => [r.id, r.title] as const));
  const verb =
    action === "publish"
      ? t("admin.sets.batch_panels.publish")
      : t("admin.sets.batch_panels.withdraw");

  return (
    <section className={styles.panel} aria-labelledby="batch-state-title">
      <h2 id="batch-state-title" className={styles.sectionTitle}>
        {t("admin.sets.batch_panels.publish_or_withdraw_the_set")}
      </h2>
      <p className={styles.meta}>{t("admin.sets.batch_panels.each_record_goes_through_its")}</p>
      <Choice
        label={t("admin.sets.batch_panels.what_to_do")}
        value={action}
        isDisabled={busy}
        onChange={(v) => {
          const next = v === "withdraw" ? "withdraw" : "publish";
          setAction(next);
          setPreview(undefined);
          setResults(undefined);
        }}
        options={[
          { id: "publish", label: t("admin.sets.batch_panels.publish_them_on_the_public_sites") },
          {
            id: "withdraw",
            label: t("admin.sets.batch_panels.withdraw_them_from_the_public_sites"),
          },
        ]}
      />
      <Button
        variant="secondary"
        isDisabled={busy}
        onPress={() => void look(action, undefined, [undefined])}
      >
        {t("admin.sets.batch_panels.preview")}
      </Button>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {preview === undefined ? null : (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>
                {t("admin.sets.batch_panels.rows_number_of_the_total_number", {
                  rows: preview.rows.length,
                  total: preview.total,
                  pages: pages.length,
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{verb}</th>
                  <th scope="col">{t("admin.sets.batch_panels.record")}</th>
                  <th scope="col">{t("admin.sets.batch_panels.now")}</th>
                  <th scope="col">{t("admin.sets.batch_panels.notes")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Tick
                        label={`${verb} ${r.title}`}
                        isSelected={ticked.has(r.id)}
                        isDisabled={!r.applies || !r.permitted}
                        onChange={(on) => {
                          const next = new Set(ticked);
                          if (on) next.add(r.id);
                          else next.delete(r.id);
                          setTicked(next);
                        }}
                      />
                    </td>
                    <td>{r.title}</td>
                    <td>
                      <StatePill state={r.state} />
                    </td>
                    <td>
                      {!r.applies
                        ? action === "publish"
                          ? t("admin.sets.batch_panels.already_published")
                          : t("admin.sets.batch_panels.not_published")
                        : r.permitted
                          ? null
                          : t("admin.sets.batch_panels.you_may_not_publish_or")}
                      {r.usedOn === undefined ? null : <UsedOn found={r.usedOn} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.actions}>
            {confirming ? (
              <>
                <Note tone="amber">
                  {action === "publish"
                    ? t("admin.sets.batch_panels.this_puts_n_records_on_the", {
                        ticked: ticked.size,
                      })
                    : t("admin.sets.batch_panels.this_takes_n_records_off_the", {
                        ticked: ticked.size,
                      })}
                </Note>
                <Button variant="primary" isDisabled={busy} onPress={() => void apply()}>
                  {t("admin.sets.batch_panels.yes_verb_them", { verb: verb.toLowerCase() })}
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    setConfirming(false);
                  }}
                >
                  {t("admin.sets.batch_panels.not_now")}
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                isDisabled={busy || ticked.size === 0}
                onPress={() => {
                  setConfirming(true);
                }}
              >
                {t("admin.sets.batch_panels.verb_the_n_ticked_records", {
                  verb,
                  ticked: ticked.size,
                })}
              </Button>
            )}
            <Button
              variant="secondary"
              isDisabled={busy || pages.length <= 1}
              onPress={() => {
                const back = pages.slice(0, -1);
                void look(action, back.at(-1), back);
              }}
            >
              {t("admin.sets.batch_panels.previous_page")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy || preview.next === undefined}
              onPress={() => void look(action, preview.next, [...pages, preview.next])}
            >
              {t("admin.sets.batch_panels.next_page")}
            </Button>
          </div>
        </>
      )}
      {results === undefined ? null : <Results results={results} titles={titles} />}
    </section>
  );
}
