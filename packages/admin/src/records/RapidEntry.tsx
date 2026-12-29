/**
 * The rapid entry grid (T-153b, D-317's sibling; ArchivesSpace's Rapid Data
 * Entry as the model): many file- or item-level drafts under one archival
 * unit at once. A row per record; columns for the title, the level, the
 * chosen template's text and date fields, and Box and Folder when the
 * template has a storage-location field (written "Box 3; Folder 12", which
 * the Storage panel can turn into containers, T-133e3). "Fill down" copies
 * a column's first value to the empty cells below it. "Check" asks the
 * server about every row without saving (one request per row, only when
 * asked: never per keystroke, to stay light on shared hosting); "Save"
 * makes each row a draft through the service, one version each, and marks
 * each row saved or says what is wrong with it. Saved rows are never sent
 * twice. Every value is rendered as text.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import ui from "../components/ui.module.css";
import styles from "./Records.module.css";
import { Choice } from "./controls";
import { LEVELS, recordPath, type FieldDefinition } from "./model";
import { useRecord, useTemplates } from "./queries";
import { isLevel, levelName, partLevels, type Level } from "../collections/queries";
import { t } from "../i18n";

/** The field kinds a grid cell can take: one line of text. */
const CELL_KINDS: ReadonlySet<string> = new Set(["text", "long_text", "date"]);
const MAX_ROWS = 200;

interface Row {
  readonly cells: Readonly<Record<string, string>>;
  /** The saved record's ID, once saved. */
  readonly saved?: string;
  /** The server's problems with this row, in words. */
  readonly problem?: string;
  readonly checked?: boolean;
}

const emptyRow = (): Row => ({ cells: {} });

/** What a row sends: a draft archival unit under `parentId`. */
export function rowDraft(
  row: Row,
  input: {
    readonly parentId: string;
    readonly templateKey: string;
    readonly columns: readonly FieldDefinition[];
    readonly storageField: boolean;
    /** What a row whose level wasn't changed is. */
    readonly level?: Level;
  },
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const c of input.columns) {
    const value = (row.cells[c.key] ?? "").trim();
    if (value !== "") fields[c.key] = c.repeatable ? [value] : value;
  }
  if (input.storageField) {
    const parts = [
      [t("admin.records.rapid_entry.box"), row.cells.__box],
      [t("admin.records.rapid_entry.folder"), row.cells.__folder],
    ]
      .map(([type, value]) => [type, (value ?? "").trim()])
      .filter(([, value]) => value !== "")
      .map(([type, value]) => `${String(type)} ${String(value)}`);
    if (parts.length > 0) fields.storage_location = parts.join("; ");
  }
  return {
    kind: "archival_unit",
    level: row.cells.__level ?? input.level ?? "file",
    parentId: input.parentId,
    title: (row.cells.__title ?? "").trim(),
    templateKey: input.templateKey,
    fields,
  };
}

/** Whether a row holds anything worth saving. */
export function rowIsBlank(row: Row): boolean {
  return Object.entries(row.cells).every(([key, v]) => key === "__level" || v.trim() === "");
}

function issuesText(error: unknown): string {
  if (error instanceof ApiError) {
    const issues = error.body.issues;
    if (Array.isArray(issues)) {
      const words = issues
        .map((i) =>
          typeof i === "object" && i !== null ? (i as { message?: unknown }).message : null,
        )
        .filter((m): m is string => typeof m === "string");
      if (words.length > 0) return words.join(" ");
    }
  }
  return problemText(error);
}

