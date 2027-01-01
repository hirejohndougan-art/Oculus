/**
 * Quick capture (T-145b, D-329): the few things done in the stacks, laid
 * out for a phone. Find a record by its ID number (or title) and take
 * photos onto it, or start a new draft with a few quick fields (title, and
 * the template's date, location and notes when it has them) and then take
 * its photos. Photos go through the item's files (ItemFiles, D-224): each
 * becomes a scan record linked to the item, uploaded with the ordinary
 * calls, so the server checks everything as it always does. Photos and a
 * draft saved without signal wait on the phone until sent (T-145c, D-337):
 * see captureQueue.ts.
 */
import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import { ApiError, api, problemText, serverWords } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { CaptureQueuePanel } from "./CaptureQueuePanel";
import { QueueFullError, StorageUnavailableError, type PhotoTarget } from "./captureQueue";
import { Choice, TextInput } from "./controls";
import { ItemFiles, scanMediaType, scanTemplateFor } from "./ItemFiles";
import { useCaptureQueue } from "./useCaptureQueue";
import { newDraft, recordDraft, recordPath, type ListedRecord } from "./model";
import type { FieldDefinition, FieldTemplate } from "./model";
import { useRecord, useRecordTypes, useSiteAbilities, useTemplates } from "./queries";
import styles from "./Records.module.css";
import { t } from "../i18n";
import { tx } from "../tx";

/** The kinds a quick field may be: one line or a few of plain text. */
const QUICK_KINDS = new Set(["text", "long_text", "date"]);

export interface QuickField {
  readonly role: "date" | "location" | "notes";
  readonly field: FieldDefinition;
}

/**
 * The template's quick fields, at most one each: its first date field, its
 * first text field about location or place, and its first about notes or a
 * description. Repeatable fields are left out (the full form is for those).
 */
export function quickFields(template: FieldTemplate | undefined): QuickField[] {
  const out: QuickField[] = [];
  const used = new Set<string>();
  const pick = (role: QuickField["role"], test: (f: FieldDefinition) => boolean) => {
    const field = (template?.fields ?? []).find(
      (f) => !used.has(f.key) && QUICK_KINDS.has(f.kind) && !f.repeatable && test(f),
    );
    if (field === undefined) return;
    used.add(field.key);
    out.push({ role, field });
  };
  const words = (f: FieldDefinition) => `${f.key} ${f.label}`.toLowerCase();
  pick("date", (f) => f.kind === "date");
  pick("location", (f) => f.kind !== "date" && /locat|place|where|shelf/.test(words(f)));
  pick("notes", (f) => f.kind !== "date" && /note|descri|remark|comment/.test(words(f)));
  return out;
}

/** The longest title a new scan is given, as on the item's own page. */
const MAX_SCAN_TITLE = 200;

/** Photos handed to the queue: the chosen files and what they go on. */
type QueuePhotos = (
  files: readonly File[],
  templateKey: string,
  target: PhotoTarget,
  targetTitle: string,
) => Promise<readonly File[]>;

/** A server that can't be reached or can't answer now: worth keeping the draft for later. */
function unreachable(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500)
  );
}

function Chosen(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly queue?: QueuePhotos;
}) {
  const record = useRecord(props.siteId, props.recordId);
  if (record.data === undefined) {
    return record.error === null ? (
      <p role="status">{t("admin.records.quick_capture.loading")}</p>
    ) : (
      <Note tone="amber">{problemText(record.error)}</Note>
    );
  }
  const { record: r, can, state } = record.data;
  const path = recordPath(props.siteId, r.id);
  return (
    <>
      <p>
        <strong>{r.title}</strong>
        {path === undefined ? null : (
          <>
            {" · "}
            <TextLink href={path}>{t("admin.records.quick_capture.open_the_full_record")}</TextLink>
          </>
        )}
      </p>
      {r.kind !== "object" && r.kind !== "archival_unit" ? (
        <Note tone="amber">{t("admin.records.quick_capture.photos_are_added_here_to")}</Note>
      ) : (
        <>
          {can.edit ? null : (
            <Note tone="amber">{t("admin.records.quick_capture.you_may_not_add_photos")}</Note>
          )}
          <ItemFiles
            siteId={props.siteId}
            recordId={r.id}
            {...(r.templateKey === undefined ? {} : { templateKey: r.templateKey })}
            canAdd={can.edit}
            published={state === "published"}
            camera
            {...(props.queue === undefined
              ? {}
              : {
                  queue: (files: readonly File[], templateKey: string) =>
                    props.queue?.(files, templateKey, { recordId: r.id }, r.title) ??
                    Promise.resolve(files),
                })}
          />
        </>
      )}
    </>
  );
}

