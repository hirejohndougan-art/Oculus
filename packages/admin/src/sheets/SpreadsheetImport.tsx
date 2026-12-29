/**
 * Import a spreadsheet (T-116): choose a CSV or .xlsx file, the template and
 * the kind of record, and whether its rows make new drafts or update records
 * already here (found by ID number). Match the columns to fields (or take
 * saved ones, SavedColumns.tsx), read what would happen, then save. Nothing
 * is saved before the save button. New drafts never touch an existing
 * record; an update shows every change first and can be undone
 * (SheetUpdate.tsx). Files the rows name are added afterwards
 * (SheetFiles.tsx). The file is read by the server (nothing in it is run);
 * every cell is shown as text. Its own chunk, loaded when the screen is
 * opened.
 */
import { useState } from "react";
import { useLocation } from "react-router";
import { ApiError } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { AreaWizards } from "../wizard/AreaWizards";
import { Choice } from "../records/controls";
import { recordPath } from "../records/model";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { BoxPlace } from "./BoxPlace";
import { SavedColumns, fitColumns, type SavedMapping } from "./SavedColumns";
import { SheetFiles } from "./SheetFiles";
import { PastUpdates, UpdateChanges, type UpdateResult } from "./SheetUpdate";
import {
  BOX_TARGETS,
  SHEET_LEVELS,
  downloadHeadings,
  kindsOf,
  mapsAny,
  planWholeUpdate,
  postSheet,
  sheetProblem,
  sheetTargets,
  type FileRow,
  type Mapping,
  type Mode,
  type NameChoices,
  type Plan,
  type Saved,
  type SheetRequest,
  type UpdatePage,
} from "./sheetApi";

/** What the guided import hands over when the person takes the full screen instead (T-186). */
export interface SheetHandover {
  readonly file?: File;
  readonly templateKey: string;
  readonly kind: string;
  readonly level: string;
  readonly mode: Mode;
  readonly header?: readonly string[];
  readonly mapping: Mapping;
  readonly placeId: string;
  readonly movedOn: string;
  readonly choices: NameChoices;
}

function handover(state: unknown): SheetHandover | undefined {
  return typeof state === "object" && state !== null && "fromWizard" in state
    ? (state as { fromWizard: SheetHandover }).fromWizard
    : undefined;
}

