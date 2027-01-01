/**
 * Settings › File formats, its two lower parts (S-590, D-770; system
 * managers): every file whose format is at risk (or wasn't identified), with
 * its record, on screen a page at a time or whole as a CSV; and the list of
 * formats with the class each counts as and why, where a system manager puts
 * the organization's own mark over Oculus's and chooses which copies are
 * made from each format (S-592, D-772). The server decides everything.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { CardTable } from "../components/CardTable";
import { useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { csvCell } from "../accessions/printoutData";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import styles from "../people/People.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { FORMATS_KEY, formatName, riskText, size, type Risk } from "./Preservation";

type MarkedRisk = "preferred" | "acceptable" | "at_risk";

interface RiskFile {
  readonly key: string;
  readonly puid: string | null;
  readonly name: string;
  readonly version: string | null;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly siteId: string | null;
  readonly fileId: string;
  readonly fileName: string;
  readonly bytes: number;
}

interface FilesPage {
  readonly files: readonly RiskFile[];
  readonly next: string | null;
}

interface RegistryEntry {
  readonly key: string;
  readonly puid: string | null;
  readonly name: string;
  readonly version: string | null;
  readonly risk: MarkedRisk;
  readonly ownRisk: MarkedRisk;
  readonly ownReason: string;
  readonly mark: {
    readonly reason: string;
    readonly byName: string | null;
    readonly at: string;
  } | null;
  readonly files: number;
  /** The copies made from it (S-592); absent from an older server. */
  readonly master?: string;
  readonly access?: string;
  readonly masters?: readonly string[];
  readonly accessKinds?: readonly string[];
  readonly ruled?: boolean;
  readonly masterTool?: string | null;
}

interface RegistryReply {
  readonly formats: readonly RegistryEntry[];
  /** The programs for copies this server has. */
  readonly tools?: readonly string[];
}

const COPY_KEYS: Readonly<Record<string, string>> = {
  none: "preservation.rules.none",
  tiff: "preservation.rules.tiff",
  pdfa: "preservation.rules.pdfa",
  jpeg: "preservation.rules.jpeg",
  webp: "preservation.rules.webp",
};
const TOOL_KEYS: Readonly<Record<string, string>> = {
  ghostscript: "Ghostscript",
  libreoffice: "LibreOffice",
  cwebp: "cwebp",
};

function copyText(kind: string): string {
  return t(
    Object.hasOwn(COPY_KEYS, kind)
      ? (COPY_KEYS[kind] ?? "preservation.rules.none")
      : "preservation.rules.none",
  );
}

/** What is made from a format, in a few words; nothing for one that has no copies to choose. */
function copiesText(f: RegistryEntry): string {
  if ((f.masters?.length ?? 0) <= 1 && (f.accessKinds?.length ?? 0) <= 1) return "";
  const made = [f.master, f.access].filter((k): k is string => k !== undefined && k !== "none");
  return made.length === 0 ? copyText("none") : made.map(copyText).join(", ");
}

const REASON_KEYS: Readonly<Record<string, string>> = {
  open_standard: "preservation.registry.reason.open_standard",
  lossless_sound: "preservation.registry.reason.lossless_sound",
  plain_text: "preservation.registry.reason.plain_text",
  pdf_a: "preservation.registry.reason.pdf_a",
  loses_detail: "preservation.registry.reason.loses_detail",
  documented: "preservation.registry.reason.documented",
  pdf: "preservation.registry.reason.pdf",
  office: "preservation.registry.reason.office",
  codecs: "preservation.registry.reason.codecs",
  web: "preservation.registry.reason.web",
  one_company: "preservation.registry.reason.one_company",
  old: "preservation.registry.reason.old",
  few_readers: "preservation.registry.reason.few_readers",
  package: "preservation.registry.reason.package",
  same_kind: "preservation.registry.reason.same_kind",
  not_listed: "preservation.registry.reason.not_listed",
};

function reasonText(code: string): string {
  return t(
    Object.hasOwn(REASON_KEYS, code)
      ? (REASON_KEYS[code] ?? "preservation.registry.reason.not_listed")
      : "preservation.registry.reason.not_listed",
  );
}

const FILES = "/api/system/preservation/formats/files";
const REGISTRY = "/api/system/preservation/formats/registry";
const RULES = "/api/system/preservation/formats/rules";

