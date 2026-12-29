/**
 * A record's file sent in pieces when it is large (S-3110): a shared host
 * lets only so much through in one request, so the file is cut up, sent
 * piece by piece and joined by the server (file-pieces-api.ts). A dropped
 * connection waits and carries on from what arrived; the same file chosen
 * again within two days does too, as this browser keeps the upload's ID.
 */
import { ApiError, api, uploadFile, type UploadOptions } from "./api";

/** Up to this a file goes in one request, as it always has. */
export const ONE_REQUEST_BYTES = 8 * 1024 * 1024;
/** Waits before trying a piece again: about ten minutes in all, then it gives up. */
const WAITS_MS = [1, 2, 5, 10, 20, 30, 60, 60, 120, 120, 120].map((s) => s * 1000);
/** How long a joined file is looked for when the answer was lost (hashing 2 GB takes a while). */
const LOOKS = 36;
const LOOK_EVERY_MS = 5_000;

type Ready = UploadOptions & {
  /** Waits (tests). */
  readonly pause?: (ms: number) => Promise<void>;
};

const pauseFor =
  (signal: AbortSignal | undefined) =>
  (ms: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        if (signal?.aborted === true) reject(new ApiError(0, "cancelled", {}));
        else resolve();
      };
      const timer = setTimeout(done, ms);
      signal?.addEventListener("abort", done, { once: true });
      if (signal?.aborted === true) done();
    });

/** A failure that says nothing against the file: the connection, a busy server, too many at once. */
function passing(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (error.code === "cancelled" || error.code === "disk_full") return false;
  if (error.code === "too_many_uploads") return false;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

const keyOf = (file: File, site: string | undefined) =>
  `oculus.pieces.${JSON.stringify([site ?? "", file.name, file.size, file.lastModified])}`;
/** The browser's storage, where it has any: without it an upload only can't be picked up later. */
const kept = {
  read(key: string): string | undefined {
    try {
      return localStorage.getItem(key) ?? undefined;
    } catch {
      return undefined;
    }
  },
  write(key: string, id: string | undefined): void {
    try {
      if (id === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, id);
    } catch {
      // Not kept.
    }
  },
};

/** Adds a file to a record: in one request when small, else in pieces. */
export async function uploadToRecord<T>(recordId: string, file: File, options: Ready): Promise<T> {
  const path = `/api/records/${encodeURIComponent(recordId)}/files`;
  if (file.size <= ONE_REQUEST_BYTES) {
    try {
      return await uploadFile<T>(path, file, options);
    } catch (error) {
      // A host that takes even less in one request says 413: tried in pieces,
      // which says so again when the file really is too large.
      if (!(error instanceof ApiError && error.status === 413 && file.size > 512 * 1024)) {
        throw error;
      }
    }
  }
  return inPieces<T>(path, file, options);
}

async function inPieces<T>(path: string, file: File, options: Ready): Promise<T> {
  const { signal, site, onProgress } = options;
  const pause = options.pause ?? pauseFor(signal);
  const siteOption = site === undefined ? {} : { site };
  const call = { ...siteOption, ...(signal === undefined ? {} : { signal }) };
  const key = keyOf(file, site);
  const pieceUrl = (id: string) => `/api/file-pieces/${encodeURIComponent(id)}`;
  const arrived = async (
    id: string,
  ): Promise<{ readonly received: number; readonly pieceBytes: number } | undefined> => {
    try {
      return await api<{ received: number; pieceBytes: number }>(pieceUrl(id), call);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    }
  };

  /** Runs one step, waiting and trying again while only the connection is at fault. */
  const steadily = async <R>(step: () => Promise<R>): Promise<R> => {
    for (let tries = 0; ; tries++) {
      try {
        return await step();
      } catch (error) {
        const wait = WAITS_MS[tries];
        if (signal?.aborted === true || !passing(error) || wait === undefined) throw error;
        await pause(wait);
      }
    }
  };

  const before = kept.read(key);
  const found = before === undefined ? undefined : await steadily(() => arrived(before));
  let upload = before ?? "";
  let sent = found?.received ?? 0;
  let pieceBytes = found?.pieceBytes ?? ONE_REQUEST_BYTES;
  if (found === undefined) {
    const begun = await steadily(() =>
      api<{ uploadId: string; pieceBytes: number }>(`${path}/pieces`, {
        method: "POST",
        body: { size: file.size },
        ...(options.ifMatch === undefined ? {} : { ifMatch: options.ifMatch }),
        ...call,
      }),
    );
    upload = begun.uploadId;
    pieceBytes = begun.pieceBytes;
    kept.write(key, upload);
  }
  try {
    while (sent < file.size) {
      onProgress?.(sent, file.size);
      sent = await steadily(async () => {
        // What arrived before a dropped connection isn't sent again.
        const now = sent;
        if (now >= file.size) return now;
        const piece = new File([file.slice(now, now + pieceBytes)], file.name);
        try {
          const reply = await uploadFile<{ received: number }>(
            `${pieceUrl(upload)}?at=${String(now)}`,
            piece,
            {
              ...call,
              onProgress: (bytes) => {
                onProgress?.(Math.min(file.size, now + bytes), file.size);
              },
            },
          );
          return reply.received;
        } catch (error) {
          if (error instanceof ApiError && error.code === "piece_out_of_order") {
            return Number(error.body.received);
          }
          // Gone (left too long): nothing to carry on.
          if (error instanceof ApiError && error.status === 404) kept.write(key, undefined);
          if (passing(error))
            sent = (await arrived(upload).catch(() => undefined))?.received ?? now;
          throw error;
        }
      });
    }
    onProgress?.(file.size, file.size);
    return await join<T>();
  } catch (error) {
    if (signal?.aborted === true) {
      kept.write(key, undefined);
      void api(pieceUrl(upload), { method: "DELETE", ...siteOption }).catch(() => undefined);
    }
    throw error;
  }

  /** Has the server join and attach it; when the answer is lost, looks for the file. */
  async function join<R>(): Promise<R> {
    try {
      // The body is one byte the server ignores; the name and type are the file's.
      const reply = await uploadFile<R>(
        `${path}/pieces/${encodeURIComponent(upload)}`,
        new File(["1"], file.name, { type: file.type }),
        {
          ...call,
          ...(options.ifMatch === undefined ? {} : { ifMatch: options.ifMatch }),
          ...(options.assistant === undefined ? {} : { assistant: options.assistant }),
        },
      );
      kept.write(key, undefined);
      return reply;
    } catch (error) {
      if (signal?.aborted === true || !passing(error)) throw error;
      // The host may have hung up while the server was still at work.
      for (let look = 0; look < LOOKS; look++) {
        await pause(LOOK_EVERY_MS);
        const listed = await api<{ files: readonly { name: string; size: number }[] }>(
          path,
          call,
        ).catch(() => undefined);
        const found = listed?.files.find((f) => f.size === file.size && f.name === file.name);
        if (found !== undefined) {
          kept.write(key, undefined);
          return { file: found, created: true, held: false } as R;
        }
      }
      throw error;
    }
  }
}
