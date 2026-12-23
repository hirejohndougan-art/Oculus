/**
 * "Import a spreadsheet" (T-186): T-116's import one question at a time, on
 * the wizard framework (T-179). New records or changes; what the rows
 * describe; the file; what each column fills, with suggestions; the names
 * in it matched to records, places and terms; the first records as they
 * will look; the check, each problem with what to fix in the spreadsheet;
 * then drafts are made, or the changes the person ticked are saved.
 *
 * It has no rights or rules of its own: every step asks the same routes as
 * the full screen (sheets/SpreadsheetImport.tsx), and nothing is saved
 * before the review's button. The file stays in this page: an unfinished
 * wizard keeps the answers and asks for the file again.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useNavigate } from "react-router";
import { ApiError } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { Choice } from "../records/controls";
import { recordPath, type FieldTemplate } from "../records/model";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { BoxPlace } from "../sheets/BoxPlace";
import { SavedColumns, fitColumns } from "../sheets/SavedColumns";
import { SheetFiles } from "../sheets/SheetFiles";
import type { SheetHandover } from "../sheets/SpreadsheetImport";
import {
  ChangeList,
  PastUpdates,
  UpdateOutcome,
  UpdateSummary,
  saveUpdateRows,
  type UpdateResult,
} from "../sheets/SheetUpdate";
import {
  SHEET_LEVELS,
  downloadHeadings,
  kindsOf,
  mapsAny,
  planWholeUpdate,
  postSheet,
  sheetProblem,
  sheetTargets,
  type Plan,
  type RowPreview,
  type Saved,
  type SheetRequest,
  type UpdatePage,
} from "../sheets/sheetApi";
import { boxPlaces, useStorage } from "../storage/queries";
import { NamesStep, namesKey, namesText, type NamesReply } from "./ImportSheetNames";
import { Wizard } from "./Wizard";
import {
  EMPTY_SHEET,
  decodeSheet,
  encodeSheet,
  groupProblems,
  mapColumn,
  neededTarget,
  rowsText,
  settleColumns,
  sheetSteps,
  sourceOf,
  withTemplate,
  type SheetAnswers,
  type SheetColumn,
} from "./sheetAnswers";
import { WizardProblem } from "./model";

export const IMPORT_SHEET = "import-spreadsheet";

/** Everything read for one import, forgotten once it is saved. */
const SHEET = "sheet-wizard";
/** A reply for one file and set of answers stays right until they change. */
const KEPT = {
  retry: false,
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: 60 * 60_000,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;
/** The most problems listed at once. */
const MOST_PROBLEMS = 50;

type SetAnswers = Dispatch<SetStateAction<SheetAnswers>>;
interface ColumnsReply {
  readonly columns: readonly SheetColumn[];
  readonly rowCount: number;
}

function requestOf(siteId: string, a: SheetAnswers): SheetRequest {
  if (a.file === undefined || a.mode === "") {
    throw new WizardProblem(t("admin.sheet_wizard.file_first"));
  }
  return {
    siteId,
    file: a.file,
    templateKey: a.templateKey,
    kind: a.kind,
    mode: a.mode,
    level: a.level,
    mapping: a.columns,
    placeId: a.placeId,
    movedOn: a.movedOn === "" ? localToday() : a.movedOn,
    choices: a.choices,
  };
}

const columnsKey = (a: SheetAnswers) => [SHEET, "columns", sourceOf(a)] as const;
/** Which check the answers call for: any change to them is another check. */
const checkId = (a: SheetAnswers): string =>
  JSON.stringify([a.source, a.kind, a.level, a.columns, a.placeId, a.movedOn, a.choices]);
const checkKey = (a: SheetAnswers) => [SHEET, a.mode, checkId(a)] as const;
const isSettled = (a: SheetAnswers): boolean => a.source !== "" && a.source === sourceOf(a);

/** What the person agreed to about the check the answers call for now. */
function agreedOn(a: SheetAnswers): SheetAnswers["agreed"] {
  const check = checkId(a);
  return a.agreed.check === check ? a.agreed : { ...EMPTY_SHEET.agreed, check };
}

/** Whether a check of new records leaves nothing to decide. */
function mayCreate(plan: Plan | undefined, a: SheetAnswers): plan is Plan {
  if (plan === undefined || plan.boxes?.placeNeeded === true) return false;
  const { skipRefused, again } = agreedOn(a);
  return (
    plan.wouldCreate > 0 &&
    plan.wouldCreate <= (plan.limit ?? plan.wouldCreate) &&
    (plan.refused === 0 || skipRefused) &&
    (plan.alreadySaved == null || again)
  );
}

/** The rows an update saves: the ones that change something and weren't left out. */
function rowsToSave(page: UpdatePage | undefined, a: SheetAnswers) {
  if (page === undefined || page.boxes?.placeNeeded === true) return [];
  const leftOut = new Set(agreedOn(a).leftOut);
  return page.rows.filter((r) => r.status === "update" && !leftOut.has(r.row));
}

function FileStep(props: {
  readonly answers: SheetAnswers;
  readonly set: SetAnswers;
  readonly label?: string;
}) {
  const { answers: a, set } = props;
  return (
    <>
      {a.file === undefined ? (
        a.fileName === "" ? null : (
          <Note tone="blue">{t("admin.sheet_wizard.choose_again", { name: a.fileName })}</Note>
        )
      ) : (
        <p role="status">{t("admin.sheet_wizard.using", { name: a.file.name })}</p>
      )}
      <p>
        <label>
          {props.label ?? t("sheet.file")}{" "}
          <input
            type="file"
            accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file !== undefined) set((now) => ({ ...now, file, fileName: file.name }));
            }}
          />
        </label>
      </p>
    </>
  );
}

