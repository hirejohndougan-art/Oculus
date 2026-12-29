/**
 * `/sites/:siteId/import-books` (T-149c, D-477): a MARCXML or `.mrc` file
 * of many books made into draft book records of the site, checked first.
 * The cataloguer picks the form (a template for objects; a book's form
 * first), and optionally a record type, chooses the file and checks it:
 * the report says how many would be made and lists each record with its
 * title, or why it would be refused, and what was left out. "Import" then
 * makes the drafts (skipping the refused records when there are some),
 * through the same checks as a record made by hand; nothing is published.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { isBookForm } from "./BookLookup";
import { Choice } from "./controls";
import { recordPath } from "./model";
import { useRecordTypes, useTemplates } from "./queries";
import styles from "./Records.module.css";

interface PlanRow {
  readonly record: number;
  readonly status: "create" | "refused";
  readonly title?: string;
  readonly problems: readonly string[];
}

interface Plan {
  readonly wouldCreate: number;
  readonly refused: number;
  readonly recordCount: number;
  readonly rows: readonly PlanRow[];
  /** When the same file was imported here before, or partway (S-1461). */
  readonly alreadySaved?: { readonly lastSavedAt: string; readonly created: number } | null;
}

interface Saved {
  readonly created: number;
  readonly skippedRefused: number;
  readonly records: readonly {
    readonly record: number;
    readonly recordId?: string;
    readonly problems?: readonly string[];
  }[];
}

