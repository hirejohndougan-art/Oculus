/**
 * Import a spreadsheet (T-116): choose a CSV file, the template and the kind
 * of record each row makes, match the columns to fields, read what would be
 * made and what refused and why, then save the rows as drafts. Nothing is
 * saved before "Save as drafts"; an existing record is never changed. The
 * file is read by the server (nothing in it is run); every cell is shown as
 * text. Its own chunk, loaded when the screen is opened.
 */
import { useState } from "react";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice } from "../records/controls";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";

const KINDS = ["object", "event", "archival_unit"] as const;
const LEVELS = ["fonds", "series", "collection", "file", "item"] as const;
const FIELD_KINDS = new Set(["text", "long_text", "date", "list"]);

interface Row {
  readonly row: number;
  readonly status: "create" | "refused";
  readonly title: string;
  readonly problems: readonly string[];
}

interface Plan {
  readonly header: readonly string[];
  readonly mapping: Readonly<Record<string, string>>;
  readonly wouldCreate: number;
  readonly refused: number;
  readonly rowCount: number;
  readonly skippedColumns: readonly { readonly column: string; readonly reason: string }[];
  readonly formulaLike: readonly { readonly row: number; readonly column: string }[];
  readonly rows: readonly Row[];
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
  readonly rows: readonly { readonly row: number; readonly recordId?: string }[];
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

  function query(withMapping: boolean, skip: boolean, saving = false): string {
    const parts = [
      `template=${encodeURIComponent(chosen?.key ?? "")}`,
      `kind=${encodeURIComponent(kind)}`,
    ];
    if (kind === "archival_unit") parts.push(`level=${level}`);
    if (skip) parts.push("skipRefused=1");
    if (saving && again) parts.push("again=1");
    if (withMapping) parts.push(`mapping=${encodeURIComponent(JSON.stringify(mapping))}`);
    return parts.join("&");
  }

  async function send<T>(
    path: string,
    withMapping: boolean,
    skip = false,
    saving = false,
  ): Promise<T | undefined> {
    if (file === undefined || chosen === undefined || busy) return undefined;
    setBusy(true);
    setProblem(undefined);
    try {
      return await api<T>(`${path}?${query(withMapping, skip, saving)}`, {
        method: "POST",
        file: { content: file, name: file.name },
        site: props.siteId,
      });
    } catch (error) {
      setProblem(problemText(error));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function check(withMapping: boolean) {
    setSaved(undefined);
    const got = await send<Plan>("/api/spreadsheet-imports/plan", withMapping);
    if (got === undefined) return;
    setPlan(got);
    setMapping({ ...got.mapping });
  }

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
      setProblem(problemText(error));
    }
  }

  const targets = [
    { id: "", label: t("sheet.skip_column") },
    { id: "title", label: t("sheet.title_target") },
    ...fields.map((f) => ({ id: f.key, label: f.label })),
    // A record's own position on a map (S-493b), not a field.
    { id: "position:latitude", label: t("sheet.position_latitude") },
    { id: "position:longitude", label: t("sheet.position_longitude") },
    { id: "position:precision", label: t("sheet.position_precision") },
  ];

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
            label={t("sheet.template")}
            value={chosen?.key ?? ""}
            onChange={(v) => {
              setTemplateKey(v);
              setPlan(undefined);
            }}
            options={usable.map((x) => ({ id: x.key, label: x.template.label }))}
          />
          <Choice
            label={t("sheet.kind")}
            value={kind}
            onChange={(v) => {
              setKindChoice(v);
              setPlan(undefined);
            }}
            options={kinds.map((k) => ({ id: k, label: t(`sheet.kind.${k}`) }))}
          />
          {kind === "archival_unit" ? (
            <Choice
              label={t("sheet.level")}
              value={level}
              onChange={(v) => {
                setLevel(v);
                setPlan(undefined);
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
                  setPlan(undefined);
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
      {plan === undefined ? null : (
        <div role="status">
          <p>
            {t("sheet.summary", {
              total: plan.rowCount,
              create: plan.wouldCreate,
              refused: plan.refused,
            })}
          </p>
          <h2 className={styles.sectionTitle}>{t("sheet.columns")}</h2>
          <ul aria-label={t("sheet.columns")}>
            {plan.header.map((heading) => (
              <li key={heading}>
                <Choice
                  label={heading}
                  value={mapping[heading] ?? ""}
                  onChange={(v) => {
                    setMapping((m) => ({
                      ...Object.fromEntries(Object.entries(m).filter(([h]) => h !== heading)),
                      ...(v === "" ? {} : { [heading]: v }),
                    }));
                  }}
                  options={targets}
                />
              </li>
            ))}
          </ul>
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              void check(true);
            }}
          >
            {t("sheet.check_again")}
          </Button>
          {plan.skippedColumns.length === 0 ? null : (
            <ul aria-label={t("sheet.not_read")}>
              {plan.skippedColumns.map((c) => (
                <li key={c.column}>
                  {c.column}: {c.reason}
                </li>
              ))}
            </ul>
          )}
          {plan.formulaLike.length === 0 ? null : (
            <Note tone="amber">{t("sheet.formulas", { count: plan.formulaLike.length })}</Note>
          )}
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
                busy ||
                plan.wouldCreate === 0 ||
                (plan.refused > 0 && !skipRefused) ||
                (plan.alreadySaved != null && !again)
              }
              onPress={() => {
                void send<Saved>("/api/spreadsheet-imports", true, skipRefused, true).then(
                  (done) => {
                    if (done !== undefined) setSaved(done);
                  },
                );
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
    </section>
  );
}
