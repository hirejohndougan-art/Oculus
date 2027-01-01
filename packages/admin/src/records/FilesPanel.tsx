/**
 * A digital asset's files (M-002, D-086): the files attached to it (name,
 * size, the type Oculus found in the bytes, when) and, for people who may
 * edit the asset, an upload control: several files at once, one after
 * another, each with a progress bar and a Cancel button. A file larger than
 * the server takes is refused here before it is sent. People who may edit
 * can also remove a file (asked first, in the page). Names are shown as
 * text only.
 *
 * Viewing and downloading (M-003, D-097): every file has a Download link
 * (the server always sends it as an attachment); JPEG, PNG, GIF and WebP
 * files show a thumbnail the server made (T-072; a placeholder naming
 * their format when it makes none, as for a file it refused) and open in a
 * simple viewer (FileViewer.tsx), where the browser shows the image itself. Which files are images is decided by the type
 * the server sniffed from the bytes, never by the name.
 *
 * Virus scanning (S-040, D-113): each file shows its scan as a pill
 * (Scanning…, Not yet scanned, Clean, Infected (quarantined), Scan failed,
 * Not scanned). Only files the server will send get a Download link and a
 * preview: with a scanner, clean ones and those stored before scanning was
 * turned on (until their first scan); without one, every file but an
 * infected one, and a notice says they were not scanned for viruses. While
 * a scan is due the list is read again on a timer (`scanPollMs`); only
 * those timed reads are marked `X-Oculus-Background: 1` (they aren't a use
 * of the session).
 *
 * The approval step (S-082, D-181): a file added to a published record
 * while the organization reviews changes waits for approval before the
 * public site shows it, and taking a public file off waits the same way.
 * Such a file shows a "Waiting for approval" or "Removal waiting" pill;
 * people who may publish the record get Approve and Reject, and whoever
 * asked can take it back. A published record says, by the upload control,
 * that added files go on its public site.
 */
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Button as AriaButton, FileTrigger } from "react-aria-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { uploadToRecord } from "../uploadInPieces";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { ConfirmPanel } from "./controls";
import { fileUrl } from "./FileViewer";
import { momentFromHash } from "./moments";
import { whenText } from "./model";
import { filesKey, hasPages } from "./queries";
import styles from "./Records.module.css";
import rows from "./Rows.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import { RecordingNote, UploadGuide } from "./UploadGuide";
import { sizeText } from "./sizeText";
import { lazyPart } from "../lazyScreen";

/** A file's virus scan, as the server lists it (D-113). */
export type ScanState =
  | "pending"
  | "not_yet_scanned"
  | "too_large_to_scan"
  | "clean"
  | "infected"
  | "failed"
  | "not_scanned";

export interface StoredFileEntry {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  readonly createdAt: string;
  /** Left out by servers before S-040: read as not scanned. */
  readonly scan?: ScanState;
  /** A scan of it is queued to run (again) by itself. */
  readonly scanQueued?: boolean;
  /**
   * Released from quarantine and waiting for a scan no scanner on this
   * server will run (S-084): withheld, and not worth reading again.
   */
  readonly scanStalled?: boolean;
  /** Its change waiting for approval (S-082), if one does. */
  readonly hold?: FileHoldEntry;
  /**
   * Kept from the person under the NAGPRA mark (T-171b3b, D-605): listed,
   * but the server refuses every read of it.
   */
  readonly nagpraKept?: true;
}

/** A file's waiting change, as the server lists it (S-082, D-181). */
export interface FileHoldEntry {
  readonly id: string;
  /** `attach`: not on the public site yet; `remove`: still there until approved. */
  readonly change: "attach" | "remove";
  /** The person reading asked for it. */
  readonly own: boolean;
  /** The person reading may approve or reject it. */
  readonly mayDecide: boolean;
  /**
   * The person reading may remove the waiting upload at once (S-112): it
   * was never public. Left out by servers before S-112.
   */
  readonly mayRemove?: boolean;
}

/**
 * Whether the row offers Remove: a file with nothing waiting, or (S-112) a
 * waiting upload the person may remove but neither asked for (Take back)
 * nor may decide (Reject), which would otherwise offer them nothing.
 */
export function offersRemove(canUpload: boolean, hold: FileHoldEntry | undefined): boolean {
  if (!canUpload) return false;
  if (hold === undefined) return true;
  return hold.change === "attach" && hold.mayRemove === true && !hold.own && !hold.mayDecide;
}

/** The pill of a file's waiting change. */
export function HoldPill(props: { readonly hold: FileHoldEntry | undefined }) {
  if (props.hold === undefined)
    return <span className={styles.meta}>{t("admin.records.files_panel.none")}</span>;
  return (
    <span className={`${styles.pill} ${styles.amber}`}>
      {props.hold.change === "attach"
        ? t("admin.records.files_panel.waiting_for_approval")
        : t("admin.records.files_panel.removal_waiting_for_approval")}
    </span>
  );
}