function errorWords(error: unknown): string {
  if (error instanceof ApiError) {
    const { max } = error.body;
    if (error.code === "too_many_records" && typeof max === "number") {
      return t("books.import_too_many", { most: max });
    }
    if (error.status === 413) return t("books.import_too_big");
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

export function BookImport(props: { readonly siteId: string }) {
  const templates = useTemplates(props.siteId);
  const types = useRecordTypes(props.siteId);
  const [templateKey, setTemplateKey] = useState("");
  const [typeKey, setTypeKey] = useState("");
  const [file, setFile] = useState<File>();
  const [plan, setPlan] = useState<Plan>();
  const [saved, setSaved] = useState<Saved>();
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const forObjects = (templates.data ?? [])
    .filter((x) => x.template.appliesTo.includes("object"))
    .sort((a, b) => Number(isBookForm(b.template)) - Number(isBookForm(a.template)));
  const chosen = forObjects.find((x) => x.key === templateKey) ?? forObjects[0];
  const objectTypes = (types.data ?? []).filter((x) => x.kind === "object");
  const query = () =>
    `template=${encodeURIComponent(chosen?.key ?? "")}${
      typeKey === "" ? "" : `&type=${encodeURIComponent(typeKey)}`
    }`;

  async function check() {
    if (file === undefined || chosen === undefined) return;
    setBusy(true);
    setProblem(undefined);
    setPlan(undefined);
    setAgain(false);
    setSaved(undefined);
    try {
      setPlan(
        await api<Plan>(`/api/book-imports/plan?${query()}`, {
          method: "POST",
          file: { content: file, name: file.name },
          site: props.siteId,
        }),
      );
    } catch (error) {
      setProblem(errorWords(error));
    } finally {
      setBusy(false);
    }
  }

  async function importAll() {
    if (file === undefined || plan === undefined) return;
    setBusy(true);
    setProblem(undefined);
    try {
      setSaved(
        await api<Saved>(
          `/api/book-imports?${query()}${plan.refused > 0 ? "&skipRefused=1" : ""}${again ? "&again=1" : ""}`,
          { method: "POST", file: { content: file, name: file.name }, site: props.siteId },
        ),
      );
      setPlan(undefined);
    } catch (error) {
      setProblem(errorWords(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className={styles.pageTitle}>{t("books.import_title")}</h1>
      <p className={styles.lead}>{t("books.import_lead")}</p>
      {forObjects.length === 0 ? (
        templates.data === undefined ? null : (
          <Note tone="amber">{t("books.import_no_template")}</Note>
        )
      ) : (
        <>
          <Choice
            label={t("books.import_template")}
            value={chosen?.key ?? ""}
            // The report must be of what is chosen here, so nothing changes meanwhile.
            isDisabled={busy}
            options={forObjects.map((x) => ({ id: x.key, label: x.template.label }))}
            onChange={(v) => {
              setTemplateKey(v);
              setPlan(undefined);
            }}
          />
          {objectTypes.length === 0 ? null : (
            <Choice
              label={t("books.import_type")}
              value={typeKey}
              isDisabled={busy}
              options={[
                { id: "", label: t("books.import_no_type") },
                ...objectTypes.map((x) => ({ id: x.key, label: x.label })),
              ]}
              onChange={(v) => {
                setTypeKey(v);
                setPlan(undefined);
              }}
            />
          )}
          <div className={styles.actions}>
            <FileTrigger
              acceptedFileTypes={[".xml", ".mrc", ".marc", "application/xml", "text/xml"]}
              onSelect={(files) => {
                const picked = files?.[0];
                if (picked !== undefined) {
                  setFile(picked);
                  setPlan(undefined);
                  setSaved(undefined);
                }
              }}
            >
              <Button variant="secondary" isDisabled={busy}>
                {t("books.import_choose")}
              </Button>
            </FileTrigger>
            {file === undefined ? null : <span className={styles.meta}>{file.name}</span>}
          </div>
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={busy || file === undefined}
              onPress={() => void check()}
            >
              {t("books.import_check")}
            </Button>
          </div>
        </>
      )}
      {plan === undefined ? null : (
        <section className={styles.panel} aria-labelledby="book-import-plan">
          <h2 id="book-import-plan" className={styles.sectionTitle}>
            {t("books.import_plan_title")}
          </h2>
          <p role="status">
            {t("books.import_plan_counts", { create: plan.wouldCreate, refused: plan.refused })}
          </p>
          <ol aria-label={t("books.import_plan_title")}>
            {plan.rows.map((r) => (
              <li key={r.record}>
                {r.status === "create"
                  ? t("books.import_row_create", { title: r.title ?? "" })
                  : t("books.import_row_refused", { n: r.record })}
                {r.problems.length === 0 ? null : (
                  <span className={styles.meta}> {r.problems.join(" ")}</span>
                )}
              </li>
            ))}
          </ol>
          {plan.recordCount > plan.rows.length ? (
            <p className={styles.meta}>
              {t("books.import_more", { count: plan.recordCount - plan.rows.length })}
            </p>
          ) : null}
          {plan.alreadySaved == null || plan.wouldCreate === 0 ? null : (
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
          {plan.wouldCreate === 0 ? null : (
            <div className={styles.actions}>
              <Button
                variant="primary"
                isDisabled={busy || (plan.alreadySaved != null && !again)}
                onPress={() => void importAll()}
              >
                {t("books.import_run", { count: plan.wouldCreate })}
              </Button>
            </div>
          )}
        </section>
      )}
      {saved === undefined ? null : (
        <section className={styles.panel} aria-labelledby="book-import-done">
          <h2 id="book-import-done" className={styles.sectionTitle}>
            {t("books.import_done", { count: saved.created })}
          </h2>
          <ul aria-label={t("books.import_done_list")}>
            {saved.records.map((r) => (
              <li key={r.record}>
                {r.recordId === undefined
                  ? t("books.import_row_failed", { n: r.record, why: (r.problems ?? []).join(" ") })
                  : (() => {
                      const href = recordPath(props.siteId, r.recordId);
                      const words = t("books.import_row_made", { n: r.record });
                      return href === undefined ? words : <TextLink href={href}>{words}</TextLink>;
                    })()}
              </li>
            ))}
          </ul>
        </section>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </>
  );
}