/** The file's columns, read once for each file and settled into the answers; or what is missing first. */
function WithColumns(props: {
  readonly siteId: string;
  readonly answers: SheetAnswers;
  readonly set: SetAnswers;
  readonly template: FieldTemplate | undefined;
  readonly children: (read: ColumnsReply) => ReactNode;
}) {
  const { siteId, answers: a, set, template } = props;
  const wanted = sourceOf(a);
  const ready = wanted !== "" && a.mode !== "" && template !== undefined;
  const read = useQuery({
    ...KEPT,
    queryKey: columnsKey(a),
    queryFn: () =>
      postSheet<ColumnsReply>("/columns", { ...requestOf(siteId, a), mapping: undefined }, [
        `mode=${a.mode}`,
      ]),
    enabled: ready,
  });
  const { data } = read;
  useEffect(() => {
    if (data === undefined || a.source === wanted) return;
    set((now) => {
      if (sourceOf(now) !== wanted || now.source === wanted) return now;
      const targets = new Set(sheetTargets(template, now.kind).map((x) => x.id));
      return settleColumns(now, data.columns, targets);
    });
  }, [data, a.source, wanted, set, template]);

  if (a.mode === "" || template === undefined) {
    return <Note tone="amber">{t("admin.sheet_wizard.earlier_first")}</Note>;
  }
  if (a.file === undefined) return <FileStep answers={a} set={set} />;
  if (read.isError) {
    return (
      <>
        <Note tone="amber" alert>
          {sheetProblem(read.error)}
        </Note>
        <FileStep answers={a} set={set} label={t("admin.sheet_wizard.another_file")} />
      </>
    );
  }
  if (data === undefined || a.source !== wanted) {
    return <p role="status">{t("admin.sheet_wizard.reading")}</p>;
  }
  return <>{props.children(data)}</>;
}

