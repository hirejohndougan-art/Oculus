/**
 * "Download all" for a backup in many parts (S-227). On shared hosting a
 * large backup is hundreds or thousands of parts, each its own request
 * (PHP's memory_limit, `partBytesFor`). The link stays bound to this
 * browser's session, so the parts are fetched here, one after another,
 * each saved as its own file, never all at once: a part cut off is asked
 * for again once (the server allows three starts a part). Where the browser
 * lets a page write into a folder the person picks (`showDirectoryPicker`,
 * Chromium), each part streams straight to disk; elsewhere each part is
 * held once in memory and saved as a normal download (the browser may ask
 * once to allow several downloads).
 */

import { t } from "../i18n";
export interface Part {
  readonly part: number;
  readonly url: string;
  readonly fileName: string;
  readonly bytes: number;
}

/** Saves one part's answer under its file name. */
export type SavePart = (part: Part, response: Response) => Promise<void>;

export class PartsStopped extends Error {
  constructor(
    /** The server's code (`expired`, `too_many_tries`, `removed`, `not_found`, `failed`, …) or `stopped`. */
    readonly code: string,
    /** The part it stopped at. */
    readonly part: number,
  ) {
    super(t("admin.settings.download_parts.stopped_at_part_part_code", { part, code }));
    this.name = "PartsStopped";
  }
}

async function codeOf(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === "string" && /^[a-z_]{1,40}$/.test(body.error)
      ? body.error
      : "failed";
  } catch {
    return "failed";
  }
}

/**
 * Fetches and saves every part in order, from `from` (1-based), calling
 * `progress` with the number done. Throws `PartsStopped` with where it
 * stopped, so the person can carry on from there.
 */
export async function downloadParts(
  parts: readonly Part[],
  save: SavePart,
  options: {
    readonly signal?: AbortSignal;
    readonly progress?: (done: number) => void;
    readonly fetch?: typeof fetch;
    readonly from?: number;
  } = {},
): Promise<void> {
  const get = options.fetch ?? fetch;
  const stopped = (): boolean => options.signal?.aborted === true;
  for (const part of parts) {
    if (part.part < (options.from ?? 1)) continue;
    let tries = 0;
    for (;;) {
      if (stopped()) throw new PartsStopped("stopped", part.part);
      tries++;
      let response: Response;
      try {
        response = await get(part.url, {
          credentials: "same-origin",
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        });
      } catch {
        if (stopped()) throw new PartsStopped("stopped", part.part);
        if (tries < 2) continue;
        throw new PartsStopped("failed", part.part);
      }
      if (!response.ok) {
        const code = await codeOf(response);
        // Gone for good: no point asking again.
        if (response.status === 404 || response.status === 410 || tries >= 2) {
          throw new PartsStopped(code, part.part);
        }
        continue;
      }
      try {
        await save(part, response);
        break;
      } catch {
        if (stopped()) throw new PartsStopped("stopped", part.part);
        if (tries < 2) continue;
        throw new PartsStopped("failed", part.part);
      }
    }
    options.progress?.(part.part);
  }
}

interface WritableFile {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
interface FolderHandle {
  getFileHandle(
    name: string,
    options: { create: boolean },
  ): Promise<{ createWritable(): Promise<WritableFile & WritableStream> }>;
}

/** The browser's folder picker, where there is one (Chromium). */
export function folderPicker(): (() => Promise<FolderHandle>) | undefined {
  const picker = (globalThis as { showDirectoryPicker?: (o?: unknown) => Promise<FolderHandle> })
    .showDirectoryPicker;
  return typeof picker === "function"
    ? () => picker.call(globalThis, { mode: "readwrite" })
    : undefined;
}

/** Streams each part into a file in the folder the person picked. */
export function saveIntoFolder(folder: FolderHandle): SavePart {
  return async (part, response) => {
    const file = await folder.getFileHandle(part.fileName, { create: true });
    const writable = await file.createWritable();
    if (response.body === null) {
      const blob = await response.blob();
      if (blob.size !== part.bytes) {
        await writable.abort();
        throw new Error("the part was cut off");
      }
      await writable.write(blob);
      await writable.close();
      return;
    }
    // pipeTo closes the file when the part ends, and aborts it if cut off: a
    // part that ends early without the connection failing is one too (S-2023).
    let bytes = 0;
    const whole = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, out) {
        bytes += chunk.byteLength;
        out.enqueue(chunk);
      },
      flush(out) {
        if (bytes !== part.bytes) out.error(new Error("the part was cut off"));
      },
    });
    await response.body.pipeThrough(whole).pipeTo(writable);
  };
}

/** Saves each part as a normal download (held once in memory). */
export const saveAsDownload: SavePart = async (part, response) => {
  const blob = await response.blob();
  if (blob.size !== part.bytes) throw new Error("the part was cut off");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = part.fileName;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  // The browser has taken the file once the click is handled.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
};
