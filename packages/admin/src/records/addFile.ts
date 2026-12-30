/**
 * Adding one file to a record from a screen that adds many (T-114, T-116),
 * as the record's own "Add files" does (D-224): a scan record that
 * represents it, then the file uploaded to that. Every step is an ordinary
 * call the server checks; a refusal for going too fast (429) waits and
 * tries again.
 */
import { ApiError, api, serverWords } from "../api";
import { uploadToRecord } from "../uploadInPieces";
import { localToday } from "../events/RecordEvents";
import { cannotAdd, failureText } from "./FilesPanel";
import { scanMediaType } from "./ItemFiles";
import { t } from "../i18n";

/** How long to wait after "too many requests" before trying again, and how often. */
const RETRY_WAIT_MS = 20_000;
const MAX_RETRIES = 6;

/** Waits `ms`, for tests replaceable. */
let pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
export function setPauseForTests(fn: (ms: number) => Promise<void>) {
  pause = fn;
}

/** Runs `step`, waiting and trying again while the server says "too many requests". */
export async function patiently<T>(step: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await step();
    } catch (error) {
      if (error instanceof ApiError && error.status === 429 && tries < MAX_RETRIES) {
        await pause(RETRY_WAIT_MS);
        continue;
      }
      throw error;
    }
  }
}

/** A scan record made for a file, before or without the file itself. */
export interface MadeScan {
  readonly id: string;
  readonly version: number;
}

export type AddedFile =
  | { readonly ok: true }
  /** `scan` when its record was made and only the upload failed. */
  | { readonly ok: false; readonly message: string; readonly scan?: MadeScan };

/** Adds `file` to the record `itemId`; `scan` goes on from an upload that failed before. */
export async function addFileTo(
  itemId: string,
  file: File,
  options: {
    readonly siteId: string;
    /** A template that allows digital assets. */
    readonly scanTemplate: string;
    readonly scan?: MadeScan | undefined;
    /** Its scan record's title; its file's name when left out. */
    readonly title?: string;
    /** The largest file the server takes, where the screen knows it. */
    readonly maxFileBytes?: number | null | undefined;
    readonly onProgress?: (sent: number) => void;
  },
): Promise<AddedFile> {
  const { siteId, onProgress } = options;
  const why = cannotAdd(file, options.maxFileBytes);
  if (why !== undefined) return { ok: false, message: why };
  let scan = options.scan;
  if (scan === undefined) {
    try {
      const made = await patiently(() =>
        api<{ record: { id: string }; version: number }>("/api/records", {
          body: {
            record: {
              kind: "digital_asset",
              title:
                (options.title ?? file.name).trim().slice(0, 200) ||
                t("admin.records.add_file.untitled_file"),
              templateKey: options.scanTemplate,
              fields: {},
              mediaType: scanMediaType(file),
              represents: itemId,
            },
          },
          site: siteId,
        }),
      );
      scan = { id: made.record.id, version: made.version };
    } catch (error) {
      return {
        ok: false,
        message: t("admin.records.add_file.the_file_s_scan_record_couldn", {
          problem: serverWords(error),
        }),
      };
    }
  }
  const { id, version } = scan;
  const path = `/api/records/${encodeURIComponent(id)}/files`;
  try {
    await patiently(() =>
      uploadToRecord(id, file, {
        ifMatch: version,
        site: siteId,
        ...(onProgress === undefined ? {} : { onProgress }),
      }),
    );
  } catch (error) {
    // Tried again after a reply that never came: the scan record changed
    // because this very file arrived. If it holds a file, it is done (as
    // Quick capture's queue, D-337), or every later try would be refused.
    if (options.scan !== undefined && error instanceof ApiError && error.status === 412) {
      try {
        const held = await patiently(() =>
          api<{ files: readonly unknown[] }>(path, { site: siteId }),
        );
        if (held.files.length > 0) return { ok: true };
      } catch {
        // Not known: said as the refusal it is.
      }
    }
    return { ok: false, message: failureText(error), scan };
  }
  return { ok: true };
}

/**
 * One "digitized" event for a record that already existed and gained files
 * (T-159b2, D-331), through the ordinary events route. New drafts get none:
 * an event would keep a mistaken draft from being deleted. The day is this
 * browser's; if the organization's day is still the one before, that day is
 * used. False when it couldn't be added.
 */
export async function addDigitizedEvent(recordId: string, outcome: string): Promise<boolean> {
  const send = (on: string) =>
    patiently(() =>
      api(`/api/records/${encodeURIComponent(recordId)}/events`, {
        method: "POST",
        body: { event: { type: "digitized", on, outcome } },
      }),
    );
  const today = localToday();
  try {
    await send(today);
    return true;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 422) return false;
    const day = new Date(`${today}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() - 1);
    try {
      await send(day.toISOString().slice(0, 10));
      return true;
    } catch {
      return false;
    }
  }
}