/** `/sites/:siteId/records/:recordId/rapid-entry`. */
export function RapidEntry(props: { readonly siteId: string; readonly recordId: string }) {
  const parent = useRecord(props.siteId, props.recordId);
  const templates = useTemplates(props.siteId);
  const queries = useQueryClient();
  const units = (templates.data ?? []).filter((t) =>
    t.template.appliesTo.includes("archival_unit"),
  );
  const [templateKey, setTemplateKey] = useState("");
  const chosen =
    units.find((t) => t.key === templateKey) ??
    units.find((t) => t.key === parent.data?.record.templateKey) ??
    units[0];
  const columns = (chosen?.template.fields ?? []).filter(
    (f) => CELL_KINDS.has(f.kind) && f.key !== "storage_location",
  );
  const storageField = (chosen?.template.fields ?? []).some(
    (f) => f.key === "storage_location" && (f.kind === "text" || f.kind === "long_text"),
  );
  const [rows, setRows] = useState<readonly Row[]>([emptyRow(), emptyRow(), emptyRow()]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  if (parent.data === undefined || templates.data === undefined) {
    return parent.error !== null || templates.error !== null ? (
      <Note tone="amber" alert>
        {problemText(parent.error ?? templates.error)}
      </Note>
    ) : (
      <p role="status">{t("admin.records.rapid_entry.loading")}</p>
    );
  }
  const parentRecord = parent.data.record;
  if (parentRecord.kind !== "archival_unit") {
    return (
      <Note tone="amber">{t("admin.records.rapid_entry.rapid_entry_adds_records_below")}</Note>
    );
  }
  // The levels a part of this unit may have, as Collections offers them (S-1686).
  const levels = isLevel(parentRecord.level ?? "")
    ? partLevels(parentRecord.level as Level)
    : LEVELS;
  const usual = levels.includes("file") ? "file" : levels[0];
  if (usual === undefined) {
    return <Note tone="blue">{t("admin.collections.unit_panels.an_item_holds_nothing_add")}</Note>;
  }
  if (chosen === undefined) {
    return <Note tone="amber">{t("admin.records.rapid_entry.no_template_here_applies_to")}</Note>;
  }

  const allColumns: { key: string; label: string }[] = [
    { key: "__title", label: t("admin.records.rapid_entry.title") },
    ...columns.map((c) => ({ key: c.key, label: c.label })),
    ...(storageField
      ? [
          { key: "__box", label: t("admin.records.rapid_entry.box") },
          { key: "__folder", label: t("admin.records.rapid_entry.folder") },
        ]
      : []),
  ];

  const setCell = (i: number, key: string, value: string) => {
    setRows(
      rows.map((r, at) =>
        at === i
          ? { cells: { ...r.cells, [key]: value }, ...(r.saved ? { saved: r.saved } : {}) }
          : r,
      ),
    );
  };

  const fillDown = (key: string) => {
    const first = rows.find((r) => (r.cells[key] ?? "").trim() !== "")?.cells[key];
    if (first === undefined) return;
    setRows(
      rows.map((r) =>
        r.saved !== undefined || (r.cells[key] ?? "").trim() !== ""
          ? r
          : { ...r, cells: { ...r.cells, [key]: first } },
      ),
    );
  };

  const draftOf = (r: Row) =>
    rowDraft(r, {
      parentId: parentRecord.id,
      templateKey: chosen.key,
      columns,
      storageField,
      level: usual,
    });

  async function check() {
    setBusy(true);
    setNote(null);
    const next: Row[] = [];
    for (const r of rows) {
      if (r.saved !== undefined || rowIsBlank(r)) {
        next.push(r);
        continue;
      }
      try {
        const answer = await api<{ issues: { message: string }[] }>("/api/records/check", {
          method: "POST",
          body: { record: draftOf(r) },
          site: props.siteId,
        });
        const words = answer.issues.map((i) => i.message).join(" ");
        next.push({ cells: r.cells, checked: true, ...(words === "" ? {} : { problem: words }) });
      } catch (error) {
        next.push({ cells: r.cells, problem: issuesText(error) });
      }
    }
    setRows(next);
    setBusy(false);
  }

  async function save() {
    setBusy(true);
    setNote(null);
    const next: Row[] = [];
    let saved = 0;
    for (const r of rows) {
      if (r.saved !== undefined || rowIsBlank(r)) {
        next.push(r);
        continue;
      }
      try {
        const made = await api<{ record: { id: string } }>("/api/records", {
          method: "POST",
          body: { record: draftOf(r) },
          site: props.siteId,
        });
        next.push({ cells: r.cells, saved: made.record.id });
        saved += 1;
      } catch (error) {
        next.push({ cells: r.cells, problem: issuesText(error) });
      }
    }
    setRows(next);
    setBusy(false);
    await queries.invalidateQueries({ queryKey: ["items", props.siteId] });
    const left = next.filter((r) => r.saved === undefined && !rowIsBlank(r)).length;
    setNote(
      t("admin.records.rapid_entry.saved_n_drafts", { saved }) +
        (left > 0 ? ` ${t("admin.records.rapid_entry.n_rows_still_need_work", { left })}` : ""),
    );
  }

  const parentPath = recordPath(props.siteId, parentRecord.id);
  return (
    <>
      {parentPath === undefined ? null : (
        <p>
          <TextLink href={parentPath}>
            {t("admin.records.rapid_entry.back_to_title", { title: parentRecord.title })}
          </TextLink>
        </p>
      )}
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>
            {t("admin.records.rapid_entry.add_records_below_title", { title: parentRecord.title })}
          </h1>
          <p className={frame.lead}>{t("admin.records.rapid_entry.one_row_per_file_or")}</p>
        </div>
      </div>
      <Choice
        label={t("admin.records.rapid_entry.template")}
        value={chosen.key}
        options={units.map((t) => ({ id: t.key, label: t.template.label }))}
        onChange={setTemplateKey}
        isDisabled={rows.some((r) => r.saved !== undefined)}
      />
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className="visually-hidden">
            {t("admin.records.rapid_entry.new_records")}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t("admin.records.rapid_entry.row")}</th>
              <th scope="col">{t("admin.records.rapid_entry.level")}</th>
              {allColumns.map((c) => (
                <th scope="col" key={c.key}>
                  {c.label}{" "}
                  <Button
                    variant="link"
                    onPress={() => {
                      fillDown(c.key);
                    }}
                    isDisabled={busy}
                  >
                    {t("admin.records.rapid_entry.fill_down")}
                    <span className="visually-hidden">{` ${c.label}`}</span>
                  </Button>
                </th>
              ))}
              <th scope="col">{t("admin.records.rapid_entry.result")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const done = r.saved !== undefined;
              const savedPath = done ? recordPath(props.siteId, r.saved ?? "") : undefined;
              return (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>
                    <select
                      className={ui.input}
                      aria-label={t("admin.records.rapid_entry.level_row_value", { value: i + 1 })}
                      value={r.cells.__level ?? usual}
                      disabled={done || busy}
                      onChange={(e) => {
                        setCell(i, "__level", e.target.value);
                      }}
                    >
                      {levels.map((l) => (
                        <option key={l} value={l}>
                          {levelName(l)}
                        </option>
                      ))}
                    </select>
                  </td>
                  {allColumns.map((c) => (
                    <td key={c.key}>
                      <input
                        className={ui.input}
                        aria-label={t("admin.records.rapid_entry.label_row_value", {
                          label: c.label,
                          value: i + 1,
                        })}
                        value={r.cells[c.key] ?? ""}
                        disabled={done || busy}
                        maxLength={c.key === "__box" || c.key === "__folder" ? 60 : 1000}
                        onChange={(e) => {
                          setCell(i, c.key, e.target.value);
                        }}
                      />
                    </td>
                  ))}
                  <td>
                    {done ? (
                      savedPath === undefined ? (
                        t("admin.records.rapid_entry.saved")
                      ) : (
                        <TextLink href={savedPath}>{t("admin.records.rapid_entry.saved")}</TextLink>
                      )
                    ) : r.problem !== undefined ? (
                      <span role="alert">{r.problem}</span>
                    ) : r.checked === true ? (
                      t("admin.records.rapid_entry.looks_right")
                    ) : (
                      ""
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={busy || rows.length >= MAX_ROWS}
          onPress={() => {
            setRows([...rows, emptyRow(), emptyRow(), emptyRow(), emptyRow(), emptyRow()]);
          }}
        >
          {t("admin.records.rapid_entry.add_five_rows")}
        </Button>
        <Button variant="secondary" onPress={() => void check()} isDisabled={busy}>
          {t("admin.records.rapid_entry.check")}
        </Button>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy}>
          {t("admin.records.rapid_entry.save_the_rows_as_drafts")}
        </Button>
        {busy ? <span role="status">{t("admin.records.rapid_entry.working")}</span> : null}
      </div>
      {note === null ? null : <Note tone="green">{note}</Note>}
    </>
  );
}
