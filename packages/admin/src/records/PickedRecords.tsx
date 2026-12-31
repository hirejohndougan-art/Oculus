/**
 * Several records at once in the Items list (S-3510; John, 2026-12-30:
 * "There is no option to select multiples or do things like publish, draft,
 * delete, or change attributes to multiples at a time"). Each action first
 * asks the server what it would do, says it, and only then does it, in calls
 * as big as the server takes. One that is refused is named with why and stays
 * ticked. A changed field or a filing can be undone; what is deleted waits
 * in Deleted records.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { DEFAULT_CALL_SIZE, callSizeOf, sendInCalls, type UndoStep } from "../sets/batch-calls";
import settings from "../settings/Settings.module.css";
import { RecordPicker, type Picked } from "./RecordPicker";
import { Choice, TextInput } from "./controls";
import { useTemplates } from "./queries";
import records from "./Records.module.css";
import styles from "./PickedRecords.module.css";

export interface PickedRecord {
  readonly id: string;
  readonly title: string;
}

type Action = "publish" | "draft" | "edit" | "file" | "hide" | "show" | "delete";
type FilesAnswer = "delete" | "keep";
type Op = "set" | "add" | "clear";

interface Result {
  readonly id: string;
  readonly outcome: string;
  readonly issues?: readonly { readonly code: string; readonly message: string }[];
  readonly usedOn?: unknown;
  readonly scans?: number;
  readonly files?: number;
  readonly canKeep?: boolean;
  readonly media?: number;
  readonly from?: number;
  readonly to?: number;
  readonly changeId?: string;
}

/** What is to be done, as it was asked: what is typed afterwards never changes it. */
interface Plan {
  readonly action: Action;
  readonly these: readonly PickedRecord[];
  readonly body: Readonly<Record<string, unknown>>;
  /** The field an edit changes, for its undo. */
  readonly field?: string;
}
interface Asked {
  readonly plan: Plan;
  readonly would: readonly Result[];
}

const ORDER: readonly Action[] = ["publish", "draft", "edit", "file", "hide", "show", "delete"];
/** Outcomes that changed nothing and need no saying one by one. */
const SAME = new Set(["unchanged"]);
const failed = (r: Result) => r.outcome === "refused" || r.outcome === "not_reached";

function Refused(props: {
  readonly results: readonly Result[];
  readonly titles: ReadonlyMap<string, string>;
}) {
  return (
    <ul className={styles.list}>
      {props.results.map((r) => (
        <li key={r.id}>
          <strong>{props.titles.get(r.id) ?? r.id}</strong>:{" "}
          {r.outcome === "not_reached"
            ? t("batch.not_reached")
            : (r.issues ?? []).map((i) => i.message).join(" ")}
        </li>
      ))}
    </ul>
  );
}

/** Every field of the organization's templates; they are asked for only once a field is to be changed. */
function FieldChoice(props: {
  readonly siteId: string;
  readonly value: string;
  readonly onChange: (field: string) => void;
}) {
  const templates = useTemplates(props.siteId);
  const fields = [
    ...new Map(
      (templates.data ?? []).flatMap(({ template }) =>
        template.fields.map((f) => [f.key, { id: f.key, label: `${f.label} (${f.key})` }]),
      ),
    ).values(),
  ].sort((a, b) => a.label.localeCompare(b.label));
  return (
    <Choice
      label={t("admin.sets.batch_panels.field")}
      value={props.value}
      onChange={props.onChange}
      options={[{ id: "", label: t("admin.sets.batch_panels.choose_a_field") }, ...fields]}
    />
  );
}

