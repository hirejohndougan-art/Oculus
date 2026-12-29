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
import { useRef, useState } from "react";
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
  {
    id: "is",
    get label() {
      return t("admin.reports.reports.is");
    },
  },
  {
    id: "is_not",
    get label() {
      return t("admin.reports.reports.is_not");
    },
  },
  {
    id: "contains",
    get label() {
      return t("admin.reports.reports.contains");
    },
  },
  {
    id: "empty",
    get label() {
      return t("admin.reports.reports.is_empty");
    },
  },
  {
    id: "not_empty",
    get label() {
      return t("admin.reports.reports.is_not_empty");
    },
  },
  {
    id: "from",
    get label() {
      return t("admin.reports.reports.from_date");
    },
  },
  {
    id: "to",
    get label() {
      return t("admin.reports.reports.to_date");
    },
  },
] as const;
const NO_VALUE = new Set(["empty", "not_empty"]);
const BUILT_IN = [
  {
    key: "title",
    get label() {
      return t("admin.reports.reports.title");
    },
  },
  {
    key: "state",
    get label() {
      return t("admin.reports.reports.status");
    },
  },
  {
    key: "updated",
    get label() {
      return t("admin.reports.reports.last_changed");
    },
  },
];

interface Filter {
  readonly column: string;
  readonly op: string;
  readonly value: string;
}

/** An events report's own columns (T-159b3): one row per collection management event. */
const EVENT_COLUMNS = [
  {
    key: "event_type",
    get label() {
      return t("admin.reports.reports.event");
    },
  },
  {
    key: "event_on",
    get label() {
      return t("admin.reports.reports.event_day");
    },
  },
  {
    key: "event_by",
    get label() {
      return t("admin.reports.reports.event_by");
    },
  },
  {
    key: "event_outcome",
    get label() {
      return t("admin.reports.reports.outcome");
    },
  },
];

/**
 * Sources that aren't records (T-143d, D-465) and their columns, as core's
 * `REPORT_SOURCE_FIELDS` (a test keeps the two the same). Besides these,
 * `title` (the row's name) and, for accessions, `updated`.
 */
