/**
 * An item's files (D-224): photos, scans and recordings added straight from
 * the item's page. Oculus keeps each file on a digital asset ("Scan or
 * recording", D-086) that represents the item, so "Add files" makes that
 * record for each file (its title the file's name, its type the browser's
 * guess, else `application/octet-stream`; the server still sniffs the bytes)
 * with a template that allows digital assets (the item's own when it does),
 * then uploads the file to it. The item's scans are listed with a thumbnail
 * of each one's first image and a link to open it, where its files can be
 * viewed, downloaded, added to or removed as before. Someone who may edit
 * the item puts its scans in order with Move up and Move down (S-878,
 * `PUT /api/records/:id/scan-order`): the public pages list them so, and
 * the first is the item's main picture.
 *
 * Every step is an ordinary call (`POST /api/records`, the files upload,
 * `GET /api/records/:id/scans`): the server checks each as it always does.
 */
import { useRef, useState } from "react";
import { FileTrigger } from "react-aria-components";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText, uploadFile } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { fileUrl } from "./FileViewer";
import {
  Thumbnail,
  VIEWABLE,
  failureText,
  servable,
  sizeText,
  type FileListReply,
} from "./FilesPanel";
import { ExistingScans } from "./ExistingScans";
import { OmekaFiles } from "./OmekaFiles";
import { RecordingNote, UploadGuide, useUploadLimit } from "./UploadGuide";
import { t } from "../i18n";
import { useTemplates } from "./queries";
import styles from "./Records.module.css";

/** One scan or recording of the item, as `GET /api/records/:id/scans` lists it. */
export interface ScanEntry {
  readonly id: string;
  readonly title: string;
  readonly mediaType?: string;
  readonly state: string;
  /** Its first picture, and the recipe it is shown with (S-2780). */
  readonly picture?: { readonly fileId: string; readonly adjust?: ImageAdjustment };
}

export const scansKey = (recordId: string) => ["record", recordId, "scans"] as const;

/** The longest title a new scan is given (core allows more; a file name rarely needs it). */
const MAX_SCAN_TITLE = 200;

/** The media type a new scan record gets: the browser's guess when it is a plain one. */
export function scanMediaType(file: File): string {
  const type = file.type.toLowerCase();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/.test(type)
    ? type
    : "application/octet-stream";
}

interface Props {
  readonly siteId: string;
  readonly recordId: string;
  /** The item's template, used for its scans when it allows digital assets. */
  readonly templateKey?: string;
  /** May the person add files here (they may edit the item). */
  readonly canAdd: boolean;
  /** The item is published: say that new scans start as drafts. */
  readonly published: boolean;
  /**
   * Quick capture on a phone (T-145b): also offer "Take photos", which asks
   * for images and opens the back camera where the browser can.
   */
  readonly camera?: boolean;
  /**
   * Quick capture's queue (T-145c, D-337): when given, the chosen files are
   * handed to it (kept on the phone until sent) instead of sent from here.
   */
  readonly queue?: (files: readonly File[], templateKey: string) => Promise<readonly File[]>;
}

/**
 * The template an item's new scans are made with: the item's own when it
 * allows digital assets, else the first that does.
 */
export function scanTemplateFor(
  templates: readonly {
    readonly key: string;
    readonly template: { readonly appliesTo: readonly string[] };
  }[],
  preferred: string | undefined,
): string | undefined {
  const allowing = templates.filter((t) => t.template.appliesTo.includes("digital_asset"));
  return allowing.find((t) => t.key === preferred)?.key ?? allowing[0]?.key ?? undefined;
}

interface Adding {
  readonly key: number;
  readonly name: string;
  readonly size: number;
  readonly sent: number;
  readonly status: "waiting" | "sending" | "done" | "failed";
  readonly message?: string;
  /** The chosen file, read to say whether a recording will play (S-3100). */
  readonly file: File;
}

