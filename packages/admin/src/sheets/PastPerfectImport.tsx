/**
 * Moving from PastPerfect (S-554, D-720), for system managers: choose the
 * exported files or the data folder's tables, read what each is and what
 * would be made, then bring them in, in two steps: the people and records,
 * which can be taken back whole, then what the registers keep for good.
 * Nothing is saved before its button. The files go to the server with every
 * call and are never kept there; every word of them is shown as text. Its
 * own chunk, loaded when the screen is opened.
 */
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { Choice } from "../records/controls";
import { recordPath } from "../records/model";
import { useTemplates } from "../records/queries";
import ui from "../components/ui.module.css";
import styles from "../records/Records.module.css";
import { SheetFiles } from "./SheetFiles";
import { FIELD_KINDS, SHEET_LEVELS, sheetProblem, type FileRow } from "./sheetApi";

const CATALOGS = ["objects", "photos", "archives", "library"] as const;
type Catalog = (typeof CATALOGS)[number];
const KINDS = [
  ...CATALOGS,
  "contacts",
  "accessions",
  "custody",
  "dues",
  "donations",
  "pledges",
  "locations",
  "exhibits",
  "exhibit_items",
  "loans",
  "loan_items",
] as const;
const isCatalog = (kind: string): kind is Catalog => (CATALOGS as readonly string[]).includes(kind);
const MAX_LISTED = 50;

type Stage = "records" | "registers";
type Columns = Readonly<Partial<Record<Catalog, Readonly<Record<string, string>>>>>;

interface Refused {
  readonly from: string;
  readonly row: number;
  readonly label: string;
  readonly why: string;
}

/** A contact likely here already: linked to that person, unless kept apart. */
interface Matched {
  readonly row: number;
  readonly name: string;
  readonly recordId: string;
  readonly title: string;
  readonly by: "name" | "email";
}

interface Checked {
  readonly importId: string;
  readonly begun: { readonly startedAt: string; readonly made: number } | null;
  readonly files: readonly {
    readonly name: string;
    readonly kind: string | null;
    readonly rows: number;
    readonly problem?: string;
    readonly memoMissing?: true;
  }[];
  readonly plan: {
    readonly templates: Readonly<Partial<Record<Catalog | "agents", string>>>;
    readonly catalogs: readonly {
      readonly catalog: Catalog;
      readonly make: number;
      readonly here: number;
      readonly refused: readonly {
        readonly row: number;
        readonly title: string;
        readonly problems: readonly string[];
      }[];
      readonly filled: Readonly<Record<string, number>>;
      readonly problem?: string;
    }[];
    readonly people: {
      readonly make: number;
      readonly matched: readonly Matched[];
      readonly alike: readonly { readonly rows: readonly number[]; readonly by: string }[];
    };
    readonly counts: Readonly<Record<string, number>>;
    readonly refused: readonly Refused[];
    readonly columns: readonly {
      readonly kind: string;
      readonly column: string;
      readonly rows: number;
      readonly goes: "notes" | "left" | "never";
    }[];
    readonly files: readonly FileRow[];
  };
}

interface Ran {
  readonly made: number;
  readonly here: number;
  readonly refused: readonly Refused[];
  readonly done: number;
  readonly total: number;
  readonly next?: number;
  readonly files?: readonly FileRow[];
}

interface PastImport {
  readonly id: string;
  readonly startedAt: string;
  readonly undoneAt: string | null;
  readonly made: number;
  readonly undone: number;
  readonly left: number;
}

interface Undone {
  readonly undone: number;
  readonly remaining: number;
  readonly left: readonly {
    readonly thing: string;
    readonly key: string;
    readonly targetId: string | null;
    readonly why: string;
  }[];
}

const PAST = "pastperfect-imports";

/** The name of a thing an import makes, how many of it. */
const thing = (name: string, count: number): string =>
  t(`admin.pastperfect.thing.${name}`, { count });
const kindName = (kind: string): string => t(`admin.pastperfect.kind.${kind}`);

