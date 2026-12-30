/**
 * Add many files at once (T-114, D-233): choose files or a whole folder;
 * Oculus reads each file's name for the organization's ID numbers and finds
 * the records of this site that hold them (`POST /api/batch-upload/matches`,
 * names only); a plan lists every file with what will happen to it ("add to
 * <record>", "make a new draft" or "skip"), each choice changeable; nothing
 * is written until the person starts it.
 *
 * Then each file is added as an item's "Add files" adds it (D-224): a scan
 * record that represents the item, then the file uploaded to it. A file for
 * a new draft makes the draft first (an object, with the chosen record type
 * and template, titled from the file's name, and given the number its name
 * holds when no record has it yet, and, when the person keeps them, the
 * title, date, caption, keywords and creator written into the file itself,
 * read in this browser: T-115, D-235). Every step is an ordinary call the
 * server checks as it always does; nothing is ever published. A refusal for
 * going too fast (429) waits and tries again.
 */
import { useMemo, useRef, useState } from "react";
import { FileTrigger } from "react-aria-components";
import { ApiError, api, problemText, serverWords } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { addDigitizedEvent, addFileTo, patiently } from "./addFile";
import { Choice } from "./controls";
import { cannotAdd } from "./FilesPanel";
import { KIND_LABELS, recordPath } from "./model";
import {
  NEEDS_CONVERTING,
  detailsText,
  fieldsFromDetails,
  hasDetails,
  readPhotoDetails,
  type PhotoDetails,
} from "./photoMetadata";
import { useRecordTypes, useSiteAbilities, useTemplates } from "./queries";
import styles from "./Records.module.css";
import { UploadGuide } from "./UploadGuide";
import { t } from "../i18n";
import { tx } from "../tx";

/** The most files one plan may hold (the server reads at most this many names a call). */
export const MAX_BATCH_FILES = 500;
/** Kinds of record an item's files can be added to (as the record screen's "Files"). */
const ITEM_KINDS: ReadonlySet<string> = new Set(["object", "archival_unit"]);
/** The longest title the server takes; a file's own title may be longer. */
const MAX_TITLE = 1000;
/** Files a computer leaves in folders for itself (macOS, Windows), which a chosen folder brings along. */
const SYSTEM_FILE = /^(\.|~\$)|^(thumbs\.db|ehthumbs\.db|desktop\.ini)$/i;
/** How many files' own details are read at once. */
const READ_AT_ONCE = 4;

interface MatchedRecord {
  readonly recordId: string;
  readonly title: string;
  readonly kind: string;
  readonly state: string;
  readonly version: number;
}

/** What the server found for one file name (`FileNameMatch`). */
export interface FileMatch {
  readonly fileName: string;
  readonly title: string;
  readonly candidates: readonly { readonly typeKey: string; readonly value: string }[];
  readonly match?: {
    readonly value: string;
    readonly typeKey: string;
    readonly record: MatchedRecord;
  };
  readonly ambiguous?: { readonly value: string; readonly records: number };
  readonly unchecked?: true;
}

export type Action = "attach" | "new" | "skip";

interface Row {
  readonly key: number;
  readonly file: File;
  readonly found: FileMatch;
  readonly action: Action;
  readonly status: "planned" | "sending" | "done" | "failed" | "skipped";
  readonly sent: number;
  readonly message?: string;
  /** The record the file went onto (made or matched). */
  readonly recordId?: string;
  /** What the file says about itself (T-115), once read. */
  readonly details?: PhotoDetails;
}