export function ItemFiles(props: Props) {
  const { siteId, recordId } = props;
  const queries = useQueryClient();
  const templates = useTemplates(siteId);
  const scans = useQuery({
    queryKey: scansKey(recordId),
    queryFn: () =>
      api<{ scans: ScanEntry[] }>(`/api/records/${encodeURIComponent(recordId)}/scans`, {
        site: siteId,
      }),
    refetchOnWindowFocus: false,
  });
  const maxFileBytes = useUploadLimit(props.canAdd);
  const [adding, setAdding] = useState<readonly Adding[]>([]);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [fromOmeka, setFromOmeka] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [orderProblem, setOrderProblem] = useState<string>();
  const nextKey = useRef(1);

  const template = scanTemplateFor(templates.data ?? [], props.templateKey);

  const update = (key: number, change: Partial<Adding>) => {
    setAdding((all) => all.map((a) => (a.key === key ? { ...a, ...change } : a)));
  };

  async function add(chosen: readonly File[]) {
    if (template === undefined) return;
    let files = chosen;
    if (props.queue !== undefined) {
      setBusy(true);
      try {
        // What the browser couldn't keep (its storage doesn't work here) is sent straight away.
        files = await props.queue(chosen, template);
      } finally {
        setBusy(false);
      }
      if (files.length === 0) return;
    }
    const batch: Adding[] = files.map((f) => ({
      key: nextKey.current++,
      name: f.name,
      size: f.size,
      sent: 0,
      status: "waiting",
      file: f,
    }));
    setAdding((all) => [...all.filter((a) => a.status !== "done"), ...batch]);
    setBusy(true);
    for (const [i, file] of files.entries()) {
      const entry = batch[i];
      if (entry === undefined) continue;
      if (file.size === 0) {
        update(entry.key, {
          status: "failed",
          message: t("admin.records.item_files.the_file_is_empty"),
        });
        continue;
      }
      // Refused before its record is made, so none is left without a file (S-3100).
      if (maxFileBytes !== undefined && file.size > maxFileBytes) {
        update(entry.key, {
          status: "failed",
          message: t("admin.records.files_panel.it_is_larger_than_this_server_2", {
            max: sizeText(maxFileBytes),
          }),
        });
        continue;
      }
      update(entry.key, { status: "sending" });
      let created: { record: { id: string }; version: number };
      try {
        const title =
          file.name.trim().slice(0, MAX_SCAN_TITLE) || t("admin.records.item_files.untitled_file");
        created = await api<{ record: { id: string }; version: number }>("/api/records", {
          body: {
            record: {
              kind: "digital_asset",
              title,
              templateKey: template,
              fields: {},
              mediaType: scanMediaType(file),
              represents: recordId,
            },
          },
          site: siteId,
        });
      } catch (error) {
        update(entry.key, {
          status: "failed",
          message:
            error instanceof ApiError && error.code === "not_permitted"
              ? t("admin.records.item_files.you_may_not_add_records_here")
              : t("admin.records.item_files.its_record_couldn_t_be_made", {
                  problem: problemText(error),
                }),
        });
        continue;
      }
      try {
        await uploadFile(`/api/records/${encodeURIComponent(created.record.id)}/files`, file, {
          ifMatch: created.version,
          site: siteId,
          onProgress: (sent) => {
            update(entry.key, { sent });
          },
        });
        update(entry.key, {
          status: "done",
          sent: file.size,
          message: t("admin.records.item_files.added"),
        });
      } catch (error) {
        update(entry.key, {
          status: "failed",
          message: t("admin.records.item_files.error_its_record_was_made_open", {
            error: failureText(error),
          }),
        });
      }
      await queries.invalidateQueries({ queryKey: scansKey(recordId) });
    }
    setBusy(false);
  }

  const list = scans.data?.scans ?? [];

  /** Moves one scan up or down, and saves the whole order as now shown. */
  async function move(index: number, by: -1 | 1) {
    const next = [...list];
    const [moved] = next.splice(index, 1);
    if (moved === undefined || index + by < 0 || index + by > list.length - 1) return;
    next.splice(index + by, 0, moved);
    setOrdering(true);
    setOrderProblem(undefined);
    try {
      await api(`/api/records/${encodeURIComponent(recordId)}/scan-order`, {
        method: "PUT",
        body: { scans: next.map((s) => s.id) },
        site: siteId,
      });
      queries.setQueryData(scansKey(recordId), { scans: next });
    } catch (error) {
      setOrderProblem(
        error instanceof ApiError && error.code === "not_permitted"
          ? t("admin.records.item_files.order_not_permitted")
          : t("admin.records.item_files.order_failed", { problem: problemText(error) }),
      );
    } finally {
      await queries.invalidateQueries({ queryKey: scansKey(recordId) });
      setOrdering(false);
    }
  }
  const orderable = props.canAdd && list.length > 1;

  return (
    <section className={styles.panel} aria-labelledby="item-files-title">
      <h2 id="item-files-title" className={styles.sectionTitle}>
        {t("admin.records.item_files.files")}
      </h2>
      <p className={styles.meta}>{t("admin.records.item_files.photos_scans_and_recordings_of")}</p>
      {props.canAdd && props.published ? (
        <Note tone="blue">{t("admin.records.item_files.new_files_start_as_drafts")}</Note>
      ) : null}
      {props.canAdd ? (
        templates.isPending ? null : template === undefined ? (
          <Note tone="amber">{t("admin.records.item_files.no_template_allows_scans_and")}</Note>
        ) : (
          <div className={styles.actions}>
            <FileTrigger
              allowsMultiple
              onSelect={(selected) => {
                if (selected === null || busy) return;
                void add([...selected]);
              }}
            >
              <Button variant="secondary" isDisabled={busy}>
                {t("admin.records.item_files.add_files")}
              </Button>
            </FileTrigger>
            <Button
              variant="secondary"
              expanded={choosing}
              onPress={() => {
                setChoosing((on) => !on);
              }}
            >
              {t("admin.records.item_files.choose_files_already_in_oculus")}
            </Button>
            <Button
              variant="secondary"
              expanded={fromOmeka}
              onPress={() => {
                setFromOmeka((on) => !on);
              }}
            >
              {t("omeka_files.open")}
            </Button>
            {props.camera === true ? (
              <FileTrigger
                allowsMultiple
                acceptedFileTypes={["image/*"]}
                defaultCamera="environment"
                onSelect={(selected) => {
                  if (selected === null || busy) return;
                  void add([...selected]);
                }}
              >
                <Button variant="primary" isDisabled={busy}>
                  {t("admin.records.item_files.take_photos")}
                </Button>
              </FileTrigger>
            ) : null}
          </div>
        )
      ) : null}
      {props.canAdd && template !== undefined ? <UploadGuide /> : null}
      {props.canAdd && choosing ? (
        <ExistingScans
          siteId={siteId}
          recordId={recordId}
          linked={new Set((scans.data?.scans ?? []).map((s) => s.id))}
          onLinked={() => queries.invalidateQueries({ queryKey: scansKey(recordId) })}
        />
      ) : null}
      {props.canAdd && fromOmeka && template !== undefined ? (
        <OmekaFiles
          siteId={siteId}
          recordId={recordId}
          templateKey={template}
          onCopied={() => void queries.invalidateQueries({ queryKey: scansKey(recordId) })}
        />
      ) : null}
      {adding.length === 0 ? null : (
        <ul className={styles.uploads} aria-label={t("admin.records.item_files.files_being_added")}>
          {adding.map((a) => (
            <li key={a.key} className={styles.upload}>
              <span className={styles.uploadName}>{a.name}</span>
              <progress
                className={styles.progress}
                max={Math.max(a.size, 1)}
                value={a.status === "done" ? Math.max(a.size, 1) : a.sent}
                aria-label={t("admin.records.item_files.adding_name", { name: a.name })}
              />
              <span className={styles.meta}>
                {a.status === "waiting"
                  ? t("admin.records.item_files.waiting")
                  : a.status === "sending"
                    ? t("admin.records.item_files.sent_of_size_text", {
                        sent: sizeText(a.sent),
                        sizeText: sizeText(a.size),
                      })
                    : a.message}
              </span>
              <RecordingNote file={a.file} />
            </li>
          ))}
        </ul>
      )}
      {scans.isError ? (
        <Note tone="amber">{t("admin.records.item_files.this_item_s_files_couldn")}</Note>
      ) : scans.isPending ? null : list.length === 0 ? (
        <p className={styles.meta}>{t("admin.records.item_files.no_files_yet")}</p>
      ) : (
        <>
          {orderable ? (
            <p className={styles.meta}>{t("admin.records.item_files.order_lead")}</p>
          ) : null}
          {orderProblem === undefined ? null : (
            <Note tone="amber" alert>
              {orderProblem}
            </Note>
          )}
          <ul
            className={styles.uploads}
            aria-label={t("admin.records.item_files.this_item_s_files")}
          >
            {list.map((scan, i) => (
              <ScanRow
                key={scan.id}
                siteId={siteId}
                scan={scan}
                {...(orderable
                  ? {
                      move: {
                        busy: ordering,
                        up: i === 0 ? undefined : () => void move(i, -1),
                        down: i === list.length - 1 ? undefined : () => void move(i, 1),
                      },
                    }
                  : {})}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** One scan: a thumbnail of its first image it may show, its title as a link, its state. */
function ScanRow(props: {
  readonly siteId: string;
  readonly scan: ScanEntry;
  /** Moving it among the item's scans (S-878): none at the top or bottom. */
  readonly move?: {
    readonly busy: boolean;
    readonly up: (() => void) | undefined;
    readonly down: (() => void) | undefined;
  };
}) {
  const { scan } = props;
  const files = useQuery({
    queryKey: ["record", scan.id, "files"],
    queryFn: () =>
      api<FileListReply>(`/api/records/${encodeURIComponent(scan.id)}/files`, {
        site: props.siteId,
      }),
    refetchOnWindowFocus: false,
  });
  const image = (files.data?.files ?? []).find((f) => VIEWABLE.has(f.mediaType) && servable(f));
  const count = files.data?.files.length;
  return (
    <li className={styles.upload}>
      {image === undefined ? null : (
        <Thumbnail
          url={`${fileUrl(scan.id, image.id, "thumbnail")}?size=small`}
          label={t("admin.records.item_files.image")}
        />
      )}
      <TextLink href={`/sites/${props.siteId}/records/${scan.id}`}>{scan.title}</TextLink>
      <span className={styles.meta}>
        {scan.state === "published"
          ? t("admin.records.item_files.published")
          : t("admin.records.item_files.draft")}
        {count === undefined ? "" : ` · ${t("admin.records.item_files.n_files", { count })}`}
      </span>
      {props.move === undefined ? null : (
        <span className={styles.actions}>
          <Button
            variant="secondary"
            isDisabled={props.move.busy || props.move.up === undefined}
            aria-label={t("admin.records.item_files.move_up", { title: scan.title })}
            {...(props.move.up === undefined ? {} : { onPress: props.move.up })}
          >
            {t("admin.records.item_files.up")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={props.move.busy || props.move.down === undefined}
            aria-label={t("admin.records.item_files.move_down", { title: scan.title })}
            {...(props.move.down === undefined ? {} : { onPress: props.move.down })}
          >
            {t("admin.records.item_files.down")}
          </Button>
        </span>
      )}
    </li>
  );
}