export default function PastPerfectImport(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const templates = useTemplates(siteId);
  const reauth = useReauthenticated(t("admin.pastperfect.reauth"));
  const [files, setFiles] = useState<readonly File[]>([]);
  const [chosen, setChosen] = useState<Readonly<Partial<Record<Catalog | "agents", string>>>>({});
  const [kinds, setKinds] = useState<Readonly<Record<string, string>>>({});
  const [columns, setColumns] = useState<Columns>({});
  /** The contacts made people of their own, by row. */
  const [separate, setSeparate] = useState<ReadonlyMap<number, Matched>>(new Map());
  const [level, setLevel] = useState("collection");
  const [currency, setCurrency] = useState("USD");
  const [checked, setChecked] = useState<Checked>();
  /** True once a choice changed since the check. */
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState<"check" | Stage>();
  const [progress, setProgress] = useState<{ readonly done: number; readonly total: number }>();
  const [ran, setRan] = useState<Readonly<Partial<Record<Stage, Ran>>>>({});
  const [problem, setProblem] = useState<string>();
  const fileInput = useId();

  const plan = checked?.plan;

  /** One call with the choices and every file; throws what the server refused. */
  function post<T>(path: string): Promise<T> {
    const head = new TextEncoder().encode(
      JSON.stringify({
        files: files.map((f) => ({ name: f.name, size: f.size })),
        templates: chosen,
        kinds,
        columns,
        separate: [...separate.keys()],
        level,
        currency: currency.trim().toUpperCase(),
      }),
    );
    return api<T>(`${path}${path.includes("?") ? "&" : "?"}head=${String(head.length)}`, {
      method: "POST",
      file: { content: new Blob([head, ...files]), name: "pastperfect" },
      site: siteId,
    });
  }

  async function check() {
    reauth.cancel();
    setBusy("check");
    setProblem(undefined);
    setRan({});
    try {
      const got = await post<Checked>("/api/pastperfect-imports/plan");
      setChecked(got);
      setChosen({ ...got.plan.templates });
      setStale(false);
    } catch (error) {
      setProblem(sheetProblem(error));
    } finally {
      setBusy(undefined);
    }
  }

  /** A whole stage, call after call, saying how far it is. */
  async function bringIn(stage: Stage) {
    if (checked === undefined) return;
    setProblem(undefined);
    await reauth.run(async () => {
      setBusy(stage);
      setProgress(undefined);
      let all: Ran = { made: 0, here: 0, refused: [], done: 0, total: 0 };
      try {
        let after = 0;
        for (;;) {
          const got = await post<Ran>(
            `/api/pastperfect-imports/${checked.importId}/run?stage=${stage}${after === 0 ? "" : `&after=${String(after)}`}`,
          );
          all = {
            ...got,
            made: all.made + got.made,
            here: all.here + got.here,
            refused: [...all.refused, ...got.refused],
          };
          setProgress({ done: got.done, total: got.total });
          if (got.next === undefined) break;
          // A call that got nowhere would be sent for ever.
          if (got.next <= after) throw new Error("The import isn't moving on.");
          after = got.next;
        }
        setRan((r) => ({ ...r, [stage]: all }));
      } catch (error) {
        if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
        // What was made so far stays, and the same button goes on from there.
        setProblem(`${sheetProblem(error)} ${t("admin.pastperfect.go_on")}`);
      } finally {
        setBusy(undefined);
        setProgress(undefined);
        await queries.invalidateQueries({ queryKey: [PAST] });
      }
    });
  }

  function change(work: () => void) {
    // An import waiting for the password was for the choices before: dropped (S-1843).
    reauth.cancel();
    work();
    setStale(true);
  }

  const templateOptions = (kind: string) =>
    (templates.data ?? [])
      .filter((x) => x.template.appliesTo.some((k) => k === kind))
      .map((x) => ({ id: x.key, label: x.template.label }));
  const kindOf = (catalog: Catalog): string =>
    catalog === "archives" ? "archival_unit" : "object";
  /** The fields a column of this catalog can go to. */
  const fieldOptions = (catalog: Catalog) => [
    { id: "", label: t("admin.pastperfect.notes") },
    ...(templates.data?.find((x) => x.key === plan?.templates[catalog])?.template.fields ?? [])
      .filter((f) => FIELD_KINDS.has(f.kind) && f.kind !== "identifier")
      .map((f) => ({ id: f.key, label: f.label })),
  ];
  // A column sent to a field is no longer among the notes: it stays listed, to be sent back.
  const sent = CATALOGS.flatMap((catalog) =>
    Object.entries(columns[catalog] ?? {})
      .filter(([, field]) => field !== "")
      .map(([column]) => ({ kind: catalog, column })),
  );
  const noted = [
    ...sent,
    ...(plan?.columns ?? []).filter(
      (c) => c.goes === "notes" && !sent.some((s) => s.kind === c.kind && s.column === c.column),
    ),
  ];
  // The same for a contact kept apart: a check no longer matches it (S-1844).
  const matched = [
    ...(plan?.people.matched ?? []),
    ...[...separate.values()].filter((m) => plan?.people.matched.every((x) => x.row !== m.row)),
  ].sort((a, b) => a.row - b.row);
  const listOf = (goes: "left" | "never") =>
    (plan?.columns ?? [])
      .filter((c) => c.goes === goes)
      .map((c) => `${c.column} (${kindName(c.kind)})`)
      .join(", ");
  const left = listOf("left");
  const never = listOf("never");
  const waits = busy !== undefined || stale;
  const blocked = plan?.catalogs.some((c) => c.problem !== undefined) === true;
  const pictures = ran.registers?.files ?? ran.records?.files ?? plan?.files ?? [];
  const pictureTemplate = plan?.templates.photos ?? plan?.templates.objects ?? "";

  const refusals = (list: readonly Refused[], label: string) =>
    list.length === 0 ? null : (
      <>
        <p>{label}</p>
        <ul aria-label={label}>
          {list.slice(0, MAX_LISTED).map((r) => (
            <li key={`${r.from} ${String(r.row)} ${r.label} ${r.why}`}>
              {r.row === 0
                ? kindName(r.from)
                : t("admin.pastperfect.place", { table: kindName(r.from), row: r.row })}
              {r.label === "" ? "" : `, ${r.label}`}: {r.why}
            </li>
          ))}
        </ul>
        {list.length > MAX_LISTED ? (
          <p>{t("admin.pastperfect.more", { count: list.length - MAX_LISTED })}</p>
        ) : null}
      </>
    );

  const outcome = (stage: Stage) => {
    const got = ran[stage];
    return got === undefined ? null : (
      <>
        <Note tone={got.refused.length === 0 ? "green" : "amber"}>
          {t("admin.pastperfect.ran", {
            made: got.made,
            here: got.here,
            refused: got.refused.length,
          })}
        </Note>
        {refusals(got.refused, t("admin.pastperfect.refused_done"))}
      </>
    );
  };
  const working = (stage: Stage) =>
    busy !== stage ? null : (
      <p role="status">
        {progress === undefined
          ? t("admin.pastperfect.starting")
          : t("admin.pastperfect.progress", { done: progress.done, total: progress.total })}
      </p>
    );

  return (
    <section className={styles.panel} aria-labelledby="pastperfect-title">
      <h1 id="pastperfect-title" className={styles.sectionTitle}>
        {t("admin.pastperfect.title")}
      </h1>
      <p className={styles.meta}>{t("admin.pastperfect.intro")}</p>
      <p className={styles.meta}>{t("admin.pastperfect.which_files")}</p>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={fileInput}>
          {t("admin.pastperfect.files")}
        </label>
        <input
          id={fileInput}
          type="file"
          multiple
          accept=".dbf,.fpt,.csv,.txt,.tab,.tsv,.xlsx"
          disabled={busy !== undefined}
          onChange={(event) => {
            reauth.cancel();
            setFiles([...(event.currentTarget.files ?? [])]);
            setChecked(undefined);
            setKinds({});
            setColumns({});
            setSeparate(new Map());
            setRan({});
            setProblem(undefined);
          }}
        />
      </div>
      <Field
        label={t("admin.pastperfect.currency")}
        help={t("admin.pastperfect.currency_help")}
        name="pastperfect-currency"
        value={currency}
        maxLength={3}
        onChange={(v) => {
          change(() => {
            setCurrency(v);
          });
        }}
      />
      <Button
        variant="secondary"
        isDisabled={busy !== undefined || files.length === 0}
        onPress={() => {
          void check();
        }}
      >
        {checked === undefined ? t("admin.pastperfect.check") : t("admin.pastperfect.check_again")}
      </Button>
      {busy === "check" ? <p role="status">{t("admin.pastperfect.checking")}</p> : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {checked === undefined || plan === undefined ? null : (
        <>
          {stale ? <Note tone="blue">{t("admin.pastperfect.stale")}</Note> : null}
          {checked.begun === null ? null : (
            <Note tone="blue">
              {t("admin.pastperfect.begun", {
                day: checked.begun.startedAt.slice(0, 10),
                count: checked.begun.made,
              })}
            </Note>
          )}
          <h2 className={styles.sectionTitle}>{t("admin.pastperfect.files_read")}</h2>
          <ul aria-label={t("admin.pastperfect.files_read")}>
            {checked.files.map((f) => (
              <li key={f.name}>
                <Choice
                  label={t("admin.pastperfect.file", { name: f.name, rows: f.rows })}
                  value={kinds[f.name] ?? f.kind ?? ""}
                  options={[
                    { id: "", label: t("admin.pastperfect.leave_out") },
                    ...KINDS.map((k) => ({ id: k, label: kindName(k) })),
                  ]}
                  isDisabled={busy !== undefined}
                  onChange={(v) => {
                    change(() => {
                      setKinds((k) => ({ ...k, [f.name]: v }));
                    });
                  }}
                />
                {f.problem === undefined ? null : <Note tone="amber">{f.problem}</Note>}
                {f.memoMissing === undefined ? null : (
                  <Note tone="amber">{t("admin.pastperfect.memo_missing")}</Note>
                )}
              </li>
            ))}
          </ul>

          <h2 className={styles.sectionTitle}>{t("admin.pastperfect.would_make")}</h2>
          <ul aria-label={t("admin.pastperfect.would_make")}>
            {Object.entries(plan.counts)
              .filter(([name]) => name !== "number_type")
              .map(([name, count]) => (
                <li key={name}>{thing(name, count)}</li>
              ))}
          </ul>
          {plan.catalogs.map((c) => (
            <div key={c.catalog}>
              <h3 className={styles.sectionTitle}>{kindName(c.catalog)}</h3>
              <p>{t("admin.pastperfect.catalog", { make: c.make, here: c.here })}</p>
              <Choice
                label={t("admin.pastperfect.template")}
                value={plan.templates[c.catalog] ?? ""}
                options={templateOptions(kindOf(c.catalog))}
                isDisabled={busy !== undefined}
                onChange={(v) => {
                  change(() => {
                    setChosen((x) => ({ ...x, [c.catalog]: v }));
                    setChecked({
                      ...checked,
                      plan: { ...plan, templates: { ...plan.templates, [c.catalog]: v } },
                    });
                  });
                }}
              />
              {c.catalog === "archives" ? (
                <Choice
                  label={t("sheet.level")}
                  value={level}
                  options={SHEET_LEVELS.map((l) => ({ id: l, label: l }))}
                  isDisabled={busy !== undefined}
                  onChange={(v) => {
                    change(() => {
                      setLevel(v);
                    });
                  }}
                />
              ) : null}
              {c.problem === undefined ? null : (
                <Note tone="amber" alert>
                  {c.problem}
                </Note>
              )}
              {Object.keys(c.filled).length === 0 ? null : (
                <p>
                  {t("admin.pastperfect.filled", {
                    fields: Object.entries(c.filled)
                      .map(([label, count]) => `${label} (${String(count)})`)
                      .join(", "),
                  })}
                </p>
              )}
              {refusals(
                c.refused.map((r) => ({
                  from: c.catalog,
                  row: r.row,
                  label: r.title,
                  why: r.problems.join(" "),
                })),
                t("admin.pastperfect.refused"),
              )}
            </div>
          ))}

          {matched.length === 0 ? null : (
            <>
              <h3 className={styles.sectionTitle}>{t("admin.pastperfect.matched")}</h3>
              <p>{t("admin.pastperfect.matched_help")}</p>
              <ul aria-label={t("admin.pastperfect.matched")}>
                {matched.map((m) => {
                  const path = recordPath(siteId, m.recordId);
                  return (
                    <li key={m.row}>
                      <label>
                        <input
                          type="checkbox"
                          checked={separate.has(m.row)}
                          disabled={busy !== undefined}
                          onChange={(event) => {
                            const next = new Map(separate);
                            if (event.currentTarget.checked) next.set(m.row, m);
                            else next.delete(m.row);
                            change(() => {
                              setSeparate(next);
                            });
                          }}
                        />{" "}
                        {t(
                          m.by === "email"
                            ? "admin.pastperfect.matched_email"
                            : "admin.pastperfect.matched_name",
                          { row: m.row, name: m.name, title: m.title },
                        )}
                      </label>{" "}
                      {path === undefined ? null : (
                        <TextLink href={path}>{t("admin.sheets.update.open")}</TextLink>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {plan.people.alike.length === 0 ? null : (
            <>
              <p>{t("admin.pastperfect.alike")}</p>
              <ul aria-label={t("admin.pastperfect.alike")}>
                {plan.people.alike.slice(0, MAX_LISTED).map((a) => (
                  <li key={`${a.by} ${a.rows.join()}`}>
                    {t(
                      a.by === "email"
                        ? "admin.pastperfect.alike_email"
                        : "admin.pastperfect.alike_name",
                      { rows: a.rows.join(", ") },
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {refusals(plan.refused, t("admin.pastperfect.refused"))}

          {noted.length === 0 ? null : (
            <details>
              <summary>{t("admin.pastperfect.columns", { count: noted.length })}</summary>
              <p>{t("admin.pastperfect.columns_help")}</p>
              <ul aria-label={t("admin.pastperfect.columns", { count: noted.length })}>
                {noted.map((c) => (
                  <li key={`${c.kind} ${c.column}`}>
                    {isCatalog(c.kind) ? (
                      <Choice
                        label={t("admin.pastperfect.column", {
                          column: c.column,
                          table: kindName(c.kind),
                        })}
                        value={columns[c.kind]?.[c.column] ?? ""}
                        options={fieldOptions(c.kind)}
                        isDisabled={busy !== undefined}
                        onChange={(v) => {
                          const { kind } = c;
                          change(() => {
                            setColumns((all) => ({
                              ...all,
                              [kind]: { ...all[kind as Catalog], [c.column]: v },
                            }));
                          });
                        }}
                      />
                    ) : (
                      t("admin.pastperfect.column", {
                        column: c.column,
                        table: kindName(c.kind),
                      })
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {left === "" ? null : (
            <Note tone="amber">{t("admin.pastperfect.left", { columns: left })}</Note>
          )}
          {never === "" ? null : (
            <Note tone="blue">{t("admin.pastperfect.never", { columns: never })}</Note>
          )}

          {reauth.form}
          <h2 className={styles.sectionTitle}>{t("admin.pastperfect.step_records")}</h2>
          <p>{t("admin.pastperfect.step_records_help")}</p>
          <Button
            variant="primary"
            isDisabled={waits || blocked}
            onPress={() => {
              void bringIn("records");
            }}
          >
            {t("admin.pastperfect.bring_records")}
          </Button>
          {working("records")}
          {outcome("records")}

          <h2 className={styles.sectionTitle}>{t("admin.pastperfect.step_registers")}</h2>
          <p>{t("admin.pastperfect.step_registers_help")}</p>
          <Button
            variant="primary"
            isDisabled={waits || (ran.records === undefined && checked.begun === null)}
            onPress={() => {
              void bringIn("registers");
            }}
          >
            {t("admin.pastperfect.bring_registers")}
          </Button>
          {working("registers")}
          {outcome("registers")}
          <SheetFiles
            key={checked.importId}
            siteId={siteId}
            rows={pictures}
            saved={pictures.some((r) => r.recordId !== undefined)}
            existing={checked.begun !== null}
            templateKey={pictureTemplate}
          />
        </>
      )}
      <PastImports siteId={siteId} isDisabled={busy !== undefined} />
    </section>
  );
}

/** The site's imports, each with its undo, asked twice. */
function PastImports(props: { readonly siteId: string; readonly isDisabled: boolean }) {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("admin.pastperfect.reauth_undo"));
  const [asking, setAsking] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Undone>();
  const [problem, setProblem] = useState<string>();
  const list = useQuery({
    queryKey: [PAST, props.siteId],
    queryFn: () =>
      api<{ imports: readonly PastImport[] }>("/api/pastperfect-imports", { site: props.siteId }),
  });
  if (list.error !== null) {
    return (
      <Note tone="amber" alert>
        {list.error instanceof ApiError && list.error.code === "not_permitted"
          ? t("admin.pastperfect.not_permitted")
          : sheetProblem(list.error)}
      </Note>
    );
  }
  const imports = list.data?.imports ?? [];
  if (imports.length === 0) return null;

  async function undo(id: string) {
    setAsking(undefined);
    setProblem(undefined);
    await reauth.run(async () => {
      setBusy(true);
      let all: Undone = { undone: 0, remaining: 0, left: [] };
      try {
        for (;;) {
          const got = await api<Undone>(`/api/pastperfect-imports/${id}/undo`, {
            body: {},
            site: props.siteId,
          });
          all = {
            undone: all.undone + got.undone,
            remaining: got.remaining,
            left: [...all.left, ...got.left],
          };
          setResult(all);
          if (got.remaining === 0 || got.undone + got.left.length === 0) break;
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
        setProblem(sheetProblem(error));
      } finally {
        setBusy(false);
        await queries.invalidateQueries({ queryKey: [PAST] });
      }
    });
  }

  return (
    <section aria-labelledby="pastperfect-past">
      <h2 id="pastperfect-past" className={styles.sectionTitle}>
        {t("admin.pastperfect.past")}
      </h2>
      {reauth.form}
      <ul aria-label={t("admin.pastperfect.past")}>
        {imports.map((i) => {
          const open = i.made - i.undone - i.left;
          return (
            <li key={i.id}>
              {t("admin.pastperfect.past_one", {
                day: i.startedAt.slice(0, 10),
                made: i.made,
                undone: i.undone,
                left: i.left,
              })}{" "}
              {open <= 0 ? null : asking === i.id ? (
                <>
                  {t("admin.pastperfect.undo_ask")}{" "}
                  <Button
                    variant="secondary"
                    onPress={() => {
                      void undo(i.id);
                    }}
                  >
                    {t("admin.pastperfect.undo_yes")}
                  </Button>{" "}
                  <Button
                    variant="link"
                    onPress={() => {
                      setAsking(undefined);
                    }}
                  >
                    {t("admin.sheets.past.no")}
                  </Button>
                </>
              ) : (
                <Button
                  variant="link"
                  isDisabled={busy || props.isDisabled}
                  onPress={() => {
                    setAsking(i.id);
                  }}
                >
                  {t("admin.pastperfect.undo")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {busy ? <p role="status">{t("admin.pastperfect.undoing")}</p> : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {result === undefined || busy ? null : (
        <>
          <Note tone="green">{t("admin.pastperfect.undone", { count: result.undone })}</Note>
          {result.left.length === 0 ? null : (
            <>
              <p>{t("admin.pastperfect.undo_left")}</p>
              <ul aria-label={t("admin.pastperfect.undo_left")}>
                {result.left.slice(0, MAX_LISTED).map((l) => {
                  const path =
                    l.targetId !== null && (l.thing === "record" || l.thing === "agent")
                      ? recordPath(props.siteId, l.targetId)
                      : undefined;
                  return (
                    <li key={l.key}>
                      {thing(l.thing, 1)}: {l.why}{" "}
                      {path === undefined ? null : (
                        <TextLink href={path}>{t("admin.sheets.update.open")}</TextLink>
                      )}
                    </li>
                  );
                })}
              </ul>
              {result.left.length > MAX_LISTED ? (
                <p>{t("admin.pastperfect.more", { count: result.left.length - MAX_LISTED })}</p>
              ) : null}
            </>
          )}
        </>
      )}
    </section>
  );
}
