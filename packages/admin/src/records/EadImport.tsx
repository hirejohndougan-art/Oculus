/**
 * Import a finding aid (T-059c4, D-107, D-141, D-142): choose an EAD file,
 * the template its units will follow and, optionally, the identifier type
 * for its unit IDs; check it (the server's dry run, which saves nothing);
 * read the report; then import every unit as a draft, all or nothing.
 *
 * The report says what would be made (units by level), what blocks the
 * import (units missing required fields, with the choice to fill required
 * text and dates with a marked placeholder), units the file marks
 * staff-only (not to be published), names the file gives (for agent
 * records), levels changed to fit Oculus's arrangement, and every warning
 * and unmapped element, a long list shortened until the person asks for
 * all of it. A file imported
 * before can only be imported again as a new copy, which the person must
 * choose. Everything from the file is shown as text, never as markup.
 *
 * A file of more units than one request imports (`needsJob`) is imported in
 * the background instead (S-121): EadImportJob.tsx shows how it goes.
 */
import { useState } from "react";
import { FileTrigger, CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import ui from "../components/ui.module.css";
import settings from "../settings/Settings.module.css";
import { Choice } from "./controls";
import { EAD_JOBS_KEY, EadImportJob, useEadJobs } from "./EadImportJob";
import { useTemplates } from "./queries";
import styles from "./Records.module.css";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { t } from "../i18n";

/** How many entries of each long list are shown. */
const SHOWN = 50;

interface Notice {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

interface UnitSummary {
  readonly path: readonly number[];
  readonly level: string;
  readonly title: string;
  readonly staffOnly: boolean;
  readonly filled: readonly string[];
  readonly missing: readonly string[];
}

export interface DryRun {
  readonly report: {
    readonly version: string;
    readonly fileId?: string;
    readonly unitCount: number;
    readonly byLevel: Readonly<Record<string, number>>;
    readonly unmapped: readonly Notice[];
    readonly levelChanges: readonly {
      readonly path: string;
      readonly from: string;
      readonly to: string;
    }[];
    readonly warnings: readonly Notice[];
    readonly names: readonly { readonly label: string; readonly units: number }[];
    readonly omitted: number;
    readonly staffOnlyUnits: number;
    readonly blocked: boolean;
  };
  readonly units: readonly UnitSummary[];
  readonly earlier: readonly { readonly id: string; readonly createdAt: string }[];
  /** More units than one request imports: it goes in the background (S-121). */
  readonly needsJob?: boolean;
  /** About how long the units take to make. */
  readonly lockSeconds?: number;
}

interface Done {
  readonly importId: string;
  readonly topRecordId: string;
  readonly created: number;
  /** How many of the units made the file marks staff-only. */
  readonly staffOnly?: number;
}

const LEVELS = ["fonds", "series", "collection", "file", "item"];

function plural(n: number, one: string, many = `${one}s`): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <CheckboxField isSelected={props.isSelected} onChange={props.onChange}>
      <CheckboxButton className={settings.check}>
        <span className={settings.box} aria-hidden="true" />
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

function Listed(props: {
  readonly title: string;
  readonly items: readonly string[];
  readonly more?: number;
}) {
  // The first entries, and the rest when asked for: a warning that a value
  // wasn't imported must not be out of reach behind "and 1,950 more".
  const [all, setAll] = useState(false);
  if (props.items.length === 0) return null;
  const shown = all ? props.items : props.items.slice(0, SHOWN);
  const hidden = props.items.length - shown.length;
  const uncounted = props.more ?? 0;
  return (
    <section>
      <h3 className={styles.sectionTitle}>
        {props.title} ({String(props.items.length + uncounted)})
      </h3>
      <ul className={styles.issues}>
        {shown.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
      {hidden > 0 ? (
        <Button
          variant="secondary"
          onPress={() => {
            setAll(true);
          }}
        >
          Show all {String(props.items.length)}: {props.title}
        </Button>
      ) : null}
      {uncounted > 0 ? (
        <p className={styles.meta}>
          And {plural(uncounted, "more", "more")} the server counted but didn't list.
        </p>
      ) : null}
    </section>
  );
}

function refusalText(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "already_imported":
      return "This file was imported before. Choose “Import it again as a new copy” to make its units again.";
    case "infected_file":
      return "The virus scanner found a virus in this file, so nothing was imported and the file wasn't kept.";
    case "too_large_to_scan":
      return "This file is larger than the virus scanner takes, so it can't be imported.";
    case "scan_failed":
      return "The file couldn't be scanned for viruses just now, so nothing was imported. Try again in a minute.";
    case "payload_too_large":
      return "The file is too large to import (at most 50 MB).";
    case "not_permitted":
      return "You can't add archival units on this site.";
    case "rate_limited":
      return "Too many files checked in the last minute. Wait a minute and try again.";
    case "import_running":
      return t("admin.records.ead_import.job.running");
    case "busy":
      return t("admin.records.ead_import.job.busy");
    case "too_many_imports":
      return "Another finding aid is still being checked or imported. Wait for it to finish and try again.";
    case "invalid": {
      const issues = (error.body.issues ?? []) as { message?: unknown }[];
      const first = issues.find((i) => typeof i.message === "string")?.message;
      return typeof first === "string" ? first : problemText(error);
    }
    default:
      return problemText(error);
  }
}

export function EadImport(props: { readonly siteId: string }) {
  const { siteId } = props;
  const templates = useTemplates(siteId);
  const queries = useQueryClient();
  const running = useEadJobs().data?.some((job) => job.state === "running") === true;
  const types = useQuery({
    queryKey: ["identifier-types", siteId],
    queryFn: async () =>
      (
        await api<{ identifierTypes: { key: string; label: string }[] }>("/api/identifier-types", {
          site: siteId,
        })
      ).identifierTypes,
    staleTime: 60_000,
  });
  const [file, setFile] = useState<File>();
  const [template, setTemplate] = useState("");
  const [identifierType, setIdentifierType] = useState("");
  const [fillMissing, setFillMissing] = useState(false);
  // T-135b: the file is one MARC 21 record (MARCXML or .mrc), read into EAD first.
  const [fromMarc, setFromMarc] = useState(false);
  const [asCopy, setAsCopy] = useState(false);
  const [dry, setDry] = useState<DryRun>();
  const [done, setDone] = useState<Done>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const unitTemplates = (templates.data ?? []).filter((t) =>
    t.template.appliesTo.includes("archival_unit"),
  );

  function query(copy: boolean): string {
    const q = new URLSearchParams({ template });
    if (identifierType !== "") q.set("identifierType", identifierType);
    if (fillMissing) q.set("fillMissing", "1");
    if (fromMarc) q.set("from", "marc");
    if (copy) q.set("asCopy", "1");
    return q.toString();
  }

  function changed() {
    setDry(undefined);
    setDone(undefined);
    setProblem(undefined);
    setAsCopy(false);
  }

  async function send<T>(path: string): Promise<T | undefined> {
    if (file === undefined) return undefined;
    setBusy(true);
    setProblem(undefined);
    try {
      return await api<T>(path, { site: siteId, file: { content: file, name: file.name } });
    } catch (error) {
      setProblem(refusalText(error));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    setDone(undefined);
    const result = await send<DryRun>(`/api/ead-imports/plan?${query(false)}`);
    if (result !== undefined) setDry(result);
  }

  /** The file sent to be imported in the background; the panel above shows it from here. */
  async function confirmInBackground() {
    const started = await send<{ jobId: string }>(`/api/ead-imports/jobs?${query(asCopy)}`);
    if (started !== undefined) setDry(undefined);
    await queries.invalidateQueries({ queryKey: EAD_JOBS_KEY });
  }

  async function confirm() {
    const result = await send<Done>(`/api/ead-imports?${query(asCopy)}`);
    if (result !== undefined) {
      setDone(result);
      setDry(undefined);
    }
  }

  const report = dry?.report;
  const blocked = dry?.units.filter((u) => u.missing.length > 0) ?? [];
  const importedBefore = (dry?.earlier.length ?? 0) > 0;
  const canImport =
    dry !== undefined && report?.blocked === false && (!importedBefore || asCopy) && !busy;
  const inBackground = dry?.needsJob === true;

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("admin.records.ead_import.import_a_finding_aid")}</h1>
          <p className={styles.lead}>{t("admin.records.ead_import.read_an_ead_file_ead")}</p>
        </div>
      </div>

      <EadImportJob siteId={siteId} />

      <section className={styles.panel} aria-labelledby="ead-choose">
        <h2 id="ead-choose" className={styles.sectionTitle}>
          {t("admin.records.ead_import.the_file_and_how_to")}
        </h2>
        <div className={styles.actions}>
          <FileTrigger
            acceptedFileTypes={[".xml", ".mrc", "application/xml", "text/xml", "application/marc"]}
            onSelect={(selected) => {
              const first = selected?.[0];
              if (first === undefined) return;
              setFile(first);
              changed();
            }}
          >
            <Button variant="secondary" isDisabled={busy}>
              {file === undefined
                ? t("admin.records.ead_import.choose_an_ead_file")
                : t("admin.records.ead_import.choose_another_file")}
            </Button>
          </FileTrigger>
          <span className={styles.meta} aria-live="polite">
            {file === undefined
              ? t("admin.records.ead_import.no_file_chosen")
              : `Chosen: ${file.name}`}
          </span>
        </div>
        <Choice
          label={t("admin.records.ead_import.template_for_the_units")}
          value={template}
          isRequired
          options={unitTemplates.map((t) => ({ id: t.key, label: t.template.label }))}
          onChange={(value) => {
            setTemplate(value);
            changed();
          }}
          help={t("admin.records.ead_import.every_unit_follows_this_template")}
        />
        <Choice
          label={t("admin.records.ead_import.identifier_type_for_the_file")}
          value={identifierType}
          options={[
            { id: "", label: "Don't import unit IDs" },
            ...(types.data ?? []).map((t) => ({ id: t.key, label: t.label })),
          ]}
          onChange={(value) => {
            setIdentifierType(value);
            changed();
          }}
          help={t("admin.records.ead_import.for_example_a_legacy_code")}
        />
        <Check
          label={t("admin.records.ead_import.the_file_is_a_marc")}
          isSelected={fromMarc}
          onChange={(value) => {
            setFromMarc(value);
            changed();
          }}
        />
        <Check
          label={t("admin.records.ead_import.fill_missing_required_text_and")}
          isSelected={fillMissing}
          onChange={(value) => {
            setFillMissing(value);
            changed();
          }}
        />
        <div className={styles.actions}>
          <Button
            variant="primary"
            isDisabled={busy || file === undefined || template === ""}
            onPress={() => {
              void check();
            }}
          >
            {busy && dry === undefined
              ? t("admin.records.ead_import.checking")
              : t("admin.records.ead_import.check_the_file")}
          </Button>
          {/* Said to screen readers too: the report appears further down, and focus stays here. */}
          <span className={styles.meta} role="status">
            {busy
              ? t("admin.records.ead_import.working_a_large_file_can")
              : dry !== undefined
                ? t("admin.records.ead_import.checked_the_report_is_below")
                : ""}
          </span>
        </div>
      </section>

      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}

      {done === undefined ? null : (
        <Note tone="green" alert>
          Imported {plural(done.created, "unit")} as drafts.{" "}
          {(done.staffOnly ?? 0) > 0
            ? `The file marks ${plural(done.staffOnly ?? 0, "of them", "of them")} staff-only: read each before publishing it. `
            : ""}
          <TextLink href={`/sites/${siteId}/records/${done.topRecordId}`}>
            {t("admin.records.ead_import.open_the_top_unit")}
          </TextLink>
        </Note>
      )}

      {dry === undefined || report === undefined ? null : (
        <section className={styles.panel} aria-labelledby="ead-report">
          <h2 id="ead-report" className={styles.sectionTitle}>
            {t("admin.records.ead_import.what_the_import_would_make")}
          </h2>
          <p>
            {plural(report.unitCount, "archival unit")} from an{" "}
            {report.version === "ead3"
              ? t("admin.records.ead_import.ead3")
              : t("admin.records.ead_import.ead_2002")}{" "}
            file
            {report.fileId === undefined ? "" : ` (${report.fileId})`}:{" "}
            {LEVELS.filter((l) => (report.byLevel[l] ?? 0) > 0)
              .map((l) => plural(report.byLevel[l] ?? 0, l, l === "series" ? "series" : `${l}s`))
              .join(", ")}
            .
          </p>
          {report.blocked ? (
            <Note tone="amber">
              {plural(blocked.length, "unit is", "units are")} missing values the template requires,
              so nothing can be imported yet. Fill required text and dates, or choose a template
              that doesn't require them.
            </Note>
          ) : null}
          <Listed
            title={t("admin.records.ead_import.units_missing_required_values")}
            items={blocked.map((u) => `${u.title} (${u.level}): ${u.missing.join(", ")}`)}
          />
          {report.staffOnlyUnits > 0 ? (
            <Note tone="blue">
              The file marks {plural(report.staffOnlyUnits, "unit")} as staff-only. Their notes go
              only into staff-only fields, but their titles, identifiers, names and links are
              imported like any other unit's: read each one before publishing it.
            </Note>
          ) : null}
          {importedBefore ? (
            <>
              <Note tone="amber">
                {t("admin.records.ead_import.this_file_was_imported_before")}
              </Note>
              <Check
                label={t("admin.records.ead_import.import_it_again_as_a")}
                isSelected={asCopy}
                onChange={setAsCopy}
              />
            </>
          ) : null}
          <Listed
            title={t("admin.records.ead_import.levels_changed")}
            items={report.levelChanges.map((c) => `${c.path}: ${c.from || "none"} → ${c.to}`)}
          />
          <Listed
            title={t("admin.records.ead_import.names_in_the_file_for")}
            items={report.names.map((n) => `${n.label} (${plural(n.units, "unit")})`)}
          />
          <Listed
            title={t("admin.records.ead_import.warnings")}
            items={report.warnings.map((w) => `${w.path}: ${w.message}`)}
            more={report.omitted}
          />
          <Listed
            title={t("admin.records.ead_import.not_imported_from_the_file")}
            items={report.unmapped.map((w) => `${w.path}: ${w.message}`)}
          />
          {inBackground ? (
            <Note tone="blue">
              {t("admin.records.ead_import.job.needed", {
                minutes: Math.max(1, Math.round((dry.lockSeconds ?? 0) / 60)),
              })}
            </Note>
          ) : null}
          {inBackground && running ? (
            <Note tone="amber">{t("admin.records.ead_import.job.running")}</Note>
          ) : null}
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={!canImport || (inBackground && running)}
              onPress={() => {
                void (inBackground ? confirmInBackground() : confirm());
              }}
            >
              {busy
                ? t("admin.records.ead_import.importing")
                : inBackground
                  ? t("admin.records.ead_import.job.start", { count: report.unitCount })
                  : `Import ${plural(report.unitCount, "unit")} as drafts`}
            </Button>
          </div>
        </section>
      )}
      <p className={ui.help}>{t("admin.records.ead_import.nothing_is_published_or_changed")}</p>
    </>
  );
}