function filesPath(risk: Risk, after: string | null): string {
  return `${FILES}?risk=${risk}${after === null ? "" : `&after=${encodeURIComponent(after)}`}`;
}

/** The report as CSV, a line a file, with a header row and CRLF line ends. */
export function riskFilesCsv(files: readonly RiskFile[]): string {
  const lines = [
    [
      t("preservation.formats.col.file"),
      t("preservation.formats.col.format"),
      t("preservation.formats.col.puid"),
      t("preservation.risk_files.record"),
      t("preservation.risk_files.record_id"),
      t("preservation.risk_files.bytes"),
    ],
    ...files.map((f) => [
      f.fileName,
      formatName(f),
      f.puid ?? "",
      f.recordTitle,
      f.recordId,
      String(f.bytes),
    ]),
  ];
  return lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function saveText(text: string, name: string): void {
  // The mark first, so a spreadsheet reads the accents right.
  const url = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** The file's record by title, linked where it has a home site. */
function RecordName(props: { readonly file: RiskFile }) {
  const { recordTitle, recordId, siteId } = props.file;
  const name = recordTitle === "" ? recordId : recordTitle;
  const href = siteId === null ? undefined : recordPath(siteId, recordId);
  return href === undefined ? <>{name}</> : <TextLink href={href}>{name}</TextLink>;
}

function FilesAtRisk() {
  const [risk, setRisk] = useState<"at_risk" | "unidentified">("at_risk");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string>();
  const list = useInfiniteQuery({
    queryKey: [...FORMATS_KEY, "files", risk],
    queryFn: ({ pageParam }) => api<FilesPage>(filesPath(risk, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    retry: false,
  });

  async function save() {
    setSaving(true);
    setProblem(undefined);
    try {
      const all: RiskFile[] = [];
      let after: string | null = null;
      do {
        const page: FilesPage = await api<FilesPage>(filesPath(risk, after));
        all.push(...page.files);
        after = page.next;
      } while (after !== null);
      saveText(riskFilesCsv(all), `files-${risk.replace("_", "-")}.csv`);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setSaving(false);
    }
  }

  const files = list.data?.pages.flatMap((p) => p.files) ?? [];
  return (
    <section aria-labelledby="risk-files-title">
      <h3 id="risk-files-title">{t("preservation.formats.at_risk_title")}</h3>
      <Choice
        label={t("preservation.risk_files.which")}
        value={risk}
        options={[
          { id: "at_risk", label: riskText("at_risk") },
          { id: "unidentified", label: riskText("unidentified") },
        ]}
        onChange={(value) => {
          setRisk(value === "unidentified" ? "unidentified" : "at_risk");
        }}
      />
      {list.error !== null && list.data === undefined ? (
        <Note tone="amber" alert>
          {problemText(list.error)}
        </Note>
      ) : list.data === undefined ? (
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      ) : files.length === 0 ? (
        <p>
          {risk === "at_risk"
            ? t("preservation.risk_files.none")
            : t("preservation.risk_files.none_unidentified")}
        </p>
      ) : (
        <>
          <div className={styles.scroll}>
            <CardTable className={styles.table}>
              <caption>
                {risk === "at_risk"
                  ? t("preservation.risk_files.caption")
                  : t("preservation.risk_files.caption_unidentified")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("preservation.formats.col.file")}</th>
                  <th scope="col">{t("preservation.risk_files.record")}</th>
                  <th scope="col">{t("preservation.formats.col.format")}</th>
                  <th scope="col">{t("preservation.formats.col.size")}</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.fileId}>
                    <td>{f.fileName}</td>
                    <td>
                      <RecordName file={f} />
                    </td>
                    <td>{formatName(f)}</td>
                    <td>{size(f.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </CardTable>
          </div>
          <p>
            {list.hasNextPage ? (
              <Button
                variant="secondary"
                isDisabled={list.isFetchingNextPage}
                onPress={() => void list.fetchNextPage()}
              >
                {t("preservation.risk_files.more")}
              </Button>
            ) : null}{" "}
            <Button variant="secondary" isDisabled={saving} onPress={() => void save()}>
              {t("preservation.risk_files.csv")}
            </Button>
          </p>
          <div aria-live="polite">
            {problem === undefined ? null : <Note tone="amber">{problem}</Note>}
            {/* The next page's: what was read stays, and it can be asked for again (S-1887). */}
            {list.error === null ? null : <Note tone="amber">{problemText(list.error)}</Note>}
          </div>
        </>
      )}
    </section>
  );
}

/** One format's mark being changed. */
function MarkForm(props: {
  readonly entry: RegistryEntry;
  readonly onDone: (message?: string) => void;
}) {
  const { entry } = props;
  const [risk, setRisk] = useState<string>(entry.risk);
  const [reason, setReason] = useState(entry.mark?.reason ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function send(body: { readonly risk: string | null; readonly reason?: string }) {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(REGISTRY, { body: { key: entry.key, ...body } });
      props.onDone(
        body.risk === null
          ? t("preservation.registry.unmarked", { name: formatName(entry) })
          : t("preservation.registry.marked", { name: formatName(entry) }),
      );
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  }

  return (
    <form
      className={styles.panel}
      aria-label={t("preservation.registry.form", { name: formatName(entry) })}
      onSubmit={(event) => {
        event.preventDefault();
        void send({ risk, reason });
      }}
    >
      <Choice
        label={t("preservation.registry.class")}
        value={risk}
        options={(["preferred", "acceptable", "at_risk"] as const).map((r) => ({
          id: r,
          label: riskText(r),
        }))}
        onChange={setRisk}
      />
      <TextInput
        label={t("preservation.registry.why")}
        value={reason}
        onChange={setReason}
        maxLength={500}
        isRequired
      />
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <p>
        <Button type="submit" isDisabled={busy || reason.trim() === ""}>
          {t("common.save")}
        </Button>{" "}
        {entry.mark === null ? null : (
          <>
            <Button variant="secondary" isDisabled={busy} onPress={() => void send({ risk: null })}>
              {t("preservation.registry.back", { risk: riskText(entry.ownRisk) })}
            </Button>{" "}
          </>
        )}
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone();
          }}
        >
          {t("common.cancel")}
        </Button>
      </p>
    </form>
  );
}

/** Which copies are made from one format (S-592). */
function RuleForm(props: {
  readonly entry: RegistryEntry;
  readonly tools: readonly string[];
  readonly onDone: (message?: string) => void;
}) {
  const { entry, tools } = props;
  const [master, setMaster] = useState(entry.master ?? "none");
  const [access, setAccess] = useState(entry.access ?? "none");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function send(body: { readonly master: string | null; readonly access: string | null }) {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(RULES, { body: { key: entry.key, ...body } });
      props.onDone(t("preservation.rules.saved", { name: formatName(entry) }));
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  }

  const options = (kinds: readonly string[]) => kinds.map((k) => ({ id: k, label: copyText(k) }));
  // A copy only a program can make, and the server hasn't got it.
  const missing = [
    master === "pdfa" ? (entry.masterTool ?? undefined) : undefined,
    access === "webp" ? "cwebp" : undefined,
  ].filter((tool): tool is string => tool !== undefined && !tools.includes(tool));
  return (
    <form
      className={styles.panel}
      aria-label={t("preservation.rules.form", { name: formatName(entry) })}
      onSubmit={(event) => {
        event.preventDefault();
        void send({ master, access });
      }}
    >
      {(entry.masters?.length ?? 0) > 1 ? (
        <Choice
          label={t("preservation.rules.master")}
          value={master}
          options={options(entry.masters ?? [])}
          onChange={setMaster}
        />
      ) : null}
      {(entry.accessKinds?.length ?? 0) > 1 ? (
        <Choice
          label={t("preservation.rules.access")}
          value={access}
          options={options(entry.accessKinds ?? [])}
          onChange={setAccess}
        />
      ) : null}
      {missing.map((tool) => (
        <Note key={tool} tone="amber">
          {t("preservation.rules.no_tool", { tool: TOOL_KEYS[tool] ?? tool })}
        </Note>
      ))}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <p>
        <Button type="submit" isDisabled={busy}>
          {t("common.save")}
        </Button>{" "}
        {entry.ruled === true ? (
          <>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => void send({ master: null, access: null })}
            >
              {t("preservation.rules.back")}
            </Button>{" "}
          </>
        ) : null}
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone();
          }}
        >
          {t("common.cancel")}
        </Button>
      </p>
    </form>
  );
}

export function FormatRegistry() {
  const queries = useQueryClient();
  const [show, setShow] = useState<"held" | "all">("held");
  const [editing, setEditing] = useState<{
    readonly key: string;
    readonly what: "mark" | "rule";
  }>();
  const [message, setMessage] = useState<string>();
  const registry = useQuery({
    queryKey: [...FORMATS_KEY, "registry"],
    queryFn: () => api<RegistryReply>(REGISTRY),
    retry: false,
  });
  const formats = (registry.data?.formats ?? []).filter(
    (f) => show === "all" || f.files > 0 || f.mark !== null || f.ruled === true,
  );
  const done = (said?: string) => {
    setEditing(undefined);
    setMessage(said);
    if (said !== undefined) void queries.invalidateQueries({ queryKey: FORMATS_KEY });
  };
  return (
    <section aria-labelledby="format-registry-title">
      <h3 id="format-registry-title">{t("preservation.registry.title")}</h3>
      <p>{t("preservation.registry.lead")}</p>
      <Choice
        label={t("preservation.registry.show")}
        value={show}
        options={[
          { id: "held", label: t("preservation.registry.show_held") },
          { id: "all", label: t("preservation.registry.show_all") },
        ]}
        onChange={(value) => {
          setShow(value === "all" ? "all" : "held");
        }}
      />
      <div aria-live="polite">
        {message === undefined ? null : <Note tone="green">{message}</Note>}
      </div>
      {registry.error !== null ? (
        <Note tone="amber" alert>
          {problemText(registry.error)}
        </Note>
      ) : registry.data === undefined ? (
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      ) : formats.length === 0 ? (
        <p>{t("preservation.registry.none_held")}</p>
      ) : (
        <div className={styles.scroll}>
          <CardTable className={styles.table}>
            <caption>{t("preservation.registry.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("preservation.formats.col.format")}</th>
                <th scope="col">{t("preservation.formats.col.puid")}</th>
                <th scope="col">{t("preservation.formats.col.risk")}</th>
                <th scope="col">{t("preservation.registry.why")}</th>
                <th scope="col">{t("preservation.rules.col")}</th>
                <th scope="col">{t("preservation.formats.col.files")}</th>
                <th scope="col">{t("preservation.registry.change_col")}</th>
              </tr>
            </thead>
            <tbody>
              {formats.map((f) => (
                <tr key={f.key}>
                  <td>{formatName(f)}</td>
                  <td>{f.puid ?? t("preservation.formats.no_puid")}</td>
                  <td>{riskText(f.risk)}</td>
                  <td>
                    {f.mark === null ? (
                      reasonText(f.ownReason)
                    ) : (
                      <>
                        {f.mark.reason}{" "}
                        <span className={styles.muted}>
                          {t("preservation.registry.by", {
                            name: f.mark.byName ?? t("preservation.registry.someone"),
                            when: new Date(f.mark.at),
                            risk: riskText(f.ownRisk),
                          })}
                        </span>
                      </>
                    )}
                  </td>
                  <td>{copiesText(f)}</td>
                  <td>{f.files}</td>
                  <td>
                    {editing?.key === f.key ? (
                      editing.what === "mark" ? (
                        <MarkForm entry={f} onDone={done} />
                      ) : (
                        <RuleForm entry={f} tools={registry.data.tools ?? []} onDone={done} />
                      )
                    ) : (
                      <div className={styles.actions}>
                        <Button
                          variant="secondary"
                          aria-label={t("preservation.registry.change_of", { name: formatName(f) })}
                          onPress={() => {
                            setMessage(undefined);
                            setEditing({ key: f.key, what: "mark" });
                          }}
                        >
                          {t("preservation.registry.change")}
                        </Button>
                        {copiesText(f) === "" ? null : (
                          <Button
                            variant="secondary"
                            aria-label={t("preservation.rules.choose_of", { name: formatName(f) })}
                            onPress={() => {
                              setMessage(undefined);
                              setEditing({ key: f.key, what: "rule" });
                            }}
                          >
                            {t("preservation.rules.choose")}
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
      )}
    </section>
  );
}

export default function FormatRisk() {
  return (
    <>
      <FilesAtRisk />
      <FormatRegistry />
    </>
  );
}