/** What a file does unless the person says otherwise, and why, in a sentence. */
export function planFor(
  file: { readonly size: number },
  found: FileMatch,
  /** The largest file the server takes, when it said. */
  maxFileBytes?: number | null,
): {
  action: Action;
  note: string;
} {
  const why = cannotAdd(file, maxFileBytes);
  if (why !== undefined) return { action: "skip", note: why };
  if (SYSTEM_FILE.test(found.fileName))
    return { action: "skip", note: t("admin.records.batch_upload.the_computers_own_file") };
  if (found.match !== undefined) {
    const { record, value } = found.match;
    if (ITEM_KINDS.has(record.kind)) {
      return {
        action: "attach",
        note: t("admin.records.batch_upload.its_name_holds_value", { value }),
      };
    }
    return {
      action: "skip",
      note: t("admin.records.batch_upload.value_is_a_kind_record_which", {
        value,
        kind: (KIND_LABELS[record.kind] ?? record.kind).toLowerCase(),
      }),
    };
  }
  if (found.ambiguous !== undefined) {
    return {
      action: "skip",
      note: t("admin.records.batch_upload.ambiguous_is_held_by_records_number", {
        ambiguous: found.ambiguous.value,
        records: found.ambiguous.records,
      }),
    };
  }
  if (found.unchecked === true) {
    return {
      action: "new",
      note: t("admin.records.batch_upload.its_number_wasn_t_looked_up"),
    };
  }
  const first = found.candidates[0];
  if (first !== undefined) {
    return {
      action: "new",
      note: t("admin.records.batch_upload.no_record_here_has_first_yet", { first: first.value }),
    };
  }
  return { action: "new", note: t("admin.records.batch_upload.no_id_number_in_its_name") };
}