export default function PickedRecords(props: {
  readonly siteId: string;
  /** Those on the screen now. */
  readonly shown: readonly PickedRecord[];
  readonly picked: ReadonlyMap<string, string>;
  readonly onPick: (picked: ReadonlyMap<string, string>) => void;
}) {
  const { siteId, shown, picked, onPick } = props;
  const queries = useQueryClient();
  const [form, setForm] = useState<"edit" | "file">();
  const [field, setField] = useState("");
  const [op, setOp] = useState<Op>("set");
  const [value, setValue] = useState("");
  const [unit, setUnit] = useState<Picked>();
  const [asked, setAsked] = useState<Asked>();
  const [came, setCame] = useState<{ readonly plan: Plan; readonly results: readonly Result[] }>();
  const [undo, setUndo] = useState<{
    readonly steps: readonly UndoStep[];
    readonly field: string;
  }>();
  const [undone, setUndone] = useState<readonly Result[]>();
  const [at, setAt] = useState<{ readonly done: number; readonly of: number }>();
  const [problem, setProblem] = useState<string>();
  const callSize = useRef(DEFAULT_CALL_SIZE);
  const panel = useRef<HTMLDivElement>(null);
  const busy = at !== undefined;
  const all = shown.length > 0 && shown.every((r) => picked.has(r.id));
  const some = shown.some((r) => picked.has(r.id));
  const elsewhere = picked.size - shown.filter((r) => picked.has(r.id)).length;

  // What is asked opens under the buttons: the focus goes to it.
  useEffect(() => {
    if (asked !== undefined || form !== undefined) panel.current?.focus();
  }, [asked, form]);

  const clear = () => {
    setForm(undefined);
    setAsked(undefined);
    setCame(undefined);
    setUndo(undefined);
    setUndone(undefined);
    setProblem(undefined);
  };

  /** Sends them in calls, showing how far it is; what was done before a failure is kept. */
  const send = async (
    path: string,
    items: readonly { readonly id: string }[],
    body: (chunk: readonly { readonly id: string }[]) => object,
  ): Promise<readonly Result[]> => {
    const results: Result[] = [];
    setAt({ done: 0, of: items.length });
    try {
      await sendInCalls(
        items,
        callSize.current,
        async (chunk) => {
          const reply = await api<{ results: Result[]; limit?: number }>(path, {
            method: "POST",
            site: siteId,
            body: body(chunk),
          });
          if (reply.limit !== undefined) callSize.current = callSizeOf(reply.limit);
          return reply.results;
        },
        (done) => {
          results.push(...done);
          setAt({ done: results.length, of: items.length });
        },
      );
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setAt(undefined);
    }
    return results;
  };
  const act = (plan: Plan, more: object) =>
    send("/api/picked-records", plan.these, (chunk) => ({
      action: plan.action,
      recordIds: chunk.map((r) => r.id),
      ...plan.body,
      ...more,
    }));

  const look = async (action: Action, body: Plan["body"] = {}, changed?: string) => {
    clear();
    const plan: Plan = {
      action,
      these: [...picked].map(([id, title]) => ({ id, title })),
      body,
      ...(changed === undefined ? {} : { field: changed }),
    };
    const would = await act(plan, { check: true });
    // Stopped partway: nothing was changed, and nothing is asked on half an answer.
    if (would.length === plan.these.length) setAsked({ plan, would });
  };

  const readAgain = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: ["items"] }),
      queries.invalidateQueries({ queryKey: ["record"] }),
    ]);

  const run = async ({ plan, would }: Asked, files?: FilesAnswer) => {
    clear();
    const may = new Set(would.filter((r) => r.outcome.startsWith("would_")).map((r) => r.id));
    const these = plan.these.filter((r) => may.has(r.id));
    const confirm = plan.action === "edit" || plan.action === "file" ? {} : { confirm: true };
    const results = await act(
      { ...plan, these },
      { ...confirm, ...(files === undefined ? {} : { files }) },
    );
    setCame({ plan, results: [...results, ...would.filter(failed)] });
    const steps = results.flatMap((r): UndoStep[] =>
      r.outcome === "saved" && r.from !== undefined && r.to !== undefined
        ? [{ id: r.id, from: r.from, to: r.to }]
        : r.outcome === "proposed" && r.changeId !== undefined
          ? [{ id: r.id, changeId: r.changeId }]
          : [],
    );
    if (steps.length > 0) setUndo({ steps, field: plan.field ?? "" });
    if (plan.action === "delete") {
      const gone = new Set(results.filter((r) => r.outcome === "deleted").map((r) => r.id));
      onPick(new Map([...picked].filter(([id]) => !gone.has(id))));
    }
    await readAgain();
  };

  const takeBack = async (sure: boolean) => {
    if (undo === undefined) return;
    setProblem(undefined);
    const results = await send("/api/picked-records/undo", undo.steps, (steps) => ({
      steps,
      ...(sure ? { confirmMadePublic: [undo.field] } : {}),
    }));
    const back = new Set(results.filter((r) => !failed(r)).map((r) => r.id));
    const left = undo.steps.filter((s) => !back.has(s.id));
    setUndo(left.length === 0 ? undefined : { ...undo, steps: left });
    setUndone(results);
    setCame(undefined);
    await readAgain();
  };

  const titles = new Map([
    ...picked,
    ...(came?.plan.these ?? asked?.plan.these ?? []).map((r) => [r.id, r.title] as const),
  ]);

  const would = asked?.would ?? [];
  const can = would.filter((r) => r.outcome.startsWith("would_"));
  const cannot = would.filter(failed);
  const same = would.filter((r) => SAME.has(r.outcome));
  const used = can.filter((r) => r.usedOn !== undefined);
  const withFiles = can.filter((r) => (r.scans ?? 0) + (r.files ?? 0) > 0);
  const media = can.reduce((n, r) => n + (r.media ?? 0), 0);
  const done = came?.results.filter((r) => !failed(r) && !SAME.has(r.outcome)) ?? [];
  const waiting = done.filter((r) => r.outcome === "proposed");
  const left = came?.results.filter(failed) ?? [];
  const publicUndo = undone?.some((r) => r.issues?.some((i) => i.code === "public_field_restored"));

  const cancel = (
    <Button variant="secondary" onPress={clear}>
      {t("picked.leave")}
    </Button>
  );

  return (
    <>
      {/* With none to tick, only what came of the last ones is still said. */}
      {shown.length === 0 && picked.size === 0 ? null : (
        <div
          className={styles.together}
          data-some={picked.size > 0}
          role="group"
          aria-label={t("picked.group")}
        >
          <CheckboxField
            isSelected={all}
            isIndeterminate={some && !all}
            isDisabled={busy || shown.length === 0}
            onChange={(on) => {
              clear();
              const next = new Map(picked);
              for (const r of shown) {
                if (on) next.set(r.id, r.title);
                else next.delete(r.id);
              }
              onPick(next);
            }}
          >
            <CheckboxButton className={settings.check}>
              <span className={settings.box} aria-hidden="true" />
              {t("picked.select_page", { count: shown.length })}
            </CheckboxButton>
          </CheckboxField>
          {picked.size === 0 ? (
            <span className={records.meta}>{t("picked.hint")}</span>
          ) : (
            <>
              <span className={records.meta} aria-live="polite">
                {elsewhere === 0
                  ? t("picked.selected", { count: picked.size })
                  : t("picked.selected_elsewhere", { count: picked.size, elsewhere })}
              </span>
              {ORDER.map((action) => (
                <Button
                  key={action}
                  variant="secondary"
                  isDisabled={busy}
                  expanded={asked?.plan.action === action || form === action}
                  onPress={() => {
                    if (action === "edit" || action === "file") {
                      clear();
                      setForm(action);
                    } else void look(action);
                  }}
                >
                  {t(`picked.${action}`)}
                </Button>
              ))}
              <Button
                variant="link"
                isDisabled={busy}
                onPress={() => {
                  clear();
                  onPick(new Map());
                }}
              >
                {t("picked.clear")}
              </Button>
            </>
          )}
        </div>
      )}

      <div aria-live="polite">
        {at === undefined ? null : <p className={records.meta}>{t("picked.working", { ...at })}</p>}
        {came !== undefined && done.length - waiting.length > 0 ? (
          <Note tone="green">
            {t(`picked.${came.plan.action}_done`, { count: done.length - waiting.length })}{" "}
            {came.plan.action === "delete" ? (
              <TextLink href="/deleted-records">{t("picked.see_deleted")}</TextLink>
            ) : null}
          </Note>
        ) : null}
        {waiting.length > 0 ? (
          <Note tone="blue">{t("picked.waiting", { count: waiting.length })}</Note>
        ) : null}
        {came !== undefined && came.results.length > 0 && done.length === 0 && left.length === 0 ? (
          <Note tone="blue">{t("picked.nothing")}</Note>
        ) : null}
        {undone === undefined || undone.every(failed) ? null : (
          <Note tone="green">
            {t("picked.undone", { count: undone.filter((r) => !failed(r)).length })}
          </Note>
        )}
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {left.length === 0 ? null : (
        <Note tone="amber" alert>
          {t("picked.left", { count: left.length })}
          <Refused results={left} titles={titles} />
        </Note>
      )}
      {publicUndo === true ? (
        <Note tone="amber" alert>
          {t("picked.undo_public")}{" "}
          <Button variant="secondary" isDisabled={busy} onPress={() => void takeBack(true)}>
            {t("picked.undo_anyway")}
          </Button>
        </Note>
      ) : undone?.some(failed) === true ? (
        <Note tone="amber" alert>
          {t("picked.not_undone")}
          <Refused results={undone.filter(failed)} titles={titles} />
        </Note>
      ) : undo === undefined || busy || came === undefined ? null : (
        <div className={styles.buttons}>
          <Button variant="secondary" onPress={() => void takeBack(false)}>
            {t("picked.undo", { count: undo.steps.length })}
          </Button>
        </div>
      )}

      {form === undefined ? null : (
        <div
          ref={panel}
          tabIndex={-1}
          className={styles.asking}
          role="group"
          aria-label={t(`picked.${form}`)}
        >
          {form === "edit" ? (
            <div className={styles.fields}>
              <FieldChoice siteId={siteId} value={field} onChange={setField} />
              <Choice
                label={t("admin.sets.batch_panels.change")}
                value={op}
                onChange={(v) => {
                  setOp(v === "add" || v === "clear" ? v : "set");
                }}
                options={[
                  { id: "set", label: t("admin.sets.batch_panels.set_it_to") },
                  { id: "add", label: t("admin.sets.batch_panels.add_a_value_to_it_a") },
                  { id: "clear", label: t("admin.sets.batch_panels.clear_it") },
                ]}
              />
              {op === "clear" ? null : (
                <TextInput
                  label={t("admin.sets.batch_panels.value")}
                  value={value}
                  onChange={setValue}
                />
              )}
            </div>
          ) : (
            <RecordPicker
              label={t("picked.collection")}
              siteId={siteId}
              kinds={["archival_unit"]}
              value={unit}
              onChange={setUnit}
            />
          )}
          <div className={styles.buttons}>
            <Button
              variant="primary"
              isDisabled={
                busy ||
                (form === "file"
                  ? unit === undefined
                  : field === "" || (op !== "clear" && value.trim() === ""))
              }
              onPress={() => {
                if (form === "file") void look("file", { collectionId: unit?.id });
                else {
                  const edit = op === "clear" ? { field, op } : { field, op, value };
                  void look("edit", { edits: [edit] }, field);
                }
              }}
            >
              {t("picked.next")}
            </Button>
            {cancel}
          </div>
        </div>
      )}

      {asked === undefined ? null : (
        <div
          ref={panel}
          tabIndex={-1}
          className={styles.asking}
          role="group"
          aria-label={t(`picked.${asked.plan.action}`)}
        >
          <p role="status">
            <strong>
              {can.length === 0
                ? t("picked.none_can")
                : t(`picked.${asked.plan.action}_sure`, { count: can.length, media })}
            </strong>
          </p>
          {can.length === 0 ? null : (
            <ul className={styles.list}>
              {can.map((r) => (
                <li key={r.id}>{titles.get(r.id) ?? r.id}</li>
              ))}
            </ul>
          )}
          {can.length === 0 ? null : <p>{t(`picked.${asked.plan.action}_what`)}</p>}
          {used.length === 0 ? null : (
            <Note tone="amber">
              {t("picked.used", { count: used.length })}
              <ul className={styles.list}>
                {used.map((r) => (
                  <li key={r.id}>{titles.get(r.id) ?? r.id}</li>
                ))}
              </ul>
            </Note>
          )}
          {asked.plan.action === "delete" && withFiles.length > 0 ? (
            <p>{t("picked.delete_files", { count: withFiles.length })}</p>
          ) : null}
          {same.length === 0 ? null : (
            <p className={records.meta}>{t("picked.same", { count: same.length })}</p>
          )}
          {cannot.length === 0 ? null : (
            <Note tone="amber">
              {t("picked.cannot", { count: cannot.length })}
              <Refused results={cannot} titles={titles} />
            </Note>
          )}
          <div className={styles.buttons}>
            {can.length === 0 ? null : asked.plan.action === "delete" && withFiles.length > 0 ? (
              <>
                <Button variant="primary" onPress={() => void run(asked, "delete")}>
                  {t("picked.delete_with")}
                </Button>
                {withFiles.every((r) => r.canKeep === true) ? (
                  <Button variant="secondary" onPress={() => void run(asked, "keep")}>
                    {t("picked.delete_keep")}
                  </Button>
                ) : null}
              </>
            ) : (
              <Button variant="primary" onPress={() => void run(asked)}>
                {t(`picked.${asked.plan.action}_yes`)}
              </Button>
            )}
            {cancel}
          </div>
        </div>
      )}
    </>
  );
}