export default function SpreadsheetImport(props: { readonly siteId: string }) {
  const templates = useTemplates(props.siteId);
  // Everything entered in the guided import, when it was left for this screen.
  const from = handover(useLocation().state);
  const [file, setFile] = useState<File | undefined>(from?.file);
  const [templateKey, setTemplateKey] = useState(from?.templateKey ?? "");
  const [kindChoice, setKindChoice] = useState(from?.kind ?? "");
  const [level, setLevel] = useState(from === undefined || from.level === "" ? "file" : from.level);
  const [plan, setPlan] = useState<Plan>();
  const [mapping, setMapping] = useState<Record<string, string>>({ ...from?.mapping });
  const [choices, setChoices] = useState<NameChoices>(from?.choices ?? {});
  const [skipRefused, setSkipRefused] = useState(false);
  const [again, setAgain] = useState(false);
  const [saved, setSaved] = useState<Saved>();
  const [mode, setMode] = useState<Mode>(from?.mode ?? "create");
  const [update, setUpdate] = useState<UpdatePage>();
  const [updated, setUpdated] = useState<readonly UpdateResult[]>();
  const [placeId, setPlaceId] = useState(from?.placeId ?? "");
  const [movedOn, setMovedOn] = useState(
    from === undefined || from.movedOn === "" ? localToday() : from.movedOn,
  );
  /** The columns of a file whose mapping was refused, so they can be matched. */
  const [columns, setColumns] = useState<readonly string[] | undefined>(from?.header);
  /** Counts the checks: each one's changes start afresh. */
  const [checks, setChecks] = useState(0);
  /** True once a column, the place or the day changed since the last check. */
  const [stale, setStale] = useState(from?.header !== undefined);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [updating, setUpdating] = useState(false);
  /** The file and the choices stay as they are until an answer about them is in (S-1841). */
  const working = busy || updating;

  const usable = (templates.data ?? []).filter((x) => kindsOf(x.template).length > 0);
  const chosen = usable.find((x) => x.key === templateKey) ?? usable[0];
  const kinds = kindsOf(chosen?.template);
  const kind = kinds.includes(kindChoice) ? kindChoice : (kinds[0] ?? "");

  /** Forgets a check whose file, template or kind changed. */
  function reset() {
    setPlan(undefined);
    setUpdate(undefined);
    setUpdated(undefined);
    setSaved(undefined);
    setColumns(undefined);
    setProblem(undefined);
    setStale(false);
    setAgain(false);
    setSkipRefused(false);
    setChoices({});
  }

  /** What a request says, with the columns on the screen or the suggested ones. */
  function request(withMapping: boolean): SheetRequest {
    if (file === undefined) throw new Error("no file");
    return {
      siteId: props.siteId,
      file,
      templateKey: chosen?.key ?? "",
      kind,
      mode,
      level,
      mapping: withMapping ? mapping : undefined,
      placeId,
      movedOn,
      choices,
    };
  }

  async function attempt(work: () => Promise<void>) {
    if (file === undefined || chosen === undefined || working) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(sheetProblem(error));
      const body = error instanceof ApiError ? error.body : {};
      if (Array.isArray(body.header) && typeof body.mapping === "object") {
        setPlan(undefined);
        setUpdate(undefined);
        setColumns(body.header as string[]);
        setMapping({ ...(body.mapping as Mapping) });
      }
    } finally {
      setBusy(false);
    }
  }

  const check = (withMapping: boolean) =>
    attempt(async () => {
      setSaved(undefined);
      setUpdated(undefined);
      if (mode === "create") {
        const got = await postSheet<Plan>("/plan", request(withMapping));
        setPlan(got);
        setMapping({ ...got.mapping });
      } else {
        const got = await planWholeUpdate(request(withMapping));
        setMapping({ ...got.mapping });
        setUpdate(got);
      }
      setStale(false);
      setColumns(undefined);
      setChecks((n) => n + 1);
    });

  const save = () =>
    attempt(async () => {
      const more = [...(skipRefused ? ["skipRefused=1"] : []), ...(again ? ["again=1"] : [])];
      setSaved(await postSheet<Saved>("", request(true), more));
    });

  async function download() {
    if (chosen === undefined) return;
    try {
      await downloadHeadings(props.siteId, chosen.key);
    } catch (error) {
      setProblem(sheetProblem(error));
    }
  }

  const targets = sheetTargets(chosen?.template, kind);

  const read = mode === "create" ? plan : update;
  const header = read?.header ?? columns;
  const boxes = read?.boxes;
  const boxed = mapsAny(mapping, BOX_TARGETS);
  // A changed column, place or day is checked again before anything is saved.
  const waits = working || stale || (boxed && boxes?.placeNeeded !== false && boxes !== undefined);

  function use(kept: SavedMapping): readonly string[] {
    const fitted = fitColumns(
      kept.mapping.columns,
      header ?? [],
      new Set(targets.map((x) => x.id)),
    );
    if (kept.mapping.level !== undefined) setLevel(kept.mapping.level);
    setMapping(fitted.mapping);
    setStale(true);
    return fitted.missing;
  }

  // The rows that name files, with their records once they are saved.
  const planned: readonly FileRow[] =
    (mode === "create" ? plan?.rows : update?.rows)?.filter((r) => r.status !== "refused") ?? [];
  const rowsDone = new Set(
    (updated ?? [])
      .filter((r) => r.outcome !== "refused" && r.outcome !== "not_reached")
      .map((r) => r.row),
  );
  const nothingChanges = update !== undefined && !update.rows.some((r) => r.status === "update");
  const fileRows: readonly FileRow[] =
    mode === "create"
      ? saved === undefined
        ? planned
        : saved.rows.filter((r) => r.recordId !== undefined)
      : updated === undefined
        ? planned
        : (update?.rows ?? []).filter((r) => r.status === "unchanged" || rowsDone.has(r.row));
  const troubled = saved?.rows.filter((r) => (r.problems ?? []).length > 0) ?? [];

  return (
    <section className={styles.panel} aria-labelledby="sheet-title">
      <h1 id="sheet-title" className={styles.sectionTitle}>
        {t("sheet.heading")}
      </h1>
      <p className={styles.meta}>{t("sheet.intro")}</p>
      <p className={styles.meta}>{t("sheet.cell_forms")}</p>
      {/* This screen is the full form; the same import one question at a time (T-186). */}
      <AreaWizards
        home="import"
        siteId={props.siteId}
        main={{ key: "import-spreadsheet", label: t("admin.sheet_wizard.offer"), noPlus: true }}
      />
      {from === undefined ? null : (
        <Note tone="blue">
          {from.file === undefined
            ? t("admin.sheet_wizard.handed_over_no_file")
            : t("admin.sheet_wizard.handed_over", { name: from.file.name })}
        </Note>
      )}
      {usable.length === 0 ? (
        <Note tone="amber">{t("sheet.no_template")}</Note>
      ) : (
        <>
          <Choice
            label={t("admin.sheets.mode")}
            value={mode}
            onChange={(v) => {
              setMode(v === "update" ? "update" : "create");
              reset();
            }}
            options={[
              { id: "create", label: t("admin.sheets.mode.create") },
              { id: "update", label: t("admin.sheets.mode.update") },
            ]}
            help={mode === "update" ? t("admin.sheets.mode.update_help") : undefined}
            isDisabled={working}
          />
          <Choice
            label={t("sheet.template")}
            value={chosen?.key ?? ""}
            onChange={(v) => {
              setTemplateKey(v);
              reset();
            }}
            options={usable.map((x) => ({ id: x.key, label: x.template.label }))}
            isDisabled={working}
          />
          <Choice
            label={mode === "update" ? t("admin.sheets.kind_update") : t("sheet.kind")}
            value={kind}
            onChange={(v) => {
              setKindChoice(v);
              reset();
            }}
            options={kinds.map((k) => ({ id: k, label: t(`sheet.kind.${k}`) }))}
            isDisabled={working}
          />
          {kind === "archival_unit" && mode === "create" ? (
            <Choice
              label={t("sheet.level")}
              value={level}
              onChange={(v) => {
                setLevel(v);
                reset();
              }}
              options={SHEET_LEVELS.map((l) => ({ id: l, label: l }))}
              isDisabled={working}
            />
          ) : null}
          <p>
            <label>
              {t("sheet.file")}{" "}
              <input
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={working}
                onChange={(event) => {
                  setFile(event.currentTarget.files?.[0]);
                  reset();
                  setSaved(undefined);
                }}
              />
            </label>
          </p>
          <div>
            <Button
              variant="secondary"
              isDisabled={working || file === undefined || kind === ""}
              onPress={() => {
                void check(false);
              }}
            >
              {t("sheet.check")}
            </Button>{" "}
            <Button
              variant="link"
              onPress={() => {
                void download();
              }}
            >
              {t("sheet.download_template")}
            </Button>
          </div>
        </>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {header === undefined ? null : (
        <div>
          {plan === undefined ? null : (
            <p role="status">
              {t("sheet.summary", {
                total: plan.rowCount,
                create: plan.wouldCreate,
                refused: plan.refused,
              })}
            </p>
          )}
          <h2 className={styles.sectionTitle}>{t("sheet.columns")}</h2>
          <ul aria-label={t("sheet.columns")}>
            {header.map((heading) => (
              <li key={heading}>
                <Choice
                  label={heading}
                  value={mapping[heading] ?? ""}
                  onChange={(v) => {
                    setMapping((m) => ({
                      ...Object.fromEntries(Object.entries(m).filter(([h]) => h !== heading)),
                      ...(v === "" ? {} : { [heading]: v }),
                    }));
                    setStale(true);
                  }}
                  options={targets}
                  isDisabled={working}
                />
              </li>
            ))}
          </ul>
          {boxed ? (
            <BoxPlace
              isDisabled={working}
              placeId={placeId}
              movedOn={movedOn}
              boxes={boxes}
              onPlace={(v) => {
                setPlaceId(v);
                setStale(true);
              }}
              onDay={(v) => {
                setMovedOn(v);
                setStale(true);
              }}
            />
          ) : null}
          <SavedColumns
            siteId={props.siteId}
            templateKey={chosen?.key ?? ""}
            mode={mode}
            kind={kind}
            level={kind === "archival_unit" && mode === "create" ? level : undefined}
            mapping={mapping}
            isDisabled={working}
            onUse={use}
          />
          <Button
            variant="secondary"
            isDisabled={working}
            onPress={() => {
              void check(true);
            }}
          >
            {t("sheet.check_again")}
          </Button>
          {stale ? <p>{t("admin.sheets.stale")}</p> : null}
          {(read?.skippedColumns ?? []).length === 0 ? null : (
            <ul aria-label={t("sheet.not_read")}>
              {read?.skippedColumns.map((c) => (
                <li key={c.column}>
                  {c.column}: {c.reason}
                </li>
              ))}
            </ul>
          )}
          {read === undefined || read.formulaLike.length === 0 ? null : (
            <Note tone="amber">{t("sheet.formulas", { count: read.formulaLike.length })}</Note>
          )}
        </div>
      )}
      {update === undefined ? null : (
        <UpdateChanges
          key={checks}
          siteId={props.siteId}
          page={update}
          isDisabled={waits}
          send={(more) =>
            postSheet("/updates", request(true), [
              ...more,
              `file=${encodeURIComponent(file?.name ?? "")}`,
            ])
          }
          onBusy={setUpdating}
          onSaved={setUpdated}
        />
      )}
      {plan === undefined ? null : (
        <div>
          {plan.rows.some((r) => r.status === "refused") ? (
            <ul aria-label={t("sheet.refused_rows")}>
              {plan.rows
                .filter((r) => r.status === "refused")
                .slice(0, 50)
                .map((r) => (
                  <li key={r.row}>
                    {t("sheet.row", { row: r.row })}: {r.problems.join(" ")}
                  </li>
                ))}
            </ul>
          ) : null}
          {plan.alreadySaved == null ? null : (
            <>
              <Note tone="amber">
                {t("sheet.already_saved", {
                  day: plan.alreadySaved.lastSavedAt.slice(0, 10),
                  count: plan.alreadySaved.created,
                })}
              </Note>
              <label>
                <input
                  type="checkbox"
                  checked={again}
                  onChange={(event) => {
                    setAgain(event.currentTarget.checked);
                  }}
                />{" "}
                {t("sheet.save_again")}
              </label>
            </>
          )}
          {plan.refused === 0 ? null : (
            <label>
              <input
                type="checkbox"
                checked={skipRefused}
                onChange={(event) => {
                  setSkipRefused(event.currentTarget.checked);
                }}
              />{" "}
              {t("sheet.skip_refused")}
            </label>
          )}
          <p>
            <Button
              variant="primary"
              isDisabled={
                waits ||
                saved !== undefined ||
                plan.wouldCreate === 0 ||
                (plan.refused > 0 && !skipRefused) ||
                (plan.alreadySaved != null && !again)
              }
              onPress={() => {
                void save();
              }}
            >
              {t("sheet.save")}
            </Button>
          </p>
        </div>
      )}
      {saved === undefined ? null : (
        <Note tone="green">{t("sheet.saved", { count: saved.created })}</Note>
      )}
      {troubled.length === 0 ? null : (
        <ul aria-label={t("admin.sheets.troubled")}>
          {troubled.map((r) => {
            const path =
              r.recordId === undefined ? undefined : recordPath(props.siteId, r.recordId);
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
        key={file?.name}
        siteId={props.siteId}
        rows={fileRows}
        saved={mode === "create" ? saved !== undefined : updated !== undefined || nothingChanges}
        existing={mode === "update"}
        templateKey={chosen?.key ?? ""}
      />
      <PastUpdates siteId={props.siteId} />
    </section>
  );
}