export function QuickCapture(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const types = useRecordTypes(siteId);
  const templates = useTemplates(siteId);
  const abilities = useSiteAbilities(siteId);
  const [find, setFind] = useState("");
  const [found, setFound] = useState<readonly ListedRecord[]>();
  const [chosen, setChosen] = useState<string>();
  const [typeKey, setTypeKey] = useState("");
  const [title, setTitle] = useState("");
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);
  const me = useMe();
  const queue = useCaptureQueue(siteId, me.data?.userId);
  const [queuedDraft, setQueuedDraft] = useState<{
    readonly key: number;
    readonly title: string;
    readonly templateKey?: string;
  }>();

  const creatable = (types.data ?? []).filter(
    (t) => abilities.data?.createKinds.includes(t.kind) === true,
  );
  const type = creatable.find((t) => t.key === typeKey);
  const template = templates.data?.find((t) => t.key === type?.defaultTemplateKey)?.template;
  const quick = quickFields(template);

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    setNote(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(
        // The queue's own words (no room, no storage), else the server's.
        error instanceof QueueFullError ? error.message : serverWords(error),
      );
    } finally {
      setBusy(false);
    }
  }

  const search = () =>
    attempt(async () => {
      const q = find.trim();
      if (q === "") return;
      const query = new URLSearchParams({ q, limit: "10" });
      const reply = await api<{ records: ListedRecord[] }>(`/api/records?${query.toString()}`, {
        site: siteId,
      });
      setFound(reply.records);
      // The record of an earlier search is let go: photos taken now are for
      // what was just looked for, never for the one before it (S-1730).
      setChosen(reply.records.length === 1 ? reply.records[0]?.recordId : undefined);
    });

  const queuePhotos: QueuePhotos = async (files, templateKey, target, targetTitle) => {
    setProblem(undefined);
    let kept = 0;
    let empty = 0;
    let unkept: readonly File[] = [];
    setBusy(true);
    try {
      for (const [i, file] of files.entries()) {
        if (file.size === 0) {
          empty++;
          continue;
        }
        try {
          await queue.add({
            kind: "photo",
            target,
            targetTitle,
            templateKey,
            name:
              file.name.trim().slice(0, MAX_SCAN_TITLE) ||
              t("admin.records.quick_capture.untitled_file"),
            mediaType: scanMediaType(file),
            file,
          });
        } catch (error) {
          // This browser's storage doesn't work: photos of a record the
          // server has are sent straight away instead, as before T-145c.
          if (error instanceof StorageUnavailableError && "recordId" in target) {
            unkept = files.slice(i).filter((f) => f.size > 0);
            break;
          }
          throw error;
        }
        kept++;
      }
      if (empty > 0) {
        setProblem(t("admin.records.quick_capture.n_files_were_empty_and_not", { empty }));
      }
    } catch (error) {
      setProblem(
        error instanceof Error && !(error instanceof ApiError) ? error.message : problemText(error),
      );
    } finally {
      setBusy(false);
    }
    if (kept > 0) {
      setNote(t("admin.records.quick_capture.n_photos_are_kept_on_this", { kept }));
      void queue.send();
    }
    return unkept;
  };

  const create = () =>
    attempt(async () => {
      if (type === undefined || template === undefined) return;
      const draft = newDraft(type.kind, template, type.key);
      const fields = { ...draft.fields };
      for (const q of quick) fields[q.field.key] = values[q.field.key] ?? "";
      const record = recordDraft({ ...draft, title, fields }, template);
      let saved: { record: { id: string }; version: number };
      try {
        saved = await api<{ record: { id: string }; version: number }>("/api/records", {
          method: "POST",
          body: { record },
          site: siteId,
        });
      } catch (error) {
        if (!queue.available || !unreachable(error)) throw error;
        // No signal: keep the draft on the phone, and its photos with it.
        const key = await queue.add({
          kind: "draft",
          title: title.trim(),
          record: record as unknown as Readonly<Record<string, unknown>>,
        });
        const scanTemplate = scanTemplateFor(templates.data ?? [], type.defaultTemplateKey);
        setQueuedDraft({
          key,
          title: title.trim(),
          ...(scanTemplate === undefined ? {} : { templateKey: scanTemplate }),
        });
        setChosen(undefined);
        setFound(undefined);
        setTitle("");
        setValues({});
        setNote(t("admin.records.quick_capture.the_server_can_t_be_reached"));
        return;
      }
      setQueuedDraft(undefined);
      setChosen(saved.record.id);
      setFound(undefined);
      setTitle("");
      setValues({});
      setNote(t("admin.records.quick_capture.saved_as_a_draft_take_its"));
    });

  return (
    <div className={styles.stack}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("admin.records.quick_capture.quick_capture")}</h1>
          <p className={styles.lead}>
            {t("admin.records.quick_capture.photos_and_a_few_details_from", {
              siteName: props.siteName,
            })}
          </p>
        </div>
      </div>

      <section className={styles.panel} aria-labelledby="find-title">
        <h2 id="find-title" className={styles.sectionTitle}>
          {t("admin.records.quick_capture.add_photos_to_a_record")}
        </h2>
        <form
          className={styles.search}
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <TextInput
            className={styles.searchField}
            label={t("admin.records.quick_capture.id_number_or_title")}
            value={find}
            onChange={setFind}
            maxLength={200}
            name="find"
          />
          <Button type="submit" variant="secondary" isDisabled={busy || find.trim() === ""}>
            {t("admin.records.quick_capture.find")}
          </Button>
        </form>
        {found === undefined ? null : found.length === 0 ? (
          <p className={styles.meta}>
            {t("admin.records.quick_capture.nothing_found_try_another_number")}
          </p>
        ) : (
          <ul aria-label={t("admin.records.quick_capture.records_found")}>
            {found.map((r) => (
              <li key={r.recordId}>
                <Button
                  variant="link"
                  onPress={() => {
                    setChosen(r.recordId);
                  }}
                >
                  {r.recordId === chosen
                    ? t("admin.records.quick_capture.title_chosen", { title: r.title })
                    : r.title}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {chosen === undefined ? null : (
          <Chosen
            key={chosen}
            siteId={siteId}
            recordId={chosen}
            {...(queue.available ? { queue: queuePhotos } : {})}
          />
        )}
        {queuedDraft === undefined || chosen !== undefined ? null : (
          <div>
            <p>
              {tx("admin.records.quick_capture.name_a_new_draft_kept_on", {
                name: <strong>{queuedDraft.title}</strong>,
              })}
            </p>
            {queuedDraft.templateKey === undefined ? (
              <Note tone="amber">
                {t("admin.records.quick_capture.no_template_allows_scans_and")}
              </Note>
            ) : (
              <FileTrigger
                allowsMultiple
                acceptedFileTypes={["image/*"]}
                defaultCamera="environment"
                onSelect={(selected) => {
                  const templateKey = queuedDraft.templateKey;
                  if (selected === null || templateKey === undefined || busy) return;
                  void queuePhotos(
                    [...selected],
                    templateKey,
                    { draftKey: queuedDraft.key },
                    queuedDraft.title,
                  );
                }}
              >
                <Button variant="primary" isDisabled={busy}>
                  {t("admin.records.quick_capture.take_photos")}
                </Button>
              </FileTrigger>
            )}
          </div>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="new-title">
        <h2 id="new-title" className={styles.sectionTitle}>
          {t("admin.records.quick_capture.start_a_new_draft")}
        </h2>
        {abilities.data !== undefined && creatable.length === 0 ? (
          <p className={styles.meta}>{t("admin.records.quick_capture.you_may_not_add_records")}</p>
        ) : (
          <>
            <Choice
              label={t("admin.records.quick_capture.what_is_it")}
              value={typeKey}
              onChange={setTypeKey}
              options={creatable.map((t) => ({ id: t.key, label: t.label }))}
              placeholder={t("admin.records.quick_capture.choose_a_record_type")}
            />
            {type === undefined ? null : (
              <>
                <TextInput
                  label={t("admin.records.quick_capture.title")}
                  value={title}
                  onChange={setTitle}
                  maxLength={500}
                  isRequired
                />
                {quick.map((q) => (
                  <TextInput
                    key={q.field.key}
                    label={q.field.label}
                    value={values[q.field.key] ?? ""}
                    multiline={q.field.kind === "long_text"}
                    maxLength={q.field.kind === "long_text" ? 5000 : 500}
                    onChange={(v) => {
                      setValues({ ...values, [q.field.key]: v });
                    }}
                  />
                ))}
                <Button
                  variant="primary"
                  isDisabled={busy || title.trim() === "" || template === undefined}
                  onPress={() => void create()}
                >
                  {t("admin.records.quick_capture.save_the_draft")}
                </Button>
              </>
            )}
          </>
        )}
      </section>
      {note === undefined ? null : <Note tone="blue">{note}</Note>}
      <CaptureQueuePanel
        queue={{
          ...queue,
          discard: async (key) => {
            // A deleted draft takes no more photos: they would have nowhere to go.
            if (queuedDraft?.key === key) setQueuedDraft(undefined);
            await queue.discard(key);
          },
        }}
      />
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}