const OTHER_SOURCES = {
  accessions: [
    {
      key: "number",
      get label() {
        return t("admin.reports.reports.accession_number");
      },
    },
    {
      key: "received_on",
      get label() {
        return t("admin.reports.reports.received");
      },
    },
    {
      key: "method",
      get label() {
        return t("admin.reports.reports.method");
      },
    },
    {
      key: "source_agent",
      get label() {
        return t("admin.reports.reports.source");
      },
    },
    {
      key: "materials",
      get label() {
        return t("admin.reports.reports.materials");
      },
    },
    {
      key: "deed_status",
      get label() {
        return t("admin.reports.reports.deed_of_gift");
      },
    },
    {
      key: "deed_signed_on",
      get label() {
        return t("admin.reports.reports.deed_signed");
      },
    },
    {
      key: "records",
      get label() {
        return t("admin.reports.reports.records");
      },
    },
    {
      key: "restrictions",
      get label() {
        return t("admin.reports.reports.restrictions");
      },
    },
    {
      key: "note",
      get label() {
        return t("admin.reports.reports.note");
      },
    },
  ],
  donors: [
    {
      key: "name",
      get label() {
        return t("admin.reports.reports.donor");
      },
    },
    {
      key: "accessions",
      get label() {
        return t("admin.reports.reports.accessions");
      },
    },
    {
      key: "last_received_on",
      get label() {
        return t("admin.reports.reports.last_received");
      },
    },
    {
      key: "has_contact",
      get label() {
        return t("admin.reports.reports.contact_details_saved");
      },
    },
  ],
  loans: [
    {
      key: "number",
      get label() {
        return t("admin.reports.reports.loan_number");
      },
    },
    {
      key: "direction",
      get label() {
        return t("admin.reports.reports.direction");
      },
    },
    {
      key: "agent",
      get label() {
        return t("admin.reports.reports.lender_or_borrower");
      },
    },
    {
      key: "begin_on",
      get label() {
        return t("admin.reports.reports.begins");
      },
    },
    {
      key: "end_on",
      get label() {
        return t("admin.reports.reports.due_back");
      },
    },
    {
      key: "status",
      get label() {
        return t("admin.reports.reports.agreement");
      },
    },
    {
      key: "phase",
      get label() {
        return t("admin.reports.reports.where_it_stands");
      },
    },
    {
      key: "purpose",
      get label() {
        return t("admin.reports.reports.purpose");
      },
    },
    {
      key: "items",
      get label() {
        return t("admin.reports.reports.items");
      },
    },
    {
      key: "valuation",
      get label() {
        return t("admin.reports.reports.valuation");
      },
    },
    {
      key: "insurance",
      get label() {
        return t("admin.reports.reports.insurance");
      },
    },
  ],
  containers: [
    {
      key: "name",
      get label() {
        return t("admin.reports.reports.container");
      },
    },
    {
      key: "container_type",
      get label() {
        return t("admin.reports.reports.kind");
      },
    },
    {
      key: "indicator",
      get label() {
        return t("admin.reports.reports.number");
      },
    },
    {
      key: "barcode",
      get label() {
        return t("admin.reports.reports.barcode");
      },
    },
    {
      key: "place",
      get label() {
        return t("admin.reports.reports.where");
      },
    },
    {
      key: "profile",
      get label() {
        return t("admin.reports.reports.profile");
      },
    },
    {
      key: "note",
      get label() {
        return t("admin.reports.reports.note");
      },
    },
  ],
  assessments: [
    {
      key: "record",
      get label() {
        return t("admin.reports.reports.assessed");
      },
    },
    {
      key: "assessed_on",
      get label() {
        return t("admin.reports.reports.assessed_on");
      },
    },
    {
      key: "assessed_by",
      get label() {
        return t("admin.reports.reports.assessed_by");
      },
    },
    {
      key: "condition",
      get label() {
        return t("admin.reports.reports.condition");
      },
    },
    {
      key: "priority",
      get label() {
        return t("admin.reports.reports.priority");
      },
    },
    {
      key: "processing",
      get label() {
        return t("admin.reports.reports.processing");
      },
    },
    {
      key: "research_value",
      get label() {
        return t("admin.reports.reports.research_value");
      },
    },
    {
      key: "linear_feet",
      get label() {
        return t("admin.reports.reports.linear_feet");
      },
    },
    {
      key: "items",
      get label() {
        return t("admin.reports.reports.items");
      },
    },
    {
      key: "valuation",
      get label() {
        return t("admin.reports.reports.valuation");
      },
    },
    {
      key: "note",
      get label() {
        return t("admin.reports.reports.note");
      },
    },
  ],
  members: [
    {
      key: "name",
      get label() {
        return t("admin.reports.reports.member");
      },
    },
    {
      key: "level",
      get label() {
        return t("admin.reports.reports.level");
      },
    },
    {
      key: "dues",
      get label() {
        return t("admin.reports.reports.dues");
      },
    },
    {
      key: "status",
      get label() {
        return t("admin.reports.reports.status");
      },
    },
    {
      key: "joined_on",
      get label() {
        return t("admin.reports.reports.joined");
      },
    },
    {
      key: "renewed_on",
      get label() {
        return t("admin.reports.reports.renewed");
      },
    },
    {
      key: "expires_on",
      get label() {
        return t("admin.reports.reports.ends");
      },
    },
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
  const [deleting, setDeleting] = useState<string>();
  // Goes up when another report takes the form: a late answer about the last one is not this one's (S-2001).
  const form = useRef(0);

  // What the choices are made from, when it couldn't be read at all.
  const unread =
    (types.data === undefined ? types.error : null) ??
    (templates.data === undefined ? templates.error : null);
  const type = types.data?.find((t) => t.key === recordType);
  const template = templates.data?.find((t) => t.key === type?.defaultTemplateKey)?.template;
  const eventKeys = new Set(EVENT_COLUMNS.map((c) => c.key));
  const offered = other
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
  // Columns a saved report uses that its template has lost: shown, so they can be taken off (S-2002).
  const gone =
    other || templates.data === undefined || types.data === undefined
      ? []
      : [...new Set([...columns, ...filters.map((f) => f.column), sortColumn, groupBy])].filter(
          (key) => key !== "" && !offered.some((f) => f.key === key),
        );
  const fields = [
    ...offered,
    ...gone.map((key) => ({
      key,
      label: t("admin.reports.reports.no_longer_there", { name: key }),
    })),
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
    form.current += 1;
    setProblem(undefined);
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
      const asked = form.current;
      const reply = await api<RunReply>("/api/reports/run", {
        method: "POST",
        site: siteId,
        body: { definition: definition() },
      });
      if (form.current === asked) setResult(reply);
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
      const asked = form.current;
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
      if (form.current === asked) {
        setOpened(reply.report);
        setNote(
          organization
            ? t("admin.reports.reports.saved_for_organization")
            : shared
              ? t("admin.reports.reports.saved_and_shared_with_site_name", {
                  siteName: props.siteName,
                })
              : t("admin.reports.reports.saved_for_you_only"),
        );
      }
      await queries.invalidateQueries({ queryKey: ["saved-reports", siteId] });
    });

  const remove = (report: SavedReport) =>
    attempt(async () => {
      await api(`/api/reports/saved/${report.id}?version=${String(report.version)}`, {
        method: "DELETE",
        site: siteId,
      });
      setDeleting(undefined);
      setOpened((now) => (now?.id === report.id ? undefined : now));
      await queries.invalidateQueries({ queryKey: ["saved-reports", siteId] });
    });

  const fieldOptions = fields.map((f) => ({ id: f.key, label: f.label }));
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("admin.reports.reports.reports")}</h1>
          <p className={styles.lead}>
            {t("admin.reports.reports.lists_of_site_name_s_records", { siteName: props.siteName })}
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
                  {t("admin.reports.reports.open_name", { name: r.name })}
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
                    {deleting === r.id ? (
                      <>
                        <Button
                          variant="link"
                          isDisabled={busy}
                          onPress={() => {
                            void remove(r);
                          }}
                        >
                          {t("admin.reports.reports.yes_delete_name", { name: r.name })}
                        </Button>{" "}
                        <Button
                          variant="link"
                          onPress={() => {
                            setDeleting(undefined);
                          }}
                        >
                          {t("admin.sets.sets.keep_it")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="link"
                        isDisabled={busy}
                        onPress={() => {
                          setDeleting(r.id);
                        }}
                      >
                        {t("admin.reports.reports.delete_name", { name: r.name })}
                      </Button>
                    )}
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
            : t("admin.reports.reports.report_opened", { opened: opened.name })}
        </h2>
        <Choice
          label={t("reports.source.label")}
          value={source}
          onChange={(v) => {
            const next: Source = v === "events" || isOther(v) ? v : "records";
            form.current += 1;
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
              form.current += 1;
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
        {other || unread === null ? null : (
          <Note tone="amber" alert>
            {problemText(unread)}
          </Note>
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
                  aria-label={t("admin.reports.reports.filter_value", { value: i + 1 })}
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
                    {t("admin.reports.reports.remove_filter_value", { value: i + 1 })}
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
                options={[
                  { id: "", label: t("admin.reports.reports.no_sorting") },
                  ...fieldOptions,
                ]}
                onChange={setSortColumn}
              />
              <Choice
                label={t("admin.reports.reports.order")}
                value={direction}
                options={[
                  { id: "asc", label: t("admin.reports.reports.a_to_z_oldest_first") },
                  { id: "desc", label: t("admin.reports.reports.z_to_a_newest_first") },
                ]}
                onChange={(v) => {
                  setDirection(v === "desc" ? "desc" : "asc");
                }}
              />
              <Choice
                label={t("admin.reports.reports.count_by")}
                value={groupBy}
                options={[{ id: "", label: t("admin.reports.reports.no_counts") }, ...fieldOptions]}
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
                    label={t("admin.reports.reports.share_with_site_name_s_staff", {
                      siteName: props.siteName,
                    })}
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
              : t("admin.reports.reports.n_records", { total: result.total })}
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