type HoldMove = "approve" | "reject" | "withdraw";

/** A decision's button label, and what the page says once it is made. */
function holdWords(
  hold: FileHoldEntry,
  move: HoldMove,
  name: string,
): { readonly label: string; readonly done: string } {
  if (hold.change === "attach") {
    switch (move) {
      case "approve":
        return {
          label: t("admin.records.files_panel.approve_name", { name }),
          done: t("admin.records.files_panel.approved_name_the_public_site_shows", { name }),
        };
      case "reject":
        return {
          label: t("admin.records.files_panel.reject_name", { name }),
          done: t("admin.records.files_panel.rejected_name_it_was_taken_off", { name }),
        };
      default:
        return {
          label: t("admin.records.files_panel.take_back_name", { name }),
          done: t("admin.records.files_panel.took_back_name_it_is_off", { name }),
        };
    }
  }
  switch (move) {
    case "approve":
      return {
        label: t("admin.records.files_panel.approve_removing_name", { name }),
        done: t("admin.records.files_panel.removed_name", { name }),
      };
    case "reject":
      return {
        label: t("admin.records.files_panel.keep_name", { name }),
        done: t("admin.records.files_panel.kept_name_it_stays_on_this", { name }),
      };
    default:
      return {
        label: t("admin.records.files_panel.cancel_removing_name", { name }),
        done: t("admin.records.files_panel.name_stays_on_this_record_its", { name }),
      };
  }
}

/** How often the list is read again while a new upload is being scanned. */
export const SCAN_POLL_MS = 4000;
/** How often while only failed or not-yet-scanned files wait for a scan. */
export const SCAN_RETRY_POLL_MS = 30_000;

/** How soon to read the list again for its scans, or `undefined` for not. */
export function scanPollMs(files: readonly StoredFileEntry[]): number | undefined {
  if (files.some((f) => f.scan === "pending" && f.scanStalled !== true)) return SCAN_POLL_MS;
  if (
    files.some(
      (f) =>
        (f.scan === "failed" || f.scan === "not_yet_scanned") &&
        f.scanQueued === true &&
        f.scanStalled !== true,
    )
  ) {
    return SCAN_RETRY_POLL_MS;
  }
  return undefined;
}

/** Whether the server sends this file (D-113): clean, or not scanned at all. */
export function servable(file: StoredFileEntry): boolean {
  // A marked record's file, for someone without NAGPRA access (D-605).
  if (file.nagpraKept === true) return false;
  return (
    file.scan === undefined ||
    file.scan === "clean" ||
    file.scan === "not_scanned" ||
    file.scan === "not_yet_scanned" ||
    file.scan === "too_large_to_scan"
  );
}

const SCAN_PILLS: Readonly<Record<ScanState, { readonly label: string; readonly tone: string }>> = {
  pending: {
    get label() {
      return t("admin.records.files_panel.scanning");
    },
    tone: styles.blue,
  },
  clean: {
    get label() {
      return t("admin.records.files_panel.clean");
    },
    tone: styles.green,
  },
  infected: {
    get label() {
      return t("admin.records.files_panel.infected_quarantined");
    },
    tone: styles.red,
  },
  failed: {
    get label() {
      return t("admin.records.files_panel.scan_failed");
    },
    tone: styles.amber,
  },
  not_scanned: {
    get label() {
      return t("admin.records.files_panel.not_scanned");
    },
    tone: styles.gray,
  },
  not_yet_scanned: {
    get label() {
      return t("admin.records.files_panel.not_yet_scanned");
    },
    tone: styles.gray,
  },
  too_large_to_scan: {
    get label() {
      return t("admin.records.files_panel.too_large_to_scan");
    },
    tone: styles.amber,
  },
};

/** The file's scan as DESIGN.md's pill. */
export function ScanPill(props: {
  readonly scan: ScanState | undefined;
  /** Released, and no scanner here to scan it: said instead of "Scanning…". */
  readonly stalled?: boolean;
}) {
  // No virus scanner on this server (John, 2026-12-07): say nothing per file;
  // System settings › Virus scanning is the one place that says scanning is off.
  if (props.stalled !== true && (props.scan ?? "not_scanned") === "not_scanned") return null;
  const pill =
    props.stalled === true
      ? { label: t("admin.records.files_panel.waiting_for_a_scanner"), tone: styles.amber }
      : SCAN_PILLS[props.scan ?? "not_scanned"];
  return <span className={`${styles.pill} ${pill.tone}`}>{pill.label}</span>;
}

