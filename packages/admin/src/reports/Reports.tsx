/**
 * Reports (T-143c; D-296, D-326): build a report over one record type (the
 * columns, a few filters, sorting and grouping), run it, download it as CSV,
 * and keep it under a name, for oneself or shared with this site's staff.
 * Those who manage the organization's templates may keep one for the whole
 * organization (S-489, D-643); a collection profile brings such reports.
 * A report may instead list accessions, donors, loans, storage containers,
 * this site's current assessments or memberships (T-143d, D-465), each read
 * on the server through its own screen's read, so it shows only what that
 * screen shows the person.
 * The server checks every definition and reads only what the person may
 * read. Every value from records is shown as text.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiFile, problemText } from "../api";
import { AssessmentReport } from "../assessments/Assessments";
import { t } from "../i18n";
import { Button, Note } from "../components/ui";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { Choice, TextInput } from "../records/controls";
import { useRecordTypes, useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";

const OPS = [
  { id: "is", label: "is" },
  { id: "is_not", label: "is not" },
  { id: "contains", label: "contains" },
  { id: "empty", label: "is empty" },
  { id: "not_empty", label: "is not empty" },
  { id: "from", label: "from (date)" },
  { id: "to", label: "to (date)" },
] as const;
const NO_VALUE = new Set(["empty", "not_empty"]);
const BUILT_IN = [
  { key: "title", label: "Title" },
  { key: "state", label: "Status" },
  { key: "updated", label: "Last changed" },
];

interface Filter {
  readonly column: string;
  readonly op: string;
  readonly value: string;
}

/** An events report's own columns (T-159b3): one row per collection management event. */
const EVENT_COLUMNS = [
  { key: "event_type", label: "Event" },
  { key: "event_on", label: "Event day" },
  { key: "event_by", label: "Event by" },
  { key: "event_outcome", label: "Outcome" },
];

/**
 * Sources that aren't records (T-143d, D-465) and their columns, as core's
 * `REPORT_SOURCE_FIELDS` (a test keeps the two the same). Besides these,
 * `title` (the row's name) and, for accessions, `updated`.
 */
const OTHER_SOURCES = {
  accessions: [
    { key: "number", label: "Accession number" },
    { key: "received_on", label: "Received" },
    { key: "method", label: "Method" },
    { key: "source_agent", label: "Source" },
    { key: "materials", label: "Materials" },
    { key: "deed_status", label: "Deed of gift" },
    { key: "deed_signed_on", label: "Deed signed" },
    { key: "records", label: "Records" },
    { key: "restrictions", label: "Restrictions" },
    { key: "note", label: "Note" },
  ],
  donors: [
    { key: "name", label: "Donor" },
    { key: "accessions", label: "Accessions" },
    { key: "last_received_on", label: "Last received" },
    { key: "has_contact", label: "Contact details saved" },
  ],
  loans: [
    { key: "number", label: "Loan number" },
    { key: "direction", label: "Direction" },
    { key: "agent", label: "Lender or borrower" },
    { key: "begin_on", label: "Begins" },
    { key: "end_on", label: "Due back" },
    { key: "status", label: "Agreement" },
    { key: "phase", label: "Where it stands" },
    { key: "purpose", label: "Purpose" },
    { key: "items", label: "Items" },
    { key: "valuation", label: "Valuation" },
    { key: "insurance", label: "Insurance" },
  ],
  containers: [
    { key: "name", label: "Container" },
    { key: "container_type", label: "Kind" },
    { key: "indicator", label: "Number" },
    { key: "barcode", label: "Barcode" },
    { key: "place", label: "Where" },
    { key: "profile", label: "Profile" },
    { key: "note", label: "Note" },
  ],
  assessments: [
    { key: "record", label: "Assessed" },
    { key: "assessed_on", label: "Assessed on" },
    { key: "assessed_by", label: "Assessed by" },
    { key: "condition", label: "Condition" },
    { key: "priority", label: "Priority" },
    { key: "processing", label: "Processing" },
    { key: "research_value", label: "Research value" },
    { key: "linear_feet", label: "Linear feet" },
    { key: "items", label: "Items" },
    { key: "valuation", label: "Valuation" },
    { key: "note", label: "Note" },
  ],
  members: [
    { key: "name", label: "Member" },
    { key: "level", label: "Level" },
    { key: "dues", label: "Dues" },
    { key: "status", label: "Status" },
    { key: "joined_on", label: "Joined" },
    { key: "renewed_on", label: "Renewed" },
    { key: "expires_on", label: "Ends" },
  ],
} as const;
export const REPORT_OTHER_SOURCE_COLUMNS: Readonly<
  Record<OtherSource, readonly { readonly key: string; readonly label: string }[]>
