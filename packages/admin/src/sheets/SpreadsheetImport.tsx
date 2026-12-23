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
import { ApiError, api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { boxPlaces, useStorage } from "../storage/queries";
import { SavedColumns, fitColumns, type SavedMapping } from "./SavedColumns";
import { SheetFiles } from "./SheetFiles";
import {
  PastUpdates,
  UpdateChanges,
  type UpdatePage,
  type UpdateResult,
  type UpdateRow,
} from "./SheetUpdate";
import {
  BOX_TARGETS,
  FIELD_KINDS,
  FILES_TARGET,
  NUMBER_TARGET,
  mapsAny,
  sheetProblem,
  type BoxesPlanned,
  type FileRow,
  type Mapping,
  type Mode,
  type SkippedColumn,
} from "./sheetApi";

const KINDS = ["object", "event", "archival_unit"] as const;
const LEVELS = ["fonds", "series", "collection", "file", "item"] as const;

interface Row {
  readonly row: number;
  readonly status: "create" | "refused";
  readonly title: string;
  readonly problems: readonly string[];
  readonly files?: readonly string[];
}

interface Plan {
  readonly header: readonly string[];
  readonly mapping: Readonly<Record<string, string>>;
  readonly wouldCreate: number;
  readonly refused: number;
  readonly rowCount: number;
  readonly skippedColumns: readonly SkippedColumn[];
  readonly formulaLike: readonly { readonly row: number; readonly column: string }[];
  readonly rows: readonly Row[];
  readonly boxes?: BoxesPlanned;
  /** This file saved here before (T-116 part), or null. */
  readonly alreadySaved?: {
    readonly firstSavedAt: string;
    readonly lastSavedAt: string;
    readonly times: number;
    readonly created: number;
  } | null;
}

interface Saved {
  readonly created: number;
  readonly skippedRefused: number;
  readonly rows: readonly {
    readonly row: number;
    readonly recordId?: string;
    readonly problems?: readonly string[];
    readonly files?: readonly string[];
  }[];
}

/** Where the boxes a spreadsheet names are, and the day the records go in them. */
function BoxPlace(props: {
  readonly placeId: string;
  readonly movedOn: string;
  readonly boxes: BoxesPlanned | undefined;
  readonly onPlace: (id: string) => void;
  readonly onDay: (day: string) => void;
}) {
  const storage = useStorage();
  const { boxes } = props;
  const places = storage.data === undefined ? [] : boxPlaces(storage.data);
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("admin.sheets.boxes.title")}</legend>
      <p className={styles.meta}>{t("admin.sheets.boxes.intro")}</p>
      {storage.data !== undefined && places.length === 0 ? (
        <Note tone="amber">{t("admin.sheets.boxes.no_places")}</Note>
      ) : (
        <Choice
          label={t("admin.sheets.boxes.place")}
          value={props.placeId}
          options={places}
          onChange={props.onPlace}
        />
      )}
      <TextInput
        label={t("admin.sheets.boxes.day")}
        value={props.movedOn}
        onChange={props.onDay}
        maxLength={10}
        help={t("admin.storage.storage_panel.yyyy_mm_dd")}
      />
      {boxes === undefined ? null : boxes.placeNeeded ? (
        <p>{t("admin.sheets.boxes.needed")}</p>
      ) : boxes.made.length === 0 ? null : (
        <>
          <p>{t("admin.sheets.boxes.made")}</p>
          <ul aria-label={t("admin.sheets.boxes.made")}>
            {boxes.made.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}

export default function SpreadsheetImport(props: { readonly siteId: string }) {
  const templates = useTemplates(props.siteId);
  const [file, setFile] = useState<File>();
  const [templateKey, setTemplateKey] = useState("");
  const [kindChoice, setKindChoice] = useState("");
  const [level, setLevel] = useState("file");
  const [plan, setPlan] = useState<Plan>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [skipRefused, setSkipRefused] = useState(false);
  const [again, setAgain] = useState(false);
  const [saved, setSaved] = useState<Saved>();
  const [mode, setMode] = useState<Mode>("create");
  const [update, setUpdate] = useState<UpdatePage>();
  const [updated, setUpdated] = useState<readonly UpdateResult[]>();
  const [placeId, setPlaceId] = useState("");
  const [movedOn, setMovedOn] = useState(localToday);
  /** The columns of a file whose mapping was refused, so they can be matched. */
  const [columns, setColumns] = useState<readonly string[]>();
  /** Counts the checks: each one's changes start afresh. */
  const [checks, setChecks] = useState(0);
  /** True once a column, the place or the day changed since the last check. */
  const [stale, setStale] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const usable = (templates.data ?? []).filter((x) =>
    x.template.appliesTo.some((k) => (KINDS as readonly string[]).includes(k)),
  );
  const chosen = usable.find((x) => x.key === templateKey) ?? usable[0];
  const kinds = (chosen?.template.appliesTo ?? []).filter((k) =>
    (KINDS as readonly string[]).includes(k),
  );
  const kind = kinds.includes(kindChoice) ? kindChoice : (kinds[0] ?? "");
  const fields = (chosen?.template.fields ?? []).filter((f) => FIELD_KINDS.has(f.kind));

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
  }

  function query(withMapping: boolean, more: readonly string[] = []): string[] {
    const parts = [
      `template=${encodeURIComponent(chosen?.key ?? "")}`,
      `kind=${encodeURIComponent(kind)}`,
    ];
    if (kind === "archival_unit" && mode === "create") parts.push(`level=${level}`);
    parts.push(...more);
    if (withMapping) {
      parts.push(`mapping=${encodeURIComponent(JSON.stringify(mapping))}`);
      if (mapsAny(mapping, BOX_TARGETS) && placeId !== "") {
        parts.push(`place=${encodeURIComponent(placeId)}`);
        parts.push(`movedOn=${encodeURIComponent(movedOn.trim())}`);
      }
    }
    return parts;
  }

  /** One request with the file; throws what the server refused. */
  function post<T>(path: string, parts: readonly string[]): Promise<T> {
    if (file === undefined) throw new Error("no file");
    return api<T>(`/api/spreadsheet-imports${path}?${parts.join("&")}`, {
      method: "POST",
      file: { content: file, name: file.name },
      site: props.siteId,
    });
  }

  async function attempt(work: () => Promise<void>) {
    if (file === undefined || chosen === undefined || busy) return;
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
        const got = await post<Plan>("/plan", query(withMapping));
        setPlan(got);
        setMapping({ ...got.mapping });
      } else {
        // The rows a page at a time, until every change is here to read.
        let whole = await post<UpdatePage>("/updates/plan", query(withMapping));
        setMapping({ ...whole.mapping });
        const rows: UpdateRow[] = [...whole.rows];
        const made = new Set(whole.boxes?.made);
        const base = [
          ...query(withMapping).filter((q) => !q.startsWith("mapping=")),
          `mapping=${encodeURIComponent(JSON.stringify(whole.mapping))}`,
        ];
        let next = whole.next;
        while (next !== undefined) {
          const page = await post<UpdatePage>("/updates/plan", [...base, `after=${String(next)}`]);
          rows.push(...page.rows);
          for (const box of page.boxes?.made ?? []) made.add(box);
          whole = {
            ...whole,
            ...(page.boxes === undefined
              ? {}
              : { boxes: { placeNeeded: page.boxes.placeNeeded, made: [...made] } }),
          };
          next = page.next !== undefined && page.next > next ? page.next : undefined;
        }
        setUpdate({ ...whole, rows });
      }
      setStale(false);
      setColumns(undefined);
      setChecks((n) => n + 1);
    });

  const save = () =>
    attempt(async () => {
      const more = [...(skipRefused ? ["skipRefused=1"] : []), ...(again ? ["again=1"] : [])];
      setSaved(await post<Saved>("", query(true, more)));
    });

  async function download() {
    if (chosen === undefined) return;
    try {
      const got = await api<{ heading: string }>(
        `/api/spreadsheet-imports/template?template=${encodeURIComponent(chosen.key)}`,
        { site: props.siteId },
      );
      const url = URL.createObjectURL(new Blob([got.heading], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${chosen.key}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setProblem(sheetProblem(error));
    }
  }

  const targets = [
    { id: "", label: t("sheet.skip_column") },
    { id: "title", label: t("sheet.title_target") },
    { id: NUMBER_TARGET, label: t("admin.sheets.target.number") },
    ...fields.map((f) => ({ id: f.key, label: f.label })),
    ...(kind === "event" ? [] : [{ id: FILES_TARGET, label: t("admin.sheets.target.files") }]),
    { id: "container:box", label: t("admin.sheets.target.box") },
    { id: "container:folder", label: t("admin.sheets.target.folder") },
    // A record's own position on a map (S-493b), not a field.
    { id: "position:latitude", label: t("sheet.position_latitude") },
    { id: "position:longitude", label: t("sheet.position_longitude") },
    { id: "position:precision", label: t("sheet.position_precision") },
  ];

  const read = mode === "create" ? plan : update;
  const header = read?.header ?? columns;
  const boxes = read?.boxes;
  const boxed = mapsAny(mapping, BOX_TARGETS);
  // A changed column, place or day is checked again before anything is saved.
  const waits = busy || stale || (boxed && boxes?.placeNeeded !== false && boxes !== undefined);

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
          />
          <Choice
            label={t("sheet.template")}
            value={chosen?.key ?? ""}
            onChange={(v) => {
              setTemplateKey(v);
              reset();
            }}
            options={usable.map((x) => ({ id: x.key, label: x.template.label }))}
          />
          <Choice
            label={mode === "update" ? t("admin.sheets.kind_update") : t("sheet.kind")}
            value={kind}
            onChange={(v) => {
              setKindChoice(v);
              reset();
            }}
            options={kinds.map((k) => ({ id: k, label: t(`sheet.kind.${k}`) }))}
          />
          {kind === "archival_unit" && mode === "create" ? (
            <Choice
              label={t("sheet.level")}
              value={level}
              onChange={(v) => {
                setLevel(v);
                reset();
              }}
              options={LEVELS.map((l) => ({ id: l, label: l }))}
            />
          ) : null}
          <p>
            <label>
              {t("sheet.file")}{" "}
              <input
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
              isDisabled={busy || file === undefined || kind === ""}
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
                />
              </li>
            ))}
          </ul>
          {boxed ? (
            <BoxPlace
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
            onUse={use}
          />
          <Button
            variant="secondary"
            isDisabled={busy}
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
            post("/updates", [...query(true), more, `file=${encodeURIComponent(file?.name ?? "")}`])
          }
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