/** What stands in for the Download link of a file the server won't send. */
const WITHHELD: Readonly<Record<string, string>> = {
  get pending() {
    return t("admin.records.files_panel.download_once_the_scan_is_done");
  },
  get failed() {
    return t("admin.records.files_panel.download_once_a_scan_succeeds");
  },
  get infected() {
    return t("admin.records.files_panel.quarantined_can_t_be_downloaded");
  },
};

/** For a released file on a server with no scanner (S-084). */
const STALLED = () => t("admin.records.files_panel.released_from_quarantine_download_once_a");

export interface FileListReply {
  readonly files: readonly StoredFileEntry[];
  readonly maxFileBytes: number | null;
}

interface Upload {
  readonly key: number;
  readonly name: string;
  readonly size: number;
  sent: number;
  status: "waiting" | "sending" | "done" | "failed" | "cancelled";
  message?: string;
  /** The chosen file, read to say whether a recording will play (S-3100). */
  file: File;
}

/** Types the viewer shows and the server makes thumbnails of (D-086, D-097). */
export const VIEWABLE = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

/** The recordings the server plays (T-141a, D-356, its PLAY_TYPES), by sniffed type. */
export const PLAYABLE = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/flac",
  "video/mp4",
  "video/webm",
]);

/** The player (T-141d): its own chunk, loaded when a recording is played. */
const PhotoViewer = lazyPart(() =>
  import("../photoviewer/PhotoViewer").then((m) => ({ default: m.PhotoViewer })),
);
const RecordingPlayer = lazyPart(() => import("./RecordingPlayer"));
/** A file's page text (T-117d): its own chunk, loaded when opened. */
const TextPanel = lazyPart(() => import("./TextPanel"));
// A file's preservation history (T-144b3, D-545): its own chunk, loaded when opened.
const PreservationPanel = lazyPart(() => import("./PreservationPanel"));

const previewId = (fileId: string) => `preview-${fileId}`;
const textButtonId = (fileId: string) => `text-of-${fileId}`;
const historyButtonId = (fileId: string) => `history-of-${fileId}`;

export { sizeText };
// In queries.ts so the record editor can choose its tabs without this chunk (S-624).
export { filesKey, hasPages };

/** The placeholder's label: the image's format (server-side thumbnails are off until T-072). */
const FORMAT_LABELS: Readonly<Record<string, string>> = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/gif": "GIF",
  "image/webp": "WebP",
};

/**
 * A thumbnail, loaded lazily (only when it scrolls into view). When it
 * fails, a HEAD request asks why: 422 means the server makes none (it
 * refused the image, or its decode passed the memory cap: a placeholder
 * naming the format from then on; when the host can only make images in
 * Oculus's own process and this one is too large for that, T-111f, the
 * placeholder says so); anything else (busy, a fault) is tried again a
 * little later, twice at most.
 */
/** How long to wait before asking a busy server again: soon at first (it makes one at a time). */
const BUSY_WAITS = [1000, 4000, 8000];