> = OTHER_SOURCES;
type OtherSource = keyof typeof OTHER_SOURCES;
type Source = "records" | "events" | OtherSource;
const isOther = (source: string): source is OtherSource => Object.hasOwn(OTHER_SOURCES, source);

interface Definition {
  readonly source?: "events" | OtherSource;
  readonly recordType: string;
  readonly columns: readonly string[];
  readonly filters: readonly { column: string; op: string; value?: string }[];
  readonly sort?: { column: string; direction: "asc" | "desc" };
  readonly groupBy?: string;
}

interface RunReply {
  readonly columns: readonly { readonly key: string; readonly label: string }[];
  readonly rows: readonly (readonly string[])[];
  readonly groups?: readonly { readonly value: string; readonly count: number }[];
  readonly total: number;
  readonly rowsCut: boolean;
  readonly truncated: boolean;
}

interface SavedReport {
  readonly id: string;
  readonly name: string;
  readonly definition: Definition;
  readonly version: number;
  readonly mine: boolean;
  readonly sharedSiteId: string | null;
  /** The organization's own, and whether this person may change it (S-489); older servers send neither. */
  readonly organization?: boolean;
  readonly mayChange?: boolean;
}

const changeable = (report: SavedReport) => report.mayChange ?? report.mine;

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly onChange: (v: boolean) => void;
}) {
  return (
    <CheckboxField isSelected={props.isSelected} onChange={props.onChange}>
      <CheckboxButton>
        <span aria-hidden="true">{props.isSelected ? "☑ " : "☐ "}</span>
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

export function Reports(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const types = useRecordTypes(siteId);
  const templates = useTemplates(siteId);
  const saved = useQuery({
    queryKey: ["saved-reports", siteId],
    queryFn: () =>
      api<{ reports: SavedReport[]; mayKeepForOrganization?: boolean }>("/api/reports/saved", {
        site: siteId,
      }),
  });
  const [recordType, setRecordType] = useState("");
  const [columns, setColumns] = useState<readonly string[]>(["title"]);
  const [filters, setFilters] = useState<readonly Filter[]>([]);
  const [sortColumn, setSortColumn] = useState("");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [groupBy, setGroupBy] = useState("");
  const [source, setSource] = useState<Source>("records");
  const events = source === "events";
  const other = isOther(source);
  const [result, setResult] = useState<RunReply>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [organization, setOrganization] = useState(false);
  const [opened, setOpened] = useState<SavedReport>();
  const [note, setNote] = useState<string>();

  const type = types.data?.find((t) => t.key === recordType);
  const template = templates.data?.find((t) => t.key === type?.defaultTemplateKey)?.template;
  const eventKeys = new Set(EVENT_COLUMNS.map((c) => c.key));
  const fields = other
    ? [
        { key: "title", label: t("reports.column.name") },
        ...(source === "accessions"
          ? [{ key: "updated", label: t("reports.column.updated") }]
          : []),
        ...OTHER_SOURCES[source],
      ]
    : [
        ...(events ? EVENT_COLUMNS : []),
        ...BUILT_IN,
        ...(template?.fields ?? [])
          .filter((f) => !events || !eventKeys.has(f.key))
          .map((f) => ({ key: f.key, label: f.label })),
      ];
  const ready = other || recordType !== "";
  const mayKeep = saved.data?.mayKeepForOrganization === true;
  // Saving changes the opened report only while it stays whose it is; else it makes a new one.
  const keepsOpened =
    opened !== undefined && changeable(opened) && (opened.organization === true) === organization;

  const definition = (): Definition => ({
    ...(source === "records" ? {} : { source }),
    recordType: other ? "" : recordType,
    columns,
    filters: filters.map((f) =>
      NO_VALUE.has(f.op)
        ? { column: f.column, op: f.op }
        : { column: f.column, op: f.op, value: f.value },
    ),
    ...(sortColumn === "" ? {} : { sort: { column: sortColumn, direction } }),
    ...(groupBy === "" ? {} : { groupBy }),
  });

  function load(report: SavedReport) {
    const d = report.definition;
    setRecordType(d.recordType);
    setSource(d.source ?? "records");
    setColumns(d.columns);
    setFilters(d.filters.map((f) => ({ column: f.column, op: f.op, value: f.value ?? "" })));
    setSortColumn(d.sort?.column ?? "");
    setDirection(d.sort?.direction ?? "asc");
    setGroupBy(d.groupBy ?? "");
    setName(report.name);
    setShared(report.sharedSiteId !== null);
    setOrganization(report.organization === true && changeable(report));
    setOpened(report);
    setResult(undefined);
    setNote(undefined);
  }

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    setNote(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  const run = () =>
    attempt(async () => {
      setResult(
        await api<RunReply>("/api/reports/run", {
          method: "POST",
          site: siteId,
          body: { definition: definition() },
        }),
      );
    });

  const download = (format: "csv" | "pdf") =>
    attempt(async () => {
      const title = name.trim();
      const blob = await apiFile(`/api/reports/run?format=${format}`, {
        type: format === "csv" ? "text/csv" : "application/pdf",
        site: siteId,
        body: { definition: definition(), ...(title === "" ? {} : { title }) },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title === "" ? "report" : title}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    });

  const save = (asCopy: boolean) =>
    attempt(async () => {
      const over = keepsOpened && !asCopy;
      const id = over ? opened.id : crypto.randomUUID();
      const reply = await api<{ report: SavedReport }>(`/api/reports/saved/${id}`, {
        method: "PUT",
        site: siteId,
        body: {
          name: name.trim(),
          definition: definition(),
          shared: shared && !organization,
          ...(organization ? { organization } : {}),
          expectedVersion: over ? opened.version : 0,
        },
      });
      setOpened(reply.report);
      setNote(
        organization
          ? t("admin.reports.reports.saved_for_organization")
          : shared
            ? `Saved, and shared with ${props.siteName}'s staff.`
            : "Saved for you only.",
      );
      await queries.invalidateQueries({ queryKey: ["saved-reports", siteId] });
    });

  const remove = (report: SavedReport) =>
    attempt(async () => {
      await api(`/api/reports/saved/${report.id}?version=${String(report.version)}`, {
        method: "DELETE",
        site: siteId,
      });
      if (opened?.id === report.id) setOpened(undefined);
      await queries.invalidateQueries({ queryKey: ["saved-reports", siteId] });
    });

  const fieldOptions = fields.map((f) => ({ id: f.key, label: f.label }));
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("admin.reports.reports.reports")}</h1>
          <p className={styles.lead}>
            Lists of {props.siteName}'s records with the columns you choose, to read, download or
            keep.
          </p>
        </div>
      </div>

      <section className={styles.panel} aria-labelledby="saved-title">
        <h2 id="saved-title" className={styles.sectionTitle}>
          {t("admin.reports.reports.saved_reports")}
        </h2>
        {saved.data === undefined ? (
          saved.error === null ? (
            <p role="status">{t("admin.reports.reports.loading")}</p>
          ) : (
            <Note tone="amber">{problemText(saved.error)}</Note>
          )
        ) : saved.data.reports.length === 0 ? (
          <p className={styles.meta}>{t("admin.reports.reports.none_yet_build_one_below")}</p>
        ) : (
          <ul aria-label={t("admin.reports.reports.saved_reports")}>
            {saved.data.reports.map((r) => (
              <li key={r.id}>
                <Button
                  variant="link"
                  onPress={() => {
                    load(r);
                  }}
                >
                  Open {r.name}
                </Button>
                <span className={styles.meta}>
                  {r.organization === true
                    ? t("admin.reports.reports.organizations")
                    : r.mine
                      ? r.sharedSiteId === null
                        ? t("admin.reports.reports.yours")
                        : t("admin.reports.reports.yours_shared")
                      : t("admin.reports.reports.shared_with_you")}
                </span>
                {changeable(r) ? (
                  <>
                    {" "}
                    <Button
                      variant="link"
                      isDisabled={busy}
                      onPress={() => {
                        void remove(r);
                      }}
                    >
                      Delete {r.name}
                    </Button>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="build-title">
        <h2 id="build-title" className={styles.sectionTitle}>
          {opened === undefined
            ? t("admin.reports.reports.build_a_report")
            : `Report: ${opened.name}`}
        </h2>
        <Choice
          label={t("reports.source.label")}
          value={source}
          onChange={(v) => {
            const next: Source = v === "events" || isOther(v) ? v : "records";
            setSource(next);
            setColumns(
              next === "events"
                ? ["event_on", "event_type", "title"]
                : isOther(next)
                  ? ["title", ...OTHER_SOURCES[next].slice(1, 3).map((c) => c.key)]
                  : ["title"],
            );
            setFilters([]);
            setSortColumn("");
            setGroupBy("");
            setResult(undefined);
          }}
          options={[
            { id: "records", label: t("reports.source.records") },
            { id: "events", label: t("reports.source.events") },
            { id: "accessions", label: t("reports.source.accessions") },
            { id: "donors", label: t("reports.source.donors") },
            { id: "loans", label: t("reports.source.loans") },
            { id: "containers", label: t("reports.source.containers") },
            { id: "assessments", label: t("reports.source.assessments") },
            { id: "members", label: t("reports.source.members") },
          ]}
        />
        {other ? (
          <p className={styles.meta}>{t("reports.source.help")}</p>
        ) : (
          <Choice
            label={t("admin.reports.reports.records_of_the_type")}
            value={recordType}
            onChange={(v) => {
              setRecordType(v);
              setColumns(["title"]);
              setFilters([]);
              setSortColumn("");
              setGroupBy("");
              setResult(undefined);
            }}
            options={(types.data ?? []).map((t) => ({ id: t.key, label: t.label }))}
            placeholder={t("admin.reports.reports.choose_a_record_type")}
          />
        )}
        {!ready ? null : (
          <>
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>{t("admin.reports.reports.columns")}</legend>
              <div className={styles.parts}>
                {fields.map((f) => (
                  <Check
                    key={f.key}
                    label={f.label}
                    isSelected={columns.includes(f.key)}
                    onChange={(on) => {
                      setColumns(on ? [...columns, f.key] : columns.filter((c) => c !== f.key));
                    }}
                  />
                ))}
              </div>
            </fieldset>
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>
                {other
                  ? t("reports.only_rows_where")
                  : events
                    ? t("admin.reports.reports.only_events_where")
                    : t("admin.reports.reports.only_records_where")}
              </legend>
              {filters.map((f, i) => (
                <div
                  key={i}
                  className={styles.parts}
                  role="group"
                  aria-label={`Filter ${String(i + 1)}`}
                >
                  <Choice
                    label={t("admin.reports.reports.column")}
                    value={f.column}
                    options={fieldOptions}
                    onChange={(v) => {
                      setFilters(filters.map((x, j) => (j === i ? { ...x, column: v } : x)));
                    }}
                  />
                  <Choice
                    label={t("admin.reports.reports.test")}
                    value={f.op}
                    options={OPS.map((o) => ({ id: o.id, label: o.label }))}
                    onChange={(v) => {
                      setFilters(filters.map((x, j) => (j === i ? { ...x, op: v } : x)));
                    }}
                  />
                  {NO_VALUE.has(f.op) ? null : (
                    <TextInput
                      label={t("admin.reports.reports.value")}
                      value={f.value}
                      maxLength={200}
                      onChange={(v) => {
                        setFilters(filters.map((x, j) => (j === i ? { ...x, value: v } : x)));
                      }}
                    />
                  )}
                  <Button
                    variant="link"
                    onPress={() => {
                      setFilters(filters.filter((_, j) => j !== i));
                    }}
                  >
                    Remove filter {String(i + 1)}
                  </Button>
                </div>
              ))}
              {filters.length >= 10 ? null : (
                <Button
                  variant="secondary"
                  onPress={() => {
                    setFilters([...filters, { column: "title", op: "contains", value: "" }]);
                  }}
                >
                  {t("admin.reports.reports.add_a_filter")}
                </Button>
              )}
            </fieldset>
            <div className={styles.parts}>
              <Choice
                label={t("admin.reports.reports.sort_by")}
                value={sortColumn}
                options={[{ id: "", label: "No sorting" }, ...fieldOptions]}
                onChange={setSortColumn}
              />
              <Choice
                label={t("admin.reports.reports.order")}
                value={direction}
                options={[
                  { id: "asc", label: "A to Z, oldest first" },
                  { id: "desc", label: "Z to A, newest first" },
                ]}
                onChange={(v) => {
                  setDirection(v === "desc" ? "desc" : "asc");
                }}
              />
              <Choice
                label={t("admin.reports.reports.count_by")}
                value={groupBy}
                options={[{ id: "", label: "No counts" }, ...fieldOptions]}
                onChange={setGroupBy}
              />
            </div>
            <div>
              <Button
                variant="primary"
                isDisabled={busy || columns.length === 0}
                onPress={() => void run()}
              >
                {busy
                  ? t("admin.reports.reports.working")
                  : t("admin.reports.reports.run_the_report")}
              </Button>{" "}
              <Button
                variant="secondary"
                isDisabled={busy || columns.length === 0}
                onPress={() => void download("csv")}
              >
                {t("admin.reports.reports.download_as_csv")}
              </Button>{" "}
              <Button
                variant="secondary"
                isDisabled={busy || columns.length === 0}
                onPress={() => void download("pdf")}
              >
                {t("admin.reports.reports.download_as_pdf")}
              </Button>
            </div>
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>{t("admin.reports.reports.keep_it")}</legend>
              <div className={styles.parts}>
                <TextInput
                  label={t("admin.reports.reports.name")}
                  value={name}
                  onChange={setName}
                  maxLength={200}
                />
                {organization ? null : (
                  <Check
                    label={`Share with ${props.siteName}'s staff`}
                    isSelected={shared}
                    onChange={setShared}
                  />
                )}
                {mayKeep ? (
                  <Check
                    label={t("admin.reports.reports.keep_for_organization")}
                    isSelected={organization}
                    onChange={setOrganization}
                  />
                ) : null}
              </div>
              {organization ? (
                <p className={styles.meta}>
                  {t("admin.reports.reports.keep_for_organization_help")}
                </p>
              ) : null}
              <p className={styles.meta}>{t("admin.reports.reports.others_it_is_shared_with")}</p>
              <Button
                variant="secondary"
                isDisabled={busy || name.trim() === "" || columns.length === 0}
                onPress={() => void save(false)}
              >
                {keepsOpened
                  ? t("admin.reports.reports.save_changes")
                  : t("admin.reports.reports.save_the_report")}
              </Button>
              {keepsOpened ? (
                <>
                  {" "}
                  <Button variant="link" isDisabled={busy} onPress={() => void save(true)}>
                    {t("admin.reports.reports.save_as_a_new_report")}
                  </Button>
                </>
              ) : null}
            </fieldset>
          </>
        )}
        {note === undefined ? null : <Note tone="blue">{note}</Note>}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </section>

      {result === undefined ? null : (
        <section className={styles.panel} aria-labelledby="result-title">
          <h2 id="result-title" className={styles.sectionTitle}>
            {other
              ? t("reports.rows", { count: result.total })
              : result.total === 1
                ? t("admin.reports.reports.1_record")
                : `${String(result.total)} records`}
          </h2>
          {other && (result.rowsCut || result.truncated) ? (
            <Note tone="amber">{t("reports.rows_cut")}</Note>
          ) : result.rowsCut || result.truncated ? (
            <Note tone="amber">{t("admin.reports.reports.not_every_record_is_shown")}</Note>
          ) : null}
          {result.groups === undefined ? null : (
            <ul aria-label={t("admin.reports.reports.counts")}>
              {result.groups.map((g) => (
                <li key={g.value}>
                  {g.value === "" ? t("admin.reports.reports.empty") : g.value}: {String(g.count)}
                </li>
              ))}
            </ul>
          )}
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  {result.columns.map((c) => (
                    <th key={c.key} scope="col">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {/* The site's collection assessments (T-134, D-405). */}
      <AssessmentReport siteId={siteId} siteName={props.siteName} />
    </>
  );
}