function ColumnsStep(props: {
  readonly siteId: string;
  readonly answers: SheetAnswers;
  readonly set: SetAnswers;
  readonly template: FieldTemplate | undefined;
  readonly read: ColumnsReply;
}) {
  const { answers: a, set, read } = props;
  const targets = sheetTargets(props.template, a.kind);
  const labels = new Map(targets.map((x) => [x.id, x.label]));
  const used = new Set(Object.values(a.columns));
  const fill = (heading: string, target: string) => {
    set((now) => ({ ...now, columns: mapColumn(now.columns, heading, target) }));
  };
  return (
    <>
      <p role="status">{t("admin.sheet_wizard.rows_read", { count: read.rowCount })}</p>
      {used.has(neededTarget(a.mode)) ? null : (
        <Note tone="amber">
          {a.mode === "update"
            ? t("admin.sheet_wizard.number_needed")
            : t("admin.sheet_wizard.title_needed")}
        </Note>
      )}
      <ul aria-label={t("sheet.columns")}>
        {read.columns.map((c) => {
          const guess = c.guess ?? c.target;
          return (
            <li key={c.heading}>
              <Choice
                label={c.heading}
                value={a.columns[c.heading] ?? ""}
                options={targets}
                onChange={(target) => {
                  fill(c.heading, target);
                }}
                help={
                  c.samples.length === 0
                    ? t("admin.sheet_wizard.column_empty")
                    : t("admin.sheet_wizard.samples", { samples: c.samples.join(" · ") })
                }
              />
              {guess === undefined ||
              a.columns[c.heading] !== undefined ||
              used.has(guess) ||
              !labels.has(guess) ? null : (
                <p>
                  {t("admin.sheet_wizard.guess", { label: labels.get(guess) ?? guess })}{" "}
                  <Button
                    variant="link"
                    aria-label={t("admin.sheet_wizard.guess_use_named", {
                      label: labels.get(guess) ?? guess,
                      heading: c.heading,
                    })}
                    onPress={() => {
                      fill(c.heading, guess);
                    }}
                  >
                    {t("admin.sheet_wizard.guess_use")}
                  </Button>
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <SavedColumns
        siteId={props.siteId}
        templateKey={a.templateKey}
        mode={a.mode === "update" ? "update" : "create"}
        kind={a.kind}
        level={a.kind === "archival_unit" && a.mode === "create" ? a.level : undefined}
        mapping={a.columns}
        onUse={(saved) => {
          const fitted = fitColumns(
            saved.mapping.columns,
            read.columns.map((c) => c.heading),
            new Set(targets.map((x) => x.id)),
          );
          set((now) => ({ ...now, columns: fitted.mapping }));
          return fitted.missing;
        }}
      />
    </>
  );
}

/** The check the answers call for, or what stands in its way. */
function useCheck<T extends Plan | UpdatePage>(
  siteId: string,
  a: SheetAnswers,
  work: (request: SheetRequest) => Promise<T>,
) {
  return useQuery({
    ...KEPT,
    queryKey: checkKey(a),
    queryFn: () => work(requestOf(siteId, a)),
    enabled: isSettled(a),
  });
}

function CheckState(props: {
  readonly check: { readonly isError: boolean; readonly error: unknown; refetch: () => unknown };
}) {
  return props.check.isError ? (
    <>
      <Note tone="amber" alert>
        {sheetProblem(props.check.error)}
      </Note>
      <Button variant="secondary" onPress={() => void props.check.refetch()}>
        {t("admin.sheet_wizard.check_again")}
      </Button>
    </>
  ) : (
    <p role="status">{t("admin.sheet_wizard.checking")}</p>
  );
}

function PreviewCard(props: { readonly record: RowPreview }) {
  const { record } = props;
  const lines: readonly (readonly [string, string])[] = [
    ...(record.numbers === undefined
      ? []
      : [[t("admin.sheets.target.number"), record.numbers.join(", ")] as const]),
    ...record.fields.map((f) => [f.label, f.text] as const),
    ...(record.container === undefined
      ? []
      : [[t("admin.sheets.boxes.title"), record.container] as const]),
    ...(record.files === undefined
      ? []
      : [[t("admin.sheet_wizard.preview_files"), record.files.join(", ")] as const]),
    ...(record.position === undefined
      ? []
      : [
          [
            t("admin.sheet_wizard.preview_position"),
            `${String(record.position.latitude)}, ${String(record.position.longitude)}`,
          ] as const,
        ]),
  ];
  return (
    <article className={styles.panel} aria-label={record.title}>
      <h3 className={styles.sectionTitle}>{record.title}</h3>
      <p className={styles.meta}>{t("sheet.row", { row: record.row })}</p>
      <dl>
        {lines.map(([label, text]) => (
          <div key={label} className={styles.pair}>
            <dt>{label}</dt>
            <dd style={{ whiteSpace: "pre-line" }}>{text}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function PreviewStep(props: { readonly siteId: string; readonly answers: SheetAnswers }) {
  const check = useCheck(props.siteId, props.answers, (r) => postSheet<Plan>("/plan", r));
  if (check.data === undefined) return <CheckState check={check} />;
  const records = check.data.preview ?? [];
  return records.length === 0 ? (
    <Note tone="amber">{t("admin.sheet_wizard.preview_none")}</Note>
  ) : (
    <>
      <p role="status">
        {t("admin.sheet_wizard.preview_count", {
          shown: records.length,
          total: check.data.wouldCreate,
        })}
      </p>
      {records.map((r) => (
        <PreviewCard key={r.row} record={r} />
      ))}
    </>
  );
}

/** The refused rows' problems, what to fix, and the way to bring the corrected file. */
function Problems(props: {
  readonly rows: Parameters<typeof groupProblems>[0];
  readonly template: FieldTemplate | undefined;
  readonly answers: SheetAnswers;
  readonly set: SetAnswers;
  readonly isChecking: boolean;
  readonly onAgain: () => void;
}) {
  const groups = groupProblems(props.rows, props.template);
  if (groups.length === 0) return null;
  return (
    <>
      <h3 className={styles.sectionTitle}>{t("admin.sheet_wizard.problems")}</h3>
      <ul aria-label={t("admin.sheet_wizard.problems")}>
        {groups.slice(0, MOST_PROBLEMS).map((g) => (
          <li key={`${g.message} ${String(g.rows[0])}`}>
            <strong>
              {g.column === undefined
                ? rowsText(g.rows)
                : t("admin.sheet_wizard.where", { rows: rowsText(g.rows), column: g.column })}
            </strong>
            : {g.message} {g.fix}
          </li>
        ))}
      </ul>
      {groups.length > MOST_PROBLEMS ? (
        <p>{t("admin.sheet_wizard.more_problems", { count: groups.length - MOST_PROBLEMS })}</p>
      ) : null}
      <FileStep
        answers={props.answers}
        set={props.set}
        label={t("admin.sheet_wizard.corrected_file")}
      />
      <Button variant="secondary" isDisabled={props.isChecking} onPress={props.onAgain}>
        {t("admin.sheet_wizard.check_again")}
      </Button>
    </>
  );
}

/** What a check says beside its problems: columns not read, formulas, a missing place. */
function CheckNotes(props: { readonly read: Plan | UpdatePage }) {
  const { read } = props;
  const skipped = read.skippedColumns;
  return (
    <>
      {read.boxes?.placeNeeded === true ? (
        <Note tone="amber">{t("admin.sheet_wizard.place_needed")}</Note>
      ) : null}
      {read.boxes === undefined || read.boxes.made.length === 0 ? null : (
        <p>
          {t("admin.sheets.boxes.made")}: {read.boxes.made.join("; ")}
        </p>
      )}
      {read.formulaLike.length === 0 ? null : (
        <Note tone="amber">{t("sheet.formulas", { count: read.formulaLike.length })}</Note>
      )}
      {skipped.length === 0 ? null : (
        <details>
          <summary>{t("sheet.not_read")}</summary>
          <ul>
            {skipped.map((c) => (
              <li key={c.column}>
                {c.column}: {c.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

interface CheckProps {
  readonly siteId: string;
  readonly answers: SheetAnswers;
  readonly set: SetAnswers;
  readonly template: FieldTemplate | undefined;
}

function Agree(props: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  return (
    <p>
      <label>
        <input
          type="checkbox"
          checked={props.checked}
          onChange={(event) => {
            props.onChange(event.currentTarget.checked);
          }}
        />{" "}
        {props.label}
      </label>
    </p>
  );
}

function CheckStep(props: CheckProps) {
  const { answers: a, set } = props;
  const check = useCheck(props.siteId, a, (r) => postSheet<Plan>("/plan", r));
  if (check.data === undefined) return <CheckState check={check} />;
  const plan = check.data;
  const agreed = agreedOn(a);
  const agree = (change: Partial<SheetAnswers["agreed"]>) => {
    set((now) => ({ ...now, agreed: { ...agreedOn(now), ...change } }));
  };
  const most = plan.limit ?? plan.wouldCreate;
  return (
    <>
      <p role="status">
        {t("sheet.summary", {
          total: plan.rowCount,
          create: plan.wouldCreate,
          refused: plan.refused,
        })}
      </p>
      {plan.refused === 0 ? <Note tone="green">{t("admin.sheet_wizard.no_problems")}</Note> : null}
      {plan.wouldCreate > most ? (
        <Note tone="amber">{t("admin.sheet_wizard.too_many", { most })}</Note>
      ) : null}
      <CheckNotes read={plan} />
      {plan.alreadySaved == null ? null : (
        <>
          <Note tone="amber">
            {t("sheet.already_saved", {
              day: plan.alreadySaved.lastSavedAt.slice(0, 10),
              count: plan.alreadySaved.created,
            })}
          </Note>
          <Agree
            label={t("sheet.save_again")}
            checked={agreed.again}
            onChange={(again) => {
              agree({ again });
            }}
          />
        </>
      )}
      <Problems
        rows={plan.rows}
        template={props.template}
        answers={a}
        set={set}
        isChecking={check.isFetching}
        onAgain={() => void check.refetch()}
      />
      {plan.refused === 0 || plan.wouldCreate === 0 ? null : (
        <Agree
          label={t("admin.sheet_wizard.skip_refused", {
            create: plan.wouldCreate,
            refused: plan.refused,
          })}
          checked={agreed.skipRefused}
          onChange={(skipRefused) => {
            agree({ skipRefused });
          }}
        />
      )}
    </>
  );
}

function ChangesStep(props: CheckProps) {
  const { answers: a, set } = props;
  const check = useCheck(props.siteId, a, planWholeUpdate);
  if (check.data === undefined) return <CheckState check={check} />;
  const page = check.data;
  return (
    <>
      <UpdateSummary page={page} />
      <CheckNotes read={page} />
      <ChangeList
        rows={page.rows.filter((r) => r.status === "update")}
        leftOut={new Set(agreedOn(a).leftOut)}
        onLeftOut={(rows) => {
          set((now) => ({ ...now, agreed: { ...agreedOn(now), leftOut: [...rows] } }));
        }}
      />
      <Problems
        rows={page.rows}
        template={props.template}
        answers={a}
        set={set}
        isChecking={check.isFetching}
        onAgain={() => void check.refetch()}
      />
    </>
  );
}

/** The done screen of new records: the ones to look at, and the files their rows name. */
function Made(props: {
  readonly siteId: string;
  readonly saved: Saved;
  readonly templateKey: string;
}) {
  const { siteId, saved } = props;
  const troubled = saved.rows.filter((r) => (r.problems ?? []).length > 0);
  return (
    <>
      {troubled.length === 0 ? null : (
        <ul aria-label={t("admin.sheets.troubled")}>
          {troubled.map((r) => {
            const path = r.recordId === undefined ? undefined : recordPath(siteId, r.recordId);
            return (
              <li key={r.row}>
                {t("sheet.row", { row: r.row })}: {(r.problems ?? []).join(" ")}{" "}
                {path === undefined ? null : (
                  <TextLink href={path}>{t("admin.sheets.update.open")}</TextLink>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <SheetFiles
        siteId={siteId}
        rows={saved.rows.filter((r) => r.recordId !== undefined)}
        saved
        existing={false}
        templateKey={props.templateKey}
      />
      <p>
        <TextLink href={`/sites/${siteId}`}>{t("admin.sheet_wizard.see_records")}</TextLink>
      </p>
    </>
  );
}

/** The done screen of an update: what was saved, the files, and the undo. */
function Updated(props: {
  readonly siteId: string;
  readonly page: UpdatePage;
  readonly results: readonly UpdateResult[];
  readonly problem?: string | undefined;
  readonly templateKey: string;
}) {
  const done = new Set(
    props.results
      .filter((r) => r.outcome !== "refused" && r.outcome !== "not_reached")
      .map((r) => r.row),
  );
  return (
    <>
      {props.problem === undefined ? null : (
        <Note tone="amber" alert>
          {t("admin.sheet_wizard.stopped", { problem: props.problem })}
        </Note>
      )}
      <UpdateOutcome siteId={props.siteId} results={props.results} />
      <SheetFiles
        siteId={props.siteId}
        rows={props.page.rows.filter((r) => r.status === "unchanged" || done.has(r.row))}
        saved
        existing
        templateKey={props.templateKey}
      />
      <PastUpdates siteId={props.siteId} />
    </>
  );
}

export function ImportSheet(props: { readonly siteId: string; readonly draftId?: string | null }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const templates = useTemplates(siteId);
  const storage = useStorage();
  if (templates.isPending) return <p role="status">{t("common.loading")}</p>;
  const usable = (templates.data ?? []).filter((x) => kindsOf(x.template).length > 0);
  const [first] = usable;
  if (first === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("sheet.heading")}</h1>
        <Note tone="amber">
          {templates.isError ? sheetProblem(templates.error) : t("sheet.no_template")}
        </Note>
      </>
    );
  }
  const templateOf = (a: SheetAnswers) => usable.find((x) => x.key === a.templateKey)?.template;
  const planOf = (a: SheetAnswers) => queries.getQueryData<Plan>(checkKey(a));
  const pageOf = (a: SheetAnswers) => queries.getQueryData<UpdatePage>(checkKey(a));
  /** The only template there is needs no question. */
  const initial =
    usable.length === 1 ? withTemplate(EMPTY_SHEET, first.key, first.template) : EMPTY_SHEET;

  function answerText(key: string, a: SheetAnswers): string {
    switch (key) {
      case "mode":
        return a.mode === "" ? "" : t(`admin.sheets.mode.${a.mode}`);
      case "template":
        return templateOf(a)?.label ?? "";
      case "kind":
        return a.kind === "" ? "" : t(`sheet.kind.${a.kind}`);
      case "level":
        return a.level;
      case "file":
        return a.file?.name ?? "";
      case "columns": {
        const filled = Object.keys(a.columns).length;
        const total = queries.getQueryData<ColumnsReply>(columnsKey(a))?.columns.length;
        return isSettled(a) && total !== undefined && mapsAny(a.columns, [neededTarget(a.mode)])
          ? t("admin.sheet_wizard.columns_used", { filled, total })
          : "";
      }
      case "boxes": {
        const places = storage.data === undefined ? [] : boxPlaces(storage.data);
        const place = places.find((p) => p.id === a.placeId)?.label;
        return place === undefined
          ? ""
          : `${place}, ${a.movedOn === "" ? localToday() : a.movedOn}`;
      }
      case "names":
        return namesText(
          queries.getQueryData<NamesReply>([SHEET, ...namesKey(a.source, a.columns)]),
          a.choices,
        );
      case "preview": {
        const plan = planOf(a);
        return plan === undefined
          ? ""
          : t("admin.sheet_wizard.new_records", { count: plan.wouldCreate });
      }
      case "check": {
        const plan = planOf(a);
        return mayCreate(plan, a)
          ? t("admin.sheet_wizard.check_done", { create: plan.wouldCreate, refused: plan.refused })
          : "";
      }
      default: {
        const { length } = rowsToSave(pageOf(a), a);
        return length === 0 ? "" : t("admin.sheet_wizard.changes_done", { count: length });
      }
    }
  }

  async function create(a: SheetAnswers) {
    const { skipRefused, again } = agreedOn(a);
    const more = [...(skipRefused ? ["skipRefused=1"] : []), ...(again ? ["again=1"] : [])];
    const saved = await postSheet<Saved>("", requestOf(siteId, a), more);
    if (saved.created === 0) {
      throw new WizardProblem(
        t("admin.sheet_wizard.none_saved", {
          problem: saved.rows.flatMap((r) => r.problems ?? [])[0] ?? "",
        }),
      );
    }
    return {
      title: t("admin.sheet_wizard.new_records", { count: saved.created }),
      madeWhat: "",
      after: <Made siteId={siteId} saved={saved} templateKey={a.templateKey} />,
    };
  }

  async function update(a: SheetAnswers) {
    const page = pageOf(a);
    const rows = rowsToSave(page, a);
    if (page === undefined) throw new WizardProblem(t("admin.sheet_wizard.look_again"));
    const request = requestOf(siteId, a);
    const done = await saveUpdateRows(rows, page.limit, (more) =>
      postSheet("/updates", request, [...more, `file=${encodeURIComponent(request.file.name)}`]),
    );
    if (done.results.length === 0) {
      throw new WizardProblem(done.problem ?? t("admin.sheet_wizard.look_again"));
    }
    await queries.invalidateQueries({ queryKey: ["sheet-updates", siteId] });
    const changed = done.results.filter((r) => r.outcome === "saved" || r.outcome === "proposed");
    return {
      title: t("admin.sheet_wizard.changed_records", { count: changed.length }),
      madeWhat: "",
      after: (
        <Updated
          siteId={siteId}
          page={page}
          results={done.results}
          problem={done.problem}
          templateKey={a.templateKey}
        />
      ),
    };
  }

  return (
    <Wizard<SheetAnswers>
      siteId={siteId}
      wizard={IMPORT_SHEET}
      title={t("sheet.heading")}
      lead={t("admin.sheet_wizard.lead")}
      steps={sheetSteps(initial, usable)}
      stepsFor={(a) => sheetSteps(a, usable)}
      initial={initial}
      draftId={props.draftId ?? undefined}
      decode={decodeSheet}
      encode={encodeSheet}
      label={(a) => (a.fileName === "" ? t("admin.sheet_wizard.unnamed") : a.fileName)}
      renderStep={(step, a, set) => {
        const template = templateOf(a);
        const withColumns = (children: (read: ColumnsReply) => ReactNode) => (
          <WithColumns siteId={siteId} answers={a} set={set} template={template}>
            {children}
          </WithColumns>
        );
        switch (step.key) {
          case "mode":
            return (
              <Choice
                label={t("admin.sheets.mode")}
                value={a.mode}
                options={(["create", "update"] as const).map((m) => ({
                  id: m,
                  label: t(`admin.sheets.mode.${m}`),
                }))}
                help={a.mode === "update" ? t("admin.sheets.mode.update_help") : undefined}
                onChange={(m) => {
                  set({ ...a, mode: m === "update" ? "update" : "create" });
                }}
              />
            );
          case "template":
            return (
              <Choice
                label={t("sheet.template")}
                value={a.templateKey}
                options={usable.map((x) => ({ id: x.key, label: x.template.label }))}
                onChange={(key) => {
                  set(withTemplate(a, key, usable.find((x) => x.key === key)?.template));
                }}
              />
            );
          case "kind":
            return (
              <Choice
                label={a.mode === "update" ? t("admin.sheets.kind_update") : t("sheet.kind")}
                value={a.kind}
                options={kindsOf(template).map((k) => ({ id: k, label: t(`sheet.kind.${k}`) }))}
                onChange={(kind) => {
                  set({ ...a, kind });
                }}
              />
            );
          case "level":
            return (
              <Choice
                label={t("sheet.level")}
                value={a.level}
                options={SHEET_LEVELS.map((l) => ({ id: l, label: l }))}
                onChange={(level) => {
                  set({ ...a, level });
                }}
              />
            );
          case "file":
            return (
              <>
                {a.file === undefined ? (
                  <FileStep answers={a} set={set} />
                ) : (
                  withColumns((read) => (
                    <>
                      <FileStep answers={a} set={set} />
                      <p>{t("admin.sheet_wizard.rows_read", { count: read.rowCount })}</p>
                    </>
                  ))
                )}
                {a.templateKey === "" ? null : (
                  <Button
                    variant="link"
                    onPress={() => {
                      void downloadHeadings(siteId, a.templateKey).catch(() => undefined);
                    }}
                  >
                    {t("sheet.download_template")}
                  </Button>
                )}
              </>
            );
          case "columns":
            return withColumns((read) => (
              <ColumnsStep siteId={siteId} answers={a} set={set} template={template} read={read} />
            ));
          case "boxes":
            return (
              <BoxPlace
                placeId={a.placeId}
                movedOn={a.movedOn === "" ? localToday() : a.movedOn}
                boxes={undefined}
                onPlace={(placeId) => {
                  set((now) => ({ ...now, placeId }));
                }}
                onDay={(movedOn) => {
                  set((now) => ({ ...now, movedOn }));
                }}
              />
            );
          case "names":
            return withColumns(() => (
              <NamesStep
                siteId={siteId}
                template={template}
                queryKey={[SHEET, ...namesKey(a.source, a.columns)]}
                read={() =>
                  postSheet<NamesReply>("/names", { ...requestOf(siteId, a), choices: undefined })
                }
                choices={a.choices}
                onAgain={() => {
                  for (const mode of ["create", "update"]) {
                    queries.removeQueries({ queryKey: [SHEET, mode] });
                  }
                }}
                onChoices={(change) => {
                  set((now) => ({ ...now, choices: change(now.choices) }));
                }}
              />
            ));
          case "preview":
            return withColumns(() => <PreviewStep siteId={siteId} answers={a} />);
          case "check":
            return withColumns(() => (
              <CheckStep siteId={siteId} answers={a} set={set} template={template} />
            ));
          default:
            return withColumns(() => (
              <ChangesStep siteId={siteId} answers={a} set={set} template={template} />
            ));
        }
      }}
      answerText={(step, a) => answerText(step.key, a)}
      fullForm={(a) => {
        const header = queries
          .getQueryData<ColumnsReply>(columnsKey(a))
          ?.columns.map((c) => c.heading);
        const fromWizard: SheetHandover = {
          ...(a.file === undefined ? {} : { file: a.file }),
          ...(header === undefined ? {} : { header }),
          templateKey: a.templateKey,
          kind: a.kind,
          level: a.level,
          mode: a.mode === "update" ? "update" : "create",
          mapping: a.columns,
          placeId: a.placeId,
          movedOn: a.movedOn,
          choices: a.choices,
        };
        void navigate(`/sites/${siteId}/import-spreadsheet`, { state: { fromWizard } });
      }}
      save={async (a) => {
        try {
          const done = await (a.mode === "update" ? update(a) : create(a));
          // The next import reads its file afresh, this one being saved now.
          queries.removeQueries({ queryKey: [SHEET] });
          return done;
        } catch (error) {
          if (error instanceof WizardProblem) throw error;
          if (error instanceof ApiError && [409, 413, 422].includes(error.status)) {
            // Something changed since the check: it must be looked at again.
            queries.removeQueries({ queryKey: checkKey(a) });
            throw new WizardProblem(
              Array.isArray(error.body.issues)
                ? sheetProblem(error)
                : t("admin.sheet_wizard.look_again"),
            );
          }
          throw new WizardProblem(sheetProblem(error));
        }
      }}
      saveLabel={t("admin.sheet_wizard.save")}
    />
  );
}