export function Thumbnail(props: {
  readonly url: string;
  readonly label: string;
  /** It is there, or there will be none: the next one may be asked for (T-204e). */
  readonly onSettled?: () => void;
  /** Fetched at once, not when scrolled to: a page to print (S-3220). */
  readonly eager?: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const [none, setNone] = useState<false | "none" | "not_here">(false);
  const live = useRef(true);
  const stillShown = () => live.current;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  if (none !== false) {
    return (
      <span className={rows.thumbPlaceholder}>
        {props.label}
        {none === "not_here" ? (
          <span className={rows.thumbNote}>
            {t("admin.records.files_panel.too_large_to_preview_on")}
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <img
      className={rows.thumb}
      loading={props.eager === true ? "eager" : "lazy"}
      src={attempt === 0 ? props.url : `${props.url}&attempt=${String(attempt)}`}
      alt=""
      onLoad={() => props.onSettled?.()}
      onError={() => {
        void (async () => {
          let status = 0;
          try {
            status = (await fetch(props.url, { method: "HEAD" })).status;
          } catch {
            // Offline: tried again below.
          }
          if (!live.current) return;
          if (status === 422) {
            // Which kind of "none" (a HEAD answer has no body).
            let code = "";
            try {
              const body: unknown = await (await fetch(props.url)).json();
              const error = (body as { error?: unknown } | null)?.error;
              if (typeof error === "string") code = error;
            } catch {
              // A plain placeholder.
            }
            // Read again: the component may have gone while the body came.
            if (stillShown()) {
              setNone(code === "thumbnail_not_here" ? "not_here" : "none");
              props.onSettled?.();
            }
            return;
          }
          const wait = BUSY_WAITS[attempt];
          if (status === 404 || wait === undefined) {
            setNone("none");
            props.onSettled?.();
            return;
          }
          setTimeout(() => {
            if (live.current) setAttempt((a) => a + 1);
          }, wait);
        })();
      }}
    />
  );
}

/**
 * Why `file` can't be added whatever is tried, or undefined: said before its
 * scan record is made, so none is left behind without a file (S-1733).
 */
export function cannotAdd(
  file: { readonly size: number },
  maxFileBytes: number | null | undefined,
): string | undefined {
  if (file.size === 0) return t("admin.records.files_panel.the_file_is_empty");
  if (maxFileBytes != null && file.size > maxFileBytes) {
    return t("admin.records.files_panel.it_is_larger_than_this_server_2", {
      max: sizeText(maxFileBytes),
    });
  }
  return undefined;
}

export function failureText(error: unknown): string {
  if (!(error instanceof ApiError))
    return t("admin.records.files_panel.it_couldn_t_be_uploaded_try");
  switch (error.code) {
    case "payload_too_large":
    case "file_too_large":
      return t("admin.records.files_panel.it_is_larger_than_this_server");
    case "too_large_to_scan":
      return t("admin.records.files_panel.it_is_larger_than_the_virus");
    case "quota_exceeded":
      return t("admin.records.files_panel.your_organization_has_used_all_its");
    case "too_many_files":
      return t("admin.records.files_panel.it_has_all_the_files_it_can");
    case "too_many_uploads":
      return t("admin.records.upload_guide.too_many_uploads");
    case "disk_full":
      return t("admin.records.files_panel.the_server_is_running_out_of");
    case "empty_file":
      return t("admin.records.files_panel.the_file_is_empty");
    case "bad_file_name":
      return t("admin.records.files_panel.its_name_can_t_be_kept");
    case "version_conflict":
      return t("admin.records.files_panel.someone_else_changed_this_record_reload");
    case "not_permitted":
      return t("admin.records.files_panel.you_may_not_add_files_to");
    case "files_unavailable":
      return t("admin.records.files_panel.this_server_isn_t_set_up");
    default:
      return problemText(error);
  }
}

interface Props {
  /** The address's moment of a recording (`#play=`), when it changes under this panel. */
  readonly moment?: string;
  readonly siteId: string;
  readonly recordId: string;
  /** The record's version the uploads start from (`If-Match`). */
  readonly version: number;
  /** May the person add files (the edit permission, or Scanner's). */
  readonly canUpload: boolean;
  /** The record is published: files added here go on its public site. */
  readonly published?: boolean;
  /** May the person publish the record (its files' text too, T-117d). */
  readonly canPublish?: boolean;
  /**
   * Opens a file's text in the record editor's Text tab (S-624). Left out,
   * "Text of <file>" opens the text here, below the list.
   */
  readonly onOpenText?: (fileId: string) => void;
}

export function FilesPanel(props: Props) {
  const { siteId, recordId } = props;
  const queries = useQueryClient();
  const listUrl = `/api/records/${encodeURIComponent(recordId)}/files`;
  const list = useQuery({
    queryKey: filesKey(recordId),
    queryFn: () => api<FileListReply>(listUrl, { site: siteId }),
    refetchOnWindowFocus: false,
  });
  // While scans are due, the list is read again on a timer: only those
  // reads are marked X-Oculus-Background (not a use of the session).
  const pollMs = scanPollMs(list.data?.files ?? []);
  /** Moves on after each timed read (answered or not), so the next is set. */
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (pollMs === undefined) return;
    const timer = setTimeout(() => {
      api<FileListReply>(listUrl, { site: siteId, background: true })
        .then((reply) => {
          queries.setQueryData(filesKey(recordId), reply);
        })
        .catch(() => undefined)
        .finally(() => {
          setPolls((n) => n + 1);
        });
    }, pollMs);
    return () => {
      clearTimeout(timer);
    };
  }, [pollMs, polls, list.dataUpdatedAt, queries, recordId, listUrl, siteId]);
  const [uploads, setUploads] = useState<readonly Upload[]>([]);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<StoredFileEntry>();
  const [removeBusy, setRemoveBusy] = useState(false);
  /** A decision that takes a waiting file off the record, asked first. */
  const [dropping, setDropping] = useState<{
    readonly file: StoredFileEntry;
    readonly hold: FileHoldEntry;
    readonly move: HoldMove;
  }>();
  const [notice, setNotice] = useState<{ tone: "amber" | "green"; text: string }>();
  /** The file the viewer shows: by its ID, for the list changes under it (scans, uploads; S-1738). */
  const [viewing, setViewing] = useState<string>();
  /** The file whose page text is open (T-117d). */
  const [texting, setTexting] = useState<string>();
  const [historyOf, setHistoryOf] = useState<string>();
  /** The recording being played (T-141d), and where to start: a moment's link opens it. */
  const [playing, setPlaying] = useState<{ fileId: string; t?: number } | undefined>(() => {
    const moment = momentFromHash(typeof location === "undefined" ? "" : location.hash);
    return moment === undefined ? undefined : { fileId: moment.fileId, t: moment.t };
  });
  // A moment asked for while this is already on the page (the record's own player, T-204i).
  const [askedMoment, setAskedMoment] = useState(props.moment);
  if (props.moment !== askedMoment) {
    setAskedMoment(props.moment);
    const moment = momentFromHash(props.moment ?? "");
    if (moment !== undefined) setPlaying({ fileId: moment.fileId, t: moment.t });
  }
  const cancel = useRef<AbortController | undefined>(undefined);
  const nextKey = useRef(1);
  const cancelAll = useRef(false);
  /** Read through a call, so the loop sees a Cancel pressed while it waits. */
  const stopped = () => cancelAll.current;

  const update = (key: number, change: Partial<Upload>) => {
    setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...change } : u)));
  };

  async function send(files: readonly File[]) {
    const max = list.data?.maxFileBytes ?? null;
    const batch: Upload[] = files.map((f) => ({
      key: nextKey.current++,
      name: f.name,
      size: f.size,
      sent: 0,
      status: "waiting",
      file: f,
    }));
    setUploads((all) => [
      ...all.filter((u) => u.status === "sending" || u.status === "waiting"),
      ...batch,
    ]);
    setBusy(true);
    cancelAll.current = false;
    for (const [i, file] of files.entries()) {
      const entry = batch[i];
      if (entry === undefined) continue;
      if (stopped()) {
        update(entry.key, {
          status: "cancelled",
          message: t("admin.records.files_panel.not_sent"),
        });
        continue;
      }
      if (max !== null && file.size > max) {
        update(entry.key, {
          status: "failed",
          message: t("admin.records.files_panel.it_is_larger_than_this_server_2", {
            max: sizeText(max),
          }),
        });
        continue;
      }
      if (file.size === 0) {
        update(entry.key, {
          status: "failed",
          message: t("admin.records.files_panel.the_file_is_empty"),
        });
        continue;
      }
      const controller = new AbortController();
      cancel.current = controller;
      update(entry.key, { status: "sending" });
      try {
        const added = await uploadToRecord<{
          held?: boolean;
        }>(recordId, file, {
          ifMatch: props.version,
          site: siteId,
          signal: controller.signal,
          onProgress: (sent) => {
            update(entry.key, { sent });
          },
        });
        update(entry.key, {
          status: "done",
          sent: file.size,
          message:
            added.held === true
              ? t("admin.records.files_panel.added_it_waits_for_approval_before")
              : t("admin.records.files_panel.added_2"),
        });
        await queries.invalidateQueries({ queryKey: filesKey(recordId) });
      } catch (error) {
        if (error instanceof ApiError && error.code === "cancelled") {
          update(entry.key, {
            status: "cancelled",
            message: t("admin.records.files_panel.cancelled"),
          });
        } else {
          update(entry.key, { status: "failed", message: failureText(error) });
        }
      } finally {
        cancel.current = undefined;
      }
    }
    setBusy(false);
  }

  async function remove(file: StoredFileEntry) {
    setRemoveBusy(true);
    try {
      const reply = await api<{ removed?: boolean } | undefined>(
        `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(file.id)}`,
        {
          method: "DELETE",
          ifMatch: props.version,
          site: siteId,
        },
      );
      setNotice({
        tone: "green",
        text:
          reply?.removed === false
            ? t("admin.records.files_panel.removing_file_waits_for_approval_it", {
                file: file.name,
              })
            : t("admin.records.files_panel.removed_file", { file: file.name }),
      });
      await queries.invalidateQueries({ queryKey: filesKey(recordId) });
    } catch (error) {
      const why =
        error instanceof ApiError && error.code === "not_permitted"
          ? t("admin.records.files_panel.you_may_remove_only_the_files")
          : error instanceof ApiError && error.code === "already_pending"
            ? t("admin.records.files_panel.its_removal_is_already_waiting_for")
            : failureText(error);
      setNotice({
        tone: "amber",
        text: t("admin.records.files_panel.file_wasn_t_removed_why", { file: file.name, why }),
      });
    } finally {
      setRemoveBusy(false);
      setRemoving(undefined);
    }
  }

  async function decide(file: StoredFileEntry, hold: FileHoldEntry, move: HoldMove) {
    setRemoveBusy(true);
    setNotice(undefined);
    try {
      await api(`/api/file-holds/${encodeURIComponent(hold.id)}/${move}`, {
        method: "POST",
        site: siteId,
      });
      setNotice({ tone: "green", text: holdWords(hold, move, file.name).done });
    } catch (error) {
      const why =
        error instanceof ApiError && error.code === "not_pending"
          ? t("admin.records.files_panel.someone_else_already_decided_it")
          : error instanceof ApiError && error.code === "not_permitted"
            ? t("admin.records.files_panel.you_may_not_decide_this")
            : error instanceof ApiError && error.code === "not_found"
              ? t("admin.records.files_panel.it_is_no_longer_waiting")
              : problemText(error);
      setNotice({
        tone: "amber",
        text: t("admin.records.files_panel.nothing_changed_for_file_why", { file: file.name, why }),
      });
    } finally {
      await queries.invalidateQueries({ queryKey: filesKey(recordId) });
      // The review queue lists the same waiting files.
      void queries.invalidateQueries({ queryKey: ["file-holds"] });
      setRemoveBusy(false);
      setDropping(undefined);
    }
  }

  const files = list.data?.files ?? [];
  const playingFile = files.find((f) => f.id === playing?.fileId && servable(f));
  const textFile = files.find((f) => f.id === texting);
  const historyFile = files.find((f) => f.id === historyOf);
  const held = files.some((f) => f.hold !== undefined);
  const images = files.filter((f) => VIEWABLE.has(f.mediaType) && servable(f));
  const viewed = images.findIndex((f) => f.id === viewing);
  const notYet = files.some((f) => f.scan === "not_yet_scanned");
  const tooLarge = files.some((f) => f.scan === "too_large_to_scan");
  const infected = files.filter((f) => f.scan === "infected").length;
  const scanNotes: ReactNode[] = [];
  if (notYet) {
    scanNotes.push(
      <Note key="not-yet" tone="blue">
        {t("admin.records.files_panel.files_marked_not_yet_scanned")}
      </Note>,
    );
  }
  if (tooLarge) {
    scanNotes.push(
      <Note key="too-large" tone="amber">
        {t("admin.records.files_panel.files_marked_too_large_to")}
      </Note>,
    );
  }
  if (infected > 0) {
    scanNotes.push(
      <Note key="infected" tone="amber">
        {t("admin.records.files_panel.viruses_were_found_in_n_files", { infected })}
      </Note>,
    );
  }
  const done = uploads.filter((u) => u.status === "done").length;

  return (
    <section className={styles.panel} aria-labelledby="files-title">
      <h2 id="files-title" className={styles.sectionTitle}>
        {t("admin.records.files_panel.files")}
      </h2>
      <p className={styles.meta}>{t("admin.records.files_panel.photos_scans_and_other_files")}</p>
      {props.canUpload && props.published === true ? (
        <Note tone="blue">{t("admin.records.files_panel.this_record_is_published_a")}</Note>
      ) : null}
      {props.canUpload ? (
        <div className={styles.actions}>
          <FileTrigger
            allowsMultiple
            onSelect={(selected) => {
              if (selected === null || busy) return;
              void send([...selected]);
            }}
          >
            <Button variant="secondary" isDisabled={busy}>
              {t("admin.records.files_panel.add_files")}
            </Button>
          </FileTrigger>
          {busy ? (
            <Button
              variant="secondary"
              onPress={() => {
                cancelAll.current = true;
                cancel.current?.abort();
              }}
            >
              {t("admin.records.files_panel.cancel_uploads")}
            </Button>
          ) : null}
          {/* The real limit (T-111g): on shared hosting, PHP's when it is smaller. */}
          {list.data?.maxFileBytes == null ? null : (
            <span className={styles.meta}>
              {t("admin.records.files_panel.files_up_to_max_file_bytes", {
                maxFileBytes: sizeText(list.data.maxFileBytes),
              })}
            </span>
          )}
        </div>
      ) : null}
      {props.canUpload ? <UploadGuide withoutSize /> : null}
      {uploads.length === 0 ? null : (
        <ul className={styles.uploads} aria-label={t("admin.records.files_panel.uploads")}>
          {uploads.map((u) => (
            <li key={u.key} className={styles.upload}>
              <span className={styles.uploadName}>{u.name}</span>
              <progress
                className={styles.progress}
                max={Math.max(u.size, 1)}
                value={u.status === "done" ? Math.max(u.size, 1) : u.sent}
                aria-label={t("admin.records.files_panel.upload_of_name", { name: u.name })}
              />
              <span className={styles.meta}>
                {u.status === "waiting"
                  ? t("admin.records.files_panel.waiting")
                  : u.status === "sending"
                    ? t("admin.records.files_panel.sent_of_size_text", {
                        sent: sizeText(u.sent),
                        sizeText: sizeText(u.size),
                      })
                    : u.message}
              </span>
              {u.status === "sending" ? (
                <Button
                  variant="link"
                  onPress={() => {
                    cancel.current?.abort();
                  }}
                >
                  {t("admin.records.files_panel.cancel_name", { name: u.name })}
                </Button>
              ) : null}
              <RecordingNote file={u.file} />
            </li>
          ))}
        </ul>
      )}
      {notice === undefined ? null : (
        <Note tone={notice.tone} alert={notice.tone === "amber"}>
          {notice.text}
        </Note>
      )}
      <ConfirmPanel
        isOpen={removing !== undefined}
        title={t("admin.records.files_panel.remove_removing", {
          removing: removing?.name ?? t("admin.records.files_panel.this_file"),
        })}
        confirmLabel={t("admin.records.files_panel.remove_the_file")}
        danger
        busy={removeBusy}
        onCancel={() => {
          setRemoving(undefined);
        }}
        onConfirm={() => {
          if (removing !== undefined) void remove(removing);
        }}
      >
        <p>{t("admin.records.files_panel.it_is_taken_off_this")}</p>
      </ConfirmPanel>
      <ConfirmPanel
        isOpen={dropping !== undefined}
        title={
          dropping?.move === "reject"
            ? t("admin.records.files_panel.reject_file", { file: dropping.file.name })
            : t("admin.records.files_panel.take_back_file", {
                file: dropping?.file.name ?? t("admin.records.files_panel.this_file"),
              })
        }
        confirmLabel={
          dropping?.move === "reject"
            ? t("admin.records.files_panel.reject_the_file")
            : t("admin.records.files_panel.take_the_file_back")
        }
        danger
        busy={removeBusy}
        onCancel={() => {
          setDropping(undefined);
        }}
        onConfirm={() => {
          if (dropping !== undefined) void decide(dropping.file, dropping.hold, dropping.move);
        }}
      >
        <p>{t("admin.records.files_panel.it_is_taken_off_this_2")}</p>
      </ConfirmPanel>
      <p role="status" className={styles.meta}>
        {busy
          ? t("admin.records.files_panel.uploading")
          : done > 0
            ? t("admin.records.files_panel.done_added", { done })
            : ""}
      </p>
      {playingFile === undefined ? null : (
        <Suspense
          fallback={<p role="status">{t("admin.records.files_panel.loading_the_player")}</p>}
        >
          <RecordingPlayer
            key={playingFile.id}
            recordId={recordId}
            file={playingFile}
            canChange={props.canUpload}
            {...(playing?.t === undefined ? {} : { startAt: playing.t })}
            onClose={() => {
              const id = playingFile.id;
              setPlaying(undefined);
              requestAnimationFrame(() => {
                document.getElementById(previewId(id))?.focus();
              });
            }}
          />
        </Suspense>
      )}
      {textFile === undefined ? null : (
        <Suspense fallback={<p role="status">{t("text_panel.loading")}</p>}>
          <TextPanel
            key={textFile.id}
            siteId={siteId}
            recordId={recordId}
            file={textFile}
            canChange={props.canUpload}
            canPublish={props.canPublish === true}
            showImage={servable(textFile)}
            onClose={() => {
              const id = textFile.id;
              setTexting(undefined);
              requestAnimationFrame(() => {
                document.getElementById(textButtonId(id))?.focus();
              });
            }}
          />
        </Suspense>
      )}
      {historyFile === undefined ? null : (
        <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
          <PreservationPanel
            key={historyFile.id}
            siteId={siteId}
            recordId={recordId}
            file={historyFile}
            onClose={() => {
              const id = historyFile.id;
              setHistoryOf(undefined);
              requestAnimationFrame(() => {
                document.getElementById(historyButtonId(id))?.focus();
              });
            }}
          />
        </Suspense>
      )}
      {viewed < 0 ? null : (
        <Suspense fallback={null}>
          <PhotoViewer
            siteId={siteId}
            photos={images.map((f) => ({ recordId, fileId: f.id, title: f.name }))}
            index={viewed}
            onIndex={(index) => {
              setViewing(images[index]?.id);
            }}
            onClose={() => {
              const shown = images[viewed];
              setViewing(undefined);
              // The focus goes to the preview button of the image shown last.
              if (shown !== undefined) {
                requestAnimationFrame(() => {
                  document.getElementById(previewId(shown.id))?.focus();
                });
              }
            }}
            actions={(photo) => (
              <a
                className={styles.downloadLink}
                href={fileUrl(recordId, photo.fileId, "content")}
                download
              >
                {t("admin.records.file_viewer.download_current", { current: photo.title })}
              </a>
            )}
          />
        </Suspense>
      )}
      {list.isPending ? (
        <p role="status">{t("admin.records.files_panel.loading_the_files")}</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          {t("admin.records.files_panel.the_files_couldn_t_be_loaded", {
            problem: problemText(list.error),
          })}
        </Note>
      ) : files.length === 0 ? (
        <>
          <EmptyPicture icons={["photograph", "film-strip", "folder"]} />
          <p className={styles.empty}>{t("admin.records.files_panel.no_files_yet")}</p>
        </>
      ) : (
        <>
          {scanNotes}
          {files.some((f) => f.nagpraKept === true) ? (
            <Note tone="blue">{t("nagpra.files.kept_note")}</Note>
          ) : null}
          {held ? (
            <Note tone="blue">{t("admin.records.files_panel.a_file_marked_waiting_for")}</Note>
          ) : null}
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>{t("admin.records.files_panel.files_on_this_record")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.records.files_panel.preview")}</th>
                  <th scope="col">{t("admin.records.files_panel.name")}</th>
                  <th scope="col">{t("admin.records.files_panel.size")}</th>
                  <th scope="col">{t("admin.records.files_panel.type")}</th>
                  <th scope="col">{t("admin.records.files_panel.added")}</th>
                  <th scope="col">{t("admin.records.files_panel.virus_scan")}</th>
                  {held ? <th scope="col">{t("admin.records.files_panel.approval")}</th> : null}
                  <th scope="col">{t("admin.records.files_panel.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.id}>
                    <td>
                      {VIEWABLE.has(f.mediaType) && servable(f) ? (
                        <AriaButton
                          className={rows.thumbButton}
                          id={previewId(f.id)}
                          aria-label={t("admin.records.files_panel.preview_name", { name: f.name })}
                          onPress={() => {
                            setViewing(f.id);
                          }}
                        >
                          <Thumbnail
                            url={`${fileUrl(recordId, f.id, "thumbnail")}?size=small`}
                            label={
                              FORMAT_LABELS[f.mediaType] ?? t("admin.records.files_panel.view")
                            }
                          />
                        </AriaButton>
                      ) : PLAYABLE.has(f.mediaType) && servable(f) ? (
                        <Button
                          variant="secondary"
                          id={previewId(f.id)}
                          aria-label={t("admin.records.files_panel.play_name", { name: f.name })}
                          onPress={() => {
                            setPlaying({ fileId: f.id });
                          }}
                        >
                          {t("admin.records.files_panel.play")}
                        </Button>
                      ) : (
                        <span className={styles.meta}>{t("admin.records.files_panel.none")}</span>
                      )}
                    </td>
                    <td>{f.name}</td>
                    <td>{sizeText(f.size)}</td>
                    <td>{f.mediaType}</td>
                    <td>{whenText(f.createdAt)}</td>
                    <td>
                      <ScanPill scan={f.scan} stalled={f.scanStalled === true} />
                    </td>
                    {held ? (
                      <td>
                        <HoldPill hold={f.hold} />
                      </td>
                    ) : null}
                    <td>
                      <div className={styles.fileActions}>
                        {servable(f) ? (
                          <a
                            className={styles.downloadLink}
                            href={fileUrl(recordId, f.id, "content")}
                            download
                          >
                            {t("admin.records.files_panel.download_name", { name: f.name })}
                          </a>
                        ) : (
                          <span className={styles.meta}>
                            {f.nagpraKept === true
                              ? t("nagpra.files.kept")
                              : f.scanStalled === true
                                ? STALLED()
                                : (WITHHELD[f.scan ?? ""] ?? "")}
                          </span>
                        )}
                        {f.hold === undefined
                          ? null
                          : (["approve", "reject", "withdraw"] as const)
                              .filter((move) =>
                                move === "withdraw" ? f.hold?.own : f.hold?.mayDecide,
                              )
                              .map((move) =>
                                f.hold === undefined ? null : (
                                  <Button
                                    key={move}
                                    variant="link"
                                    isDisabled={busy || removeBusy}
                                    onPress={() => {
                                      if (f.hold === undefined) return;
                                      // Rejecting or taking back a waiting
                                      // upload removes it: asked first.
                                      if (f.hold.change === "attach" && move !== "approve") {
                                        setNotice(undefined);
                                        setDropping({ file: f, hold: f.hold, move });
                                      } else {
                                        void decide(f, f.hold, move);
                                      }
                                    }}
                                  >
                                    {holdWords(f.hold, move, f.name).label}
                                  </Button>
                                ),
                              )}
                        {hasPages(f.mediaType) && f.nagpraKept !== true ? (
                          <Button
                            variant="link"
                            id={textButtonId(f.id)}
                            onPress={() => {
                              if (props.onOpenText === undefined) setTexting(f.id);
                              else props.onOpenText(f.id);
                            }}
                          >
                            {t("text_panel.open", { name: f.name })}
                          </Button>
                        ) : null}
                        <Button
                          variant="link"
                          id={historyButtonId(f.id)}
                          onPress={() => {
                            setHistoryOf(f.id);
                          }}
                        >
                          {t("preservation.history.open", { name: f.name })}
                        </Button>
                        {offersRemove(props.canUpload, f.hold) ? (
                          <Button
                            variant="link"
                            isDisabled={busy || removeBusy}
                            onPress={() => {
                              setNotice(undefined);
                              setRemoving(f);
                            }}
                          >
                            {t("admin.records.files_panel.remove_name", { name: f.name })}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