export function BatchUpload(props: { readonly siteId: string }) {
  const { siteId } = props;
  const abilities = useSiteAbilities(siteId);
  const templates = useTemplates(siteId);
  const types = useRecordTypes(siteId);
  const [rows, setRows] = useState<readonly Row[]>([]);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  /** Records whose "digitized" event couldn't be added (T-159b2). */
  const [eventsMissed, setEventsMissed] = useState(0);
  const [recordType, setRecordType] = useState("");
  const [itemTemplate, setItemTemplate] = useState("");
  const [giveNumbers, setGiveNumbers] = useState(true);
  const [useDetails, setUseDetails] = useState(true);
  const [readingDetails, setReadingDetails] = useState(false);
  const nextKey = useRef(1);
  /** The files chosen last: what an earlier choice was still reading is dropped. */
  const choice = useRef(0);
  const [maxFileBytes, setMaxFileBytes] = useState<number | null>();

  const canCreate = abilities.data?.createKinds.includes("object") === true;
  const objectTypes = (types.data ?? []).filter((t) => t.kind === "object");
  const objectTemplates = (templates.data ?? []).filter((t) =>
    t.template.appliesTo.includes("object"),
  );
  const chosenType = objectTypes.find((t) => t.key === recordType);
  const templateKey =
    chosenType?.defaultTemplateKey ??
    // Most batches are photos (S-3160): their own form first, where there is one.
    (itemTemplate === ""
      ? ((objectTemplates.find((t) => t.key === "photograph") ?? objectTemplates[0])?.key ?? "")
      : itemTemplate);
  const scanTemplates = (templates.data ?? []).filter((t) =>
    t.template.appliesTo.includes("digital_asset"),
  );
  const scanTemplateFor = (itemKey: string | undefined) =>
    scanTemplates.find((t) => t.key === itemKey)?.key ?? scanTemplates[0]?.key;

  const counts = useMemo(() => {
    const c = { attach: 0, new: 0, skip: 0, done: 0, failed: 0 };
    for (const r of rows) {
      c[r.action]++;
      if (r.status === "done") c.done++;
      if (r.status === "failed") c.failed++;
    }
    return c;
  }, [rows]);

  const update = (key: number, change: Partial<Row>) => {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  };

  async function choose(files: readonly File[]) {
    setProblem(undefined);
    setFinished(false);
    if (files.length === 0) return;
    if (files.length > MAX_BATCH_FILES) {
      setProblem(
        t("admin.records.batch_upload.that_is_files_number_files_add", {
          files: files.length,
          MAX_BATCH_FILES,
        }),
      );
      return;
    }
    const mine = ++choice.current;
    setReading(true);
    try {
      const reply = await api<{ files: FileMatch[]; maxFileBytes?: number | null }>(
        "/api/batch-upload/matches",
        { body: { fileNames: files.map((f) => f.name) }, site: siteId },
      );
      setMaxFileBytes(reply.maxFileBytes);
      setRows(
        files.map((file, i) => {
          const found = reply.files[i] ?? { fileName: file.name, title: file.name, candidates: [] };
          const plan = planFor(file, found, reply.maxFileBytes);
          return {
            key: nextKey.current++,
            file,
            found,
            action: plan.action,
            status: "planned",
            sent: 0,
            message: plan.note,
          };
        }),
      );
    } catch (error) {
      setRows([]);
      setReadingDetails(false);
      setProblem(
        t("admin.records.batch_upload.the_files_names_couldn_t_be", {
          problem: problemText(error),
        }),
      );
      return;
    } finally {
      setReading(false);
    }
    await readAllDetails(files, mine);
  }

  /** Reads each file's own details (T-115) in this browser, a few at a time. */
  async function readAllDetails(files: readonly File[], mine: number) {
    setReadingDetails(true);
    const read = new Map<File, PhotoDetails>();
    let next = 0;
    const worker = async () => {
      while (next < files.length && choice.current === mine) {
        const file = files[next++];
        if (file !== undefined) read.set(file, await readPhotoDetails(file));
      }
    };
    await Promise.all(Array.from({ length: READ_AT_ONCE }, worker));
    // Other files were chosen meanwhile: theirs are still being read (S-1734).
    if (choice.current !== mine) return;
    setRows((all) =>
      all.map((r) => {
        const details = read.get(r.file);
        return details === undefined ? r : { ...r, details };
      }),
    );
    setReadingDetails(false);
  }

  const titleOf = (row: Row) =>
    (useDetails && row.details?.title !== undefined ? row.details.title : row.found.title)
      .slice(0, MAX_TITLE)
      .trim();

  async function makeDraft(
    row: Row,
  ): Promise<{ id: string; numbered: boolean; withDetails: boolean; dropped: boolean }> {
    const number = row.found.candidates[0];
    const template = (templates.data ?? []).find((t) => t.key === templateKey);
    const fields =
      useDetails && row.details !== undefined && template !== undefined
        ? fieldsFromDetails(template.template.fields, row.details)
        : {};
    const create = (withNumber: boolean, withFields: boolean) =>
      patiently(() =>
        api<{ record: { id: string }; version: number }>("/api/records", {
          body: {
            record: {
              kind: "object",
              title: titleOf(row),
              templateKey,
              fields: withFields ? fields : {},
              ...(chosenType === undefined ? {} : { recordTypeKey: chosenType.key }),
            },
            ...(withNumber && number !== undefined
              ? {
                  identifiers: {
                    current: [{ type: number.typeKey, value: number.value, primary: true }],
                    former: [],
                  },
                }
              : {}),
          },
          site: siteId,
        }),
      );
    const numbered = giveNumbers && number !== undefined && row.found.unchecked !== true;
    const detailed = Object.keys(fields).length > 0;
    // Each try leaves out one more of what the server may refuse: the
    // file's own details (a value that doesn't fit the field), then the
    // number (its format, or another record took it meanwhile).
    const tries: [boolean, boolean][] = [[numbered, detailed]];
    if (detailed) tries.push([numbered, false]);
    if (numbered) tries.push([false, false]);
    for (const [i, [withNumber, withFields]] of tries.entries()) {
      try {
        const made = await create(withNumber, withFields);
        return {
          id: made.record.id,
          numbered: withNumber,
          withDetails: withFields,
          dropped: detailed && !withFields,
        };
      } catch (error) {
        const last = i === tries.length - 1;
        if (last || !(error instanceof ApiError) || error.status !== 422) throw error;
      }
    }
    throw new Error("unreachable");
  }

  async function addOne(row: Row): Promise<string | undefined> {
    // Asked for against the plan's advice: said before a draft is made for it.
    const why = cannotAdd(row.file, maxFileBytes);
    if (why !== undefined) {
      update(row.key, { status: "failed", message: why });
      return undefined;
    }
    let itemId: string;
    let made = false;
    let numbered = false;
    let withDetails = false;
    let dropped = false;
    if (row.action === "attach" && row.found.match !== undefined) {
      itemId = row.found.match.record.recordId;
    } else {
      try {
        const draft = await makeDraft(row);
        itemId = draft.id;
        numbered = draft.numbered;
        withDetails = draft.withDetails;
        dropped = draft.dropped;
        made = true;
      } catch (error) {
        update(row.key, {
          status: "failed",
          message:
            error instanceof ApiError && error.code === "not_permitted"
              ? t("admin.records.batch_upload.you_may_not_make_records_here")
              : t("admin.records.batch_upload.its_draft_couldn_t_be_made", {
                  problem: serverWords(error),
                }),
        });
        return undefined;
      }
    }
    const scanTemplate = scanTemplateFor(row.action === "attach" ? undefined : templateKey);
    if (scanTemplate === undefined) {
      update(row.key, {
        status: "failed",
        recordId: itemId,
        message: t("admin.records.batch_upload.no_template_allows_scans_and_recordings"),
      });
      return undefined;
    }
    const added = await addFileTo(itemId, row.file, {
      siteId,
      scanTemplate,
      onProgress: (sent) => {
        update(row.key, { sent });
      },
    });
    if (!added.ok) {
      update(row.key, {
        status: "failed",
        recordId: itemId,
        message:
          added.scan === undefined
            ? added.message
            : t("admin.records.batch_upload.message_its_scan_record_was_made", {
                message: added.message,
              }),
      });
      return undefined;
    }
    update(row.key, {
      status: "done",
      sent: row.file.size,
      recordId: itemId,
      message: made
        ? t("admin.records.batch_upload.what_what2_and_added_the_file", {
            what: numbered
              ? t("admin.records.batch_upload.made_a_new_draft_numbered_value", {
                  value: row.found.candidates[0]?.value ?? "",
                })
              : t("admin.records.batch_upload.made_a_new_draft"),
            what2: withDetails
              ? ` ${t("admin.records.batch_upload.with_the_file_s_own_details")}`
              : "",
            what3: dropped ? ` ${t("admin.records.batch_upload.the_file_s_own_details_didn")}` : "",
          })
        : t("admin.records.batch_upload.added_to_title", {
            title: row.found.match?.record.title ?? t("admin.records.batch_upload.the_record"),
          }),
    });
    return itemId;
  }

  async function start() {
    setRunning(true);
    setEventsMissed(0);
    const evented = new Set<string>();
    let missed = 0;
    for (const row of rows) {
      if (row.status !== "planned") continue;
      if (row.action === "skip") {
        update(row.key, { status: "skipped" });
        continue;
      }
      update(row.key, { status: "sending" });
      try {
        const itemId = await addOne(row);
        const existing = row.action === "attach" && row.found.match !== undefined;
        if (itemId !== undefined && existing && !evented.has(itemId)) {
          evented.add(itemId);
          if (
            !(await addDigitizedEvent(
              itemId,
              t("admin.records.batch_upload.files_added_by_a_batch_upload"),
            ))
          ) {
            missed += 1;
            setEventsMissed(missed);
          }
        }
      } catch (error) {
        update(row.key, { status: "failed", message: problemText(error) });
      }
    }
    setRunning(false);
    setFinished(true);
  }

  const planning = rows.length > 0 && rows.every((r) => r.status === "planned");
  const anyDetails = rows.some((r) => r.details !== undefined && hasDetails(r.details));
  const loading = abilities.isPending || templates.isPending || types.isPending;

  return (
    <>
      <div className={styles.header}>
        <div>
          <TextLink href={`/sites/${siteId}`}>
            {t("admin.records.batch_upload.back_to_item_records")}
          </TextLink>
          <h1 className={styles.pageTitle}>{t("admin.records.batch_upload.add_many_files")}</h1>
          <p className={styles.lead}>
            {t("admin.records.batch_upload.choose_photos_scans_or_recordings")}
          </p>
        </div>
      </div>

      {loading ? <p role="status">{t("admin.records.batch_upload.loading")}</p> : null}
      {!loading && !canCreate ? (
        <Note tone="amber">{t("admin.records.batch_upload.your_role_on_this_site")}</Note>
      ) : null}
      {!loading && canCreate && objectTemplates.length === 0 ? (
        <Note tone="amber">{t("admin.records.batch_upload.there_is_no_template_for")}</Note>
      ) : null}
      {!loading && canCreate && scanTemplates.length === 0 ? (
        <Note tone="amber">{t("admin.records.batch_upload.no_template_allows_scans_and")}</Note>
      ) : null}

      {!loading && canCreate && scanTemplates.length > 0 ? (
        <section className={styles.panel} aria-labelledby="batch-files">
          <h2 id="batch-files" className={styles.sectionTitle}>
            {t("admin.records.batch_upload.the_files")}
          </h2>
          <p className={styles.meta}>
            {tx("admin.records.batch_upload.at_most_max_batch_files_number", {
              MAX_BATCH_FILES,
              name: <code>{t("admin.records.batch_upload.ds5c740014_back_tif")}</code>,
              name2: <code>{t("admin.records.batch_upload.ds5c740014_2_jpg")}</code>,
            })}
          </p>
          <div className={styles.actions}>
            <FileTrigger
              allowsMultiple
              onSelect={(selected) => {
                if (selected === null || running) return;
                void choose([...selected]);
              }}
            >
              <Button variant="secondary" isDisabled={running || reading}>
                {t("admin.records.batch_upload.choose_files")}
              </Button>
            </FileTrigger>
            <FileTrigger
              acceptDirectory
              onSelect={(selected) => {
                if (selected === null || running) return;
                void choose([...selected]);
              }}
            >
              <Button variant="secondary" isDisabled={running || reading}>
                {t("admin.records.batch_upload.choose_a_folder")}
              </Button>
            </FileTrigger>
          </div>
          <UploadGuide />
          {reading ? (
            <p role="status">{t("admin.records.batch_upload.reading_the_files_names")}</p>
          ) : null}
          {readingDetails ? (
            <p role="status">{t("admin.records.batch_upload.reading_the_files_own_details")}</p>
          ) : null}
          {problem === undefined ? null : <Note tone="amber">{problem}</Note>}
        </section>
      ) : null}

      {rows.length > 0 ? (
        <section className={styles.panel} aria-labelledby="batch-plan">
          <h2 id="batch-plan" className={styles.sectionTitle}>
            {planning
              ? t("admin.records.batch_upload.the_plan")
              : t("admin.records.batch_upload.what_happened")}
          </h2>
          <p className={styles.meta} role="status">
            {planning
              ? t("admin.records.batch_upload.attach_number_to_add_to_records", {
                  attach: counts.attach,
                  new: counts.new,
                  skip: counts.skip,
                })
              : t("admin.records.batch_upload.done_number_added_failed_number_failed", {
                  done: counts.done,
                  failed: counts.failed,
                  rows: rows.length,
                })}
          </p>
          {planning && counts.new > 0 ? (
            <div className={styles.grid}>
              <Choice
                label={t("admin.records.batch_upload.record_type_for_new_drafts")}
                value={recordType}
                onChange={setRecordType}
                options={[
                  { id: "", label: t("admin.records.batch_upload.no_type") },
                  ...objectTypes.map((t) => ({ id: t.key, label: t.label })),
                ]}
              />
              {chosenType === undefined ? (
                <Choice
                  label={t("admin.records.batch_upload.template_for_new_drafts")}
                  value={templateKey}
                  onChange={setItemTemplate}
                  options={objectTemplates.map((t) => ({
                    id: t.key,
                    label: t.template.label,
                  }))}
                />
              ) : null}
              <Choice
                label={t("admin.records.batch_upload.number_in_the_file_s")}
                value={giveNumbers ? "give" : "leave"}
                onChange={(v) => {
                  setGiveNumbers(v === "give");
                }}
                help={t("admin.records.batch_upload.when_no_record_here_has")}
                options={[
                  {
                    id: "give",
                    label: t("admin.records.batch_upload.give_the_new_draft_that_number"),
                  },
                  {
                    id: "leave",
                    label: t("admin.records.batch_upload.leave_the_new_draft_without_a"),
                  },
                ]}
              />
              {anyDetails ? (
                <Choice
                  label={t("admin.records.batch_upload.the_files_own_details")}
                  value={useDetails ? "use" : "leave"}
                  onChange={(v) => {
                    setUseDetails(v === "use");
                  }}
                  help={t("admin.records.batch_upload.the_title_date_caption_keywords")}
                  options={[
                    { id: "use", label: t("admin.records.batch_upload.fill_new_drafts_from_them") },
                    { id: "leave", label: t("admin.records.batch_upload.leave_them_out") },
                  ]}
                />
              ) : null}
            </div>
          ) : null}
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>{t("admin.records.batch_upload.each_file_and_what_happens")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.records.batch_upload.file")}</th>
                  <th scope="col">{t("admin.records.batch_upload.what_happens")}</th>
                  <th scope="col">{t("admin.records.batch_upload.note")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const path =
                    r.recordId === undefined ? undefined : recordPath(siteId, r.recordId);
                  const match = r.found.match;
                  const options = [
                    ...(match !== undefined && ITEM_KINDS.has(match.record.kind)
                      ? [
                          {
                            id: "attach",
                            label: t("admin.records.batch_upload.add_to_title", {
                              title: match.record.title,
                            }),
                          },
                        ]
                      : []),
                    {
                      id: "new",
                      label: t("admin.records.batch_upload.new_draft_title_of", {
                        titleOf: titleOf(r),
                      }),
                    },
                    { id: "skip", label: t("admin.records.batch_upload.skip_it") },
                  ];
                  return (
                    <tr key={r.key}>
                      <th scope="row">
                        {r.file.name}
                        {r.status === "sending" ? (
                          <span className={styles.meta}>
                            {" "}
                            {String(Math.round((100 * r.sent) / Math.max(1, r.file.size)))}%
                          </span>
                        ) : null}
                      </th>
                      <td>
                        {r.status === "planned" ? (
                          <Choice
                            label={
                              <span className="visually-hidden">
                                {t("admin.records.batch_upload.what_happens_to_file", {
                                  file: r.file.name,
                                })}
                              </span>
                            }
                            value={r.action}
                            onChange={(v) => {
                              update(r.key, { action: v as Action });
                            }}
                            options={options}
                          />
                        ) : (
                          <span className={`${styles.pill} ${styles[STATUS_TONES[r.status]]}`}>
                            {STATUS_LABELS[r.status]}
                          </span>
                        )}
                      </td>
                      <td>
                        {r.message}
                        {r.status === "planned" &&
                        r.action === "new" &&
                        useDetails &&
                        r.details !== undefined &&
                        hasDetails(r.details) ? (
                          <> {detailsText(r.details)}</>
                        ) : null}
                        {/* T-141b: said of every planned recording a browser can't play. */}
                        {r.status === "planned" && r.details?.media?.playable === false ? (
                          <> {NEEDS_CONVERTING()}</>
                        ) : null}
                        {r.status === "planned" && r.details?.media?.videoCodec === "AV1" ? (
                          <> {t("admin.records.upload_guide.av1_file")}</>
                        ) : null}
                        {path === undefined ? null : (
                          <>
                            {" "}
                            <TextLink href={path}>
                              {t("admin.records.batch_upload.open_the_record")}
                            </TextLink>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {planning ? (
            <div className={styles.actions}>
              <Button
                isDisabled={
                  running ||
                  readingDetails ||
                  counts.attach + counts.new === 0 ||
                  templateKey === ""
                }
                onPress={() => void start()}
              >
                {t("admin.records.batch_upload.add_attach_number_files", {
                  attach: counts.attach + counts.new,
                })}
              </Button>
              <Button
                variant="secondary"
                isDisabled={running}
                onPress={() => {
                  // Files still being read are let go too.
                  choice.current++;
                  setReadingDetails(false);
                  setRows([]);
                }}
              >
                {t("admin.records.batch_upload.start_again")}
              </Button>
            </div>
          ) : null}
          {finished ? (
            <Note tone={counts.failed === 0 ? "green" : "amber"}>
              {counts.failed === 0
                ? t("admin.records.batch_upload.done_new_drafts_and_their")
                : t("admin.records.batch_upload.done_but_some_files_failed")}
              {eventsMissed === 0
                ? ""
                : ` ${t("admin.records.batch_upload.the_digitized_event_couldn_t_be", { eventsMissed })}`}
            </Note>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

const STATUS_LABELS: Readonly<Record<Row["status"], string>> = {
  get planned() {
    return t("admin.records.batch_upload.planned");
  },
  get sending() {
    return t("admin.records.batch_upload.adding");
  },
  get done() {
    return t("admin.records.batch_upload.added");
  },
  get failed() {
    return t("admin.records.batch_upload.failed");
  },
  get skipped() {
    return t("admin.records.batch_upload.skipped");
  },
};
const STATUS_TONES: Readonly<Record<Row["status"], "gray" | "blue" | "green" | "red">> = {
  planned: "gray",
  sending: "blue",
  done: "green",
  failed: "red",
  skipped: "gray",
};
