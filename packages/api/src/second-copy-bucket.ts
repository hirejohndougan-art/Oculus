/**
 * S-542b2 (D-631): the second-copy pass, the fixity checks and putting a
 * copy back, with an S3-compatible bucket as the second location
 * (`OCULUS_SECOND_COPY_BUCKET`, second-bucket.ts) instead of a folder. The
 * rules are the folder's (second-copy-pass.ts, D-549, D-619, D-623); what
 * differs is said here. Loaded only when a bucket is set (S-188).
 *
 * **Copying.** Each content waiting for a copy (the same queue, smallest
 * first) is read from the files folder and written to its key with its
 * SHA-256 as `x-amz-checksum-sha256`: a service that checks it refuses
 * bytes that aren't the content. The bytes read are hashed too; a copy is
 * recorded only when they hash to the content and the bucket then answers
 * the right size (and, where it keeps one, the right SHA-256). A read that
 * hashes to something else is the files folder's copy found changed (its
 * failed check), and whatever reached the bucket is removed. Something
 * already at the key that isn't the content is never replaced; the same
 * bytes found there are recorded as the copy.
 *
 * **Large contents** (`MULTIPART_FROM_BYTES` or more) go up as an S3
 * multipart upload, a part (`PART_BYTES`, each with its own SHA-256) at a
 * time, across runs: the run claims the content (`second_copy_progress`),
 * saves after each part how far it got with SHA-256's state over the bytes
 * read, and the next run finds its upload in the bucket and goes on, but
 * only when the parts the bucket lists are exactly the ones saved (number,
 * size and checksum); otherwise the upload is given up and begun again. The
 * parts are joined only when every byte read hashes to the content.
 *
 * **Checks.** A copy the bucket keeps a whole SHA-256 for (one written in
 * one go, where the service offers it) is checked by asking for it, never
 * downloaded: paying a bucket to send every file back each cycle is what
 * D-544's note avoided. A copy sent in parts has only a checksum of its
 * parts' checksums, so it is read and hashed as a folder's copy is.
 *
 * **Putting a copy back** writes to a temporary key (`.oculus-incoming/`),
 * hashed while sent, and places it with a copy within the bucket (at most
 * 5 GiB, beyond the 1 GiB repair limit). Temporary keys a killed run left
 * are removed after six hours.
 *
 * **Removing** is as for the folder: only after the purge deleted the files
 * folder's copy for good, marked first.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PassThrough, Readable, Transform } from "node:stream";
import type { Database } from "@oculus/db";
import type {
  ContentOpener,
  CopyStamp,
  FileStore,
  ReceivedFile,
  ReceiveOptions,
  ReceiveResult,
} from "@oculus/service";
import type { FixityStore } from "./fixity-pass.js";
import { ResumableSha256 } from "./fixity-sha256.js";
import {
  BUCKET_WORDS,
  BucketClient,
  BucketError,
  MULTIPART_FROM_BYTES,
  PART_BYTES,
  bucketLocation,
  bucketSettings,
  streamOf,
  type BucketClientOptions,
} from "./second-bucket.js";

type Env = Readonly<Record<string, string | undefined>>;

/** Where putting a copy back writes first. */
export const INCOMING_PREFIX = ".oculus-incoming/";
/** Temporary keys older than this are a killed run's. */
const STALE_INCOMING_MS = 6 * 60 * 60_000;
const BATCH = 100;
const REMOVE_BATCH = 100;
/** How long a run's claim on a copy in parts holds. */
const PART_CLAIM_MS = 20 * 60_000;
const SNIFF = 4096;

/** Whether the second location configured is a bucket (set, even if wrongly). */
export function secondIsBucket(env: Env): boolean {
  return bucketSettings(env).state !== "not_set";
}

/** A transform that hashes and counts what passes. */
function hashing(): { stream: Transform; hex: () => string; bytes: () => number } {
  const hash = createHash("sha256");
  let bytes = 0;
  const stream = new Transform({
    transform(chunk: Buffer, _enc, done) {
      hash.update(chunk);
      bytes += chunk.length;
      done(null, chunk);
    },
  });
  let digest: string | undefined;
  return {
    stream,
    hex: () => (digest ??= hash.digest("hex")),
    bytes: () => bytes,
  };
}

async function readAll(stream: Readable, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) {
      stream.destroy();
      throw new Error("too long");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The bucket as a store for the fixity pass and for putting a copy back. */
export type BucketSecondStore = FixityStore & Pick<FileStore, "receive" | "discard" | "place">;

export function bucketSecondStore(client: BucketClient): BucketSecondStore {
  const incoming = new WeakMap<ReceivedFile, string>();
  const keyOf = (org: string, sha256: string) => client.contentKey(org, sha256);
  return {
    async openContent(organizationId, sha256, size): Promise<ContentOpener | undefined> {
      const key = keyOf(organizationId, sha256);
      const info = await client.head(key);
      if (info?.size !== size) return undefined;
      return (slice) => {
        const out = new PassThrough();
        void client
          .read(key, slice === undefined ? {} : { start: slice.start, end: slice.end })
          .then(
            (body) => {
              if (out.destroyed) {
                body.destroy();
                return;
              }
              body.on("error", (e) => out.destroy(e));
              out.on("close", () => body.destroy());
              body.pipe(out);
            },
            (e: unknown) => out.destroy(e instanceof Error ? e : new Error("read")),
          );
        return out;
      };
    },

    async copyStamp(organizationId, sha256): Promise<CopyStamp | undefined> {
      const info = await client.head(keyOf(organizationId, sha256));
      if (info === undefined) return undefined;
      // Its time and its ETag, together: a rewrite within the same second still shows.
      const tag = BigInt(
        parseInt(createHash("sha256").update(info.etag).digest("hex").slice(0, 5), 16) % 1_000_000,
      );
      return {
        mtimeNs: BigInt(info.modifiedMs) * 1_000_000n + tag,
        mtimeMs: info.modifiedMs,
        size: info.size,
      };
    },

    async whyNot(organizationId, sha256) {
      try {
        const info = await client.head(keyOf(organizationId, sha256));
        if (info === undefined) return { outcome: "missing" as const };
        return { outcome: "mismatch" as const, found: { sha256: null, bytes: info.size } };
      } catch {
        return { outcome: "unreadable" as const };
      }
    },

    async keptSha256(organizationId, sha256) {
      const info = await client.head(keyOf(organizationId, sha256));
      if (info?.sha256 === undefined) return undefined;
      return { sha256: info.sha256, bytes: info.size };
    },

    async receive(
      organizationId,
      chunks: AsyncIterable<Uint8Array>,
      options: ReceiveOptions = {},
    ): Promise<ReceiveResult> {
      const declared = options.declaredBytes;
      if (declared === undefined || declared <= 0) return { ok: false, code: "empty_file" };
      const key = `${INCOMING_PREFIX}${randomBytes(16).toString("hex")}`;
      const h = hashing();
      let head = Buffer.alloc(0);
      const sniff = new Transform({
        transform(chunk: Buffer, _enc, done) {
          if (head.length < SNIFF) head = Buffer.concat([head, chunk]).subarray(0, SNIFF);
          done(null, chunk);
        },
      });
      const source = Readable.from(chunks);
      // A read error ends the request at once, not after the stall time.
      source.on("error", (e) => h.stream.destroy(e));
      const body = source.pipe(sniff).pipe(h.stream);
      try {
        await client.put(key, body, declared, undefined, options.signal);
      } catch (error) {
        source.destroy();
        await client.remove(key).catch(() => undefined);
        throw error;
      }
      if (h.bytes() !== declared) {
        await client.remove(key).catch(() => undefined);
        throw new Error("short");
      }
      const file: ReceivedFile = {
        organizationId,
        sha256: h.hex(),
        size: h.bytes(),
        head: new Uint8Array(head),
      };
      incoming.set(file, key);
      return { ok: true, file };
    },

    async place(file) {
      const from = incoming.get(file);
      if (from === undefined) throw new Error("not received here");
      const to = keyOf(file.organizationId, file.sha256);
      await client.copyWithin(from, to);
      const info = await client.head(to);
      if (info?.size !== file.size || (info.sha256 !== undefined && info.sha256 !== file.sha256)) {
        throw new Error("placed copy isn't right");
      }
      await client.remove(from).catch(() => undefined);
      incoming.delete(file);
      return "stored";
    },

    async discard(file) {
      const key = incoming.get(file);
      if (key === undefined) return;
      incoming.delete(file);
      await client.remove(key).catch(() => undefined);
    },
  };
}

/** The bucket's store for checks and repairs, once it is ready and this install's; else undefined. */
export async function bucketStoreForChecks(
  db: Parameters<typeof import("@oculus/db/on-demand").anySecondCopies>[0],
  env: Env,
  installId: string | undefined,
  client?: BucketClientOptions,
): Promise<BucketSecondStore | undefined> {
  if (installId === undefined) return undefined;
  try {
    const { anySecondCopies } = await import("@oculus/db/on-demand");
    const place = await bucketLocation(env, {
      installId,
      hasCopies: await anySecondCopies(db),
      ...(client === undefined ? {} : { client }),
    });
    if (place.state !== "ready" || !place.marked) return undefined;
    return bucketSecondStore(place.client);
  } catch {
    return undefined;
  }
}

export interface BucketCopyProblem {
  readonly source: "check";
  readonly place: string;
  readonly errorName: string;
  readonly errorCode: string;
}

export interface BucketCopyOptions {
  readonly db: Database;
  readonly store: FileStore;
  readonly env: Env;
  readonly installId: string | undefined;
  readonly signal?: AbortSignal | undefined;
  /** How long the pass may spend starting copies. */
  readonly budgetMs: number;
  /** The longest one copy (or one run's parts of a large one) may take. */
  readonly maxCopyMs: number;
  readonly report?: ((problem: BucketCopyProblem) => void) | undefined;
  readonly now?: (() => number) | undefined;
  /** Tests only. */
  readonly client?: BucketClientOptions | undefined;
  readonly multipartFromBytes?: number | undefined;
  readonly partBytes?: number | undefined;
}

type Outcome =
  | "copied"
  | "not_held"
  | "source_gone"
  | "source_changed"
  | "occupied"
  | "failed"
  | "stalled"
  | "partial"
  | "busy";

/** The pass with a bucket: removals, then copies (see the module header). */
export async function copyToSecondBucket(
  options: BucketCopyOptions,
): Promise<{ copied: number; removed: number; failed: number }> {
  const totals = { copied: 0, removed: 0, failed: 0 };
  if (options.installId === undefined) return totals;
  const { db } = options;
  const now = options.now ?? Date.now;
  const deadline = now() + Math.max(0, options.budgetMs);
  const report = (place: string, errorCode: string): void => {
    options.report?.({ source: "check", place, errorName: "failed", errorCode });
  };
  const {
    anySecondCopies,
    claimSecondCopyProgress,
    contentStillStored,
    contentsNeedingSecondCopy,
    dropOrphanSecondCopyProgress,
    dropSecondCopyProgress,
    insertReplicationEvent,
    markSecondCopyRemoved,
    saveFixityCheck,
    saveSecondCopyProgress,
    secondCopiesToRemove,
  } = await import("@oculus/db/on-demand");
  const place = await bucketLocation(options.env, {
    installId: options.installId,
    claim: true,
    hasCopies: await anySecondCopies(db),
    ...(options.client === undefined ? {} : { client: options.client }),
  });
  if (place.state === "not_set") return totals;
  if (place.state === "problem") {
    report(`second location: ${BUCKET_WORDS[place.problem]}`, `second_copy_${place.problem}`);
    return totals;
  }
  if (!place.marked) return totals;
  const client = place.client;
  const stopped = (): boolean => options.signal?.aborted === true;
  const overTime = (): boolean => stopped() || now() >= deadline;
  const timeoutMs = (): number => Math.max(1, deadline - now());
  const isTimeout = (error: unknown): boolean =>
    (error as { code?: unknown } | null)?.code === "57014";
  const multipartFrom = options.multipartFromBytes ?? MULTIPART_FROM_BYTES;
  /** Set when a copy ran past its time (too large to copy within a run), not a stall. */
  const watch: { timedOut: boolean } = { timedOut: false };
  const ranOver = (): boolean => watch.timedOut;
  const partBytes = Math.max(64, Math.floor((options.partBytes ?? PART_BYTES) / 64) * 64);

  // Removed contents' copies first.
  try {
    for (;;) {
      if (overTime()) break;
      const gone = await secondCopiesToRemove(db, REMOVE_BATCH, { timeoutMs: timeoutMs() });
      if (gone.length === 0) break;
      for (const g of gone) {
        if (overTime()) break;
        if (!(await markSecondCopyRemoved(db, g.organizationId, g.sha256))) continue;
        try {
          await client.remove(client.contentKey(g.organizationId, g.sha256));
        } catch {
          report(
            "second location: a removed file's copy couldn't be deleted",
            "second_copy_delete",
          );
        }
        totals.removed++;
      }
      if (gone.length < REMOVE_BATCH) break;
    }
  } catch (error) {
    if (!isTimeout(error)) throw error;
  }

  // Uploads in parts no longer wanted: given up in the bucket.
  try {
    for (;;) {
      if (overTime()) break;
      const orphans = await dropOrphanSecondCopyProgress(db, REMOVE_BATCH);
      for (const o of orphans) {
        const key = client.contentKey(o.organizationId, o.sha256);
        for (const id of await client.uploadsAt(key).catch(() => [])) {
          await client.abortUpload(key, id).catch(() => undefined);
        }
      }
      if (orphans.length < REMOVE_BATCH) break;
    }
  } catch (error) {
    if (!isTimeout(error)) throw error;
  }

  /** Records a copy found right at its key. */
  const record = async (
    content: { organizationId: string; sha256: string },
    event: string,
  ): Promise<Outcome> => {
    const org = content.organizationId as never;
    if (!(await contentStillStored(db, org, content.sha256))) {
      await client
        .remove(client.contentKey(content.organizationId, content.sha256))
        .catch(() => undefined);
      return "not_held";
    }
    await saveFixityCheck(db, org, content.sha256, "ok", undefined, "second");
    await insertReplicationEvent(db, org, content.sha256, event);
    return "copied";
  };

  /** The files folder's copy read as something else: its failed check. */
  const sourceChanged = async (content: {
    organizationId: string;
    sha256: string;
    bytes: number;
  }) => {
    const org = content.organizationId as never;
    if (await contentStillStored(db, org, content.sha256)) {
      await saveFixityCheck(db, org, content.sha256, "mismatch", {
        sha256: null,
        bytes: content.bytes,
      });
    }
    return "source_changed" as const;
  };

  /** Hashes the object at a key (for a copy found there with no kept checksum). */
  const hashOf = async (key: string, signal: AbortSignal): Promise<string> => {
    const h = createHash("sha256");
    for await (const chunk of (await client.read(key, { signal })) as AsyncIterable<Buffer>) {
      h.update(chunk);
    }
    return h.digest("hex");
  };

  /** The files folder's copy hashed again; undefined when it can't be read. */
  const hashSource = async (content: {
    organizationId: string;
    sha256: string;
    bytes: number;
  }): Promise<string | undefined> => {
    const opener = await options.store.openContent(
      content.organizationId as never,
      content.sha256,
      content.bytes,
    );
    if (opener === undefined) return undefined;
    const h = createHash("sha256");
    try {
      for await (const chunk of opener() as AsyncIterable<Buffer>) h.update(chunk);
    } catch {
      return undefined;
    }
    return h.digest("hex");
  };

  const copyOne = async (
    content: { organizationId: string; sha256: string; bytes: number },
    signal: AbortSignal,
  ): Promise<Outcome> => {
    const org = content.organizationId as never;
    const key = client.contentKey(content.organizationId, content.sha256);
    const existing = await client.head(key, signal);
    if (existing !== undefined) {
      const same =
        existing.size === content.bytes &&
        (existing.sha256 ?? (await hashOf(key, signal))) === content.sha256;
      return same
        ? record(
            content,
            "Found already in the second storage location (a bucket), the same bytes.",
          )
        : "occupied";
    }
    const opener = await options.store.openContent(org, content.sha256, content.bytes);
    if (opener === undefined) return "source_gone";
    const source = opener();
    source.on("error", () => undefined);
    const h = hashing();
    try {
      await client.put(key, source.pipe(h.stream), content.bytes, content.sha256, signal);
    } catch (error) {
      source.destroy();
      // Refused as a bad request (BadDigest, or another service's word for
      // it): the files folder's copy is read again to say which side failed.
      if (error instanceof BucketError && error.status === 400) {
        const again = await hashSource(content);
        if (again !== content.sha256) return sourceChanged(content);
      }
      throw error;
    }
    if (h.bytes() !== content.bytes || h.hex() !== content.sha256) {
      // A service that didn't check: what arrived isn't the content.
      await client.remove(key).catch(() => undefined);
      return sourceChanged(content);
    }
    const after = await client.head(key, signal);
    if (
      after?.size !== content.bytes ||
      (after.sha256 !== undefined && after.sha256 !== content.sha256)
    ) {
      // Never left to read as "occupied" next time.
      await client.remove(key).catch(() => undefined);
      return "failed";
    }
    return record(
      content,
      "Copied to the second storage location (a bucket); the bytes sent hash to the content's SHA-256 and the bucket answered the right size.",
    );
  };

  const copyInParts = async (
    content: { organizationId: string; sha256: string; bytes: number },
    signal: AbortSignal,
    writeUntil: number,
  ): Promise<Outcome> => {
    const org = content.organizationId as never;
    const key = client.contentKey(content.organizationId, content.sha256);
    const token = randomUUID();
    let progress = await claimSecondCopyProgress(db, org, content.sha256, token, PART_CLAIM_MS);
    if (progress === null) return "busy";
    // At most 1,000 parts (what one listing of an upload's parts holds).
    const partSize = Math.max(partBytes, Math.ceil(content.bytes / 1000 / 64) * 64);
    const giveUp = async (uploadId?: string): Promise<void> => {
      await dropSecondCopyProgress(db, org, content.sha256, token);
      const ids = uploadId === undefined ? await client.uploadsAt(key).catch(() => []) : [uploadId];
      for (const id of ids) await client.abortUpload(key, id).catch(() => undefined);
    };
    // Something already at the key: as for one copy.
    const existing = await client.head(key, signal);
    if (existing !== undefined) {
      await giveUp();
      const same =
        existing.size === content.bytes &&
        (existing.sha256 ?? (await hashOf(key, signal))) === content.sha256;
      return same
        ? record(
            content,
            "Found already in the second storage location (a bucket), the same bytes.",
          )
        : "occupied";
    }
    // Taken up only when the bucket's parts are exactly those saved.
    let uploadId: string | undefined;
    let parts: { number: number; etag: string; sha256: string }[] = [];
    let from = 0;
    let hash = new ResumableSha256();
    const ids = await client.uploadsAt(key);
    if (progress.doneBytes > 0 && progress.hashState !== null && ids.length === 1) {
      const id = ids[0] ?? "";
      const listed = await client.partsOf(key, id);
      const total = listed.reduce((n, p) => n + p.size, 0);
      const wholeParts = listed.every(
        (p, i) =>
          p.number === i + 1 &&
          p.sha256 !== undefined &&
          (i === listed.length - 1 || p.size === partSize),
      );
      if (
        wholeParts &&
        total === progress.doneBytes &&
        progress.partStamp === `${String(listed.length)}:${String(total)}`
      ) {
        uploadId = id;
        parts = listed.map((p) => ({ number: p.number, etag: p.etag, sha256: p.sha256 ?? "" }));
        from = total;
        hash = new ResumableSha256({ doneBytes: from, state: progress.hashState });
      }
    }
    if (uploadId === undefined) {
      for (const id of ids) await client.abortUpload(key, id).catch(() => undefined);
      // A new upload: nothing saved of an earlier one may be taken up with it.
      if (progress.doneBytes > 0) {
        await dropSecondCopyProgress(db, org, content.sha256, token);
        progress = await claimSecondCopyProgress(db, org, content.sha256, token, PART_CLAIM_MS);
        if (progress === null) return "busy";
      }
      uploadId = await client.startUpload(key);
    }
    const opener = await options.store.openContent(org, content.sha256, content.bytes);
    if (opener === undefined) {
      await giveUp(uploadId);
      return "source_gone";
    }
    while (from < content.bytes) {
      if (now() >= writeUntil || signal.aborted) {
        // Saved again, which lets go of the claim, so the next run goes on.
        if (parts.length === 0) await giveUp(uploadId);
        else {
          await saveSecondCopyProgress(db, org, content.sha256, token, {
            doneBytes: from,
            hashState: hash.snapshot().state,
            partStamp: `${String(parts.length)}:${String(from)}`,
          });
        }
        return "partial";
      }
      const length = Math.min(partSize, content.bytes - from);
      const piece = await readAll(opener({ start: from, end: from + length - 1 }), length);
      if (piece.length !== length) {
        await giveUp(uploadId);
        return sourceChanged(content);
      }
      const pieceSha = createHash("sha256").update(piece).digest("hex");
      const number = parts.length + 1;
      let etag: string;
      try {
        etag = await client.sendPart(
          key,
          uploadId,
          number,
          streamOf(piece),
          length,
          pieceSha,
          signal,
        );
      } catch (error) {
        // What earlier parts sent stays, saved (which lets go of the claim).
        if (parts.length === 0) await giveUp(uploadId).catch(() => undefined);
        else {
          await saveSecondCopyProgress(db, org, content.sha256, token, {
            doneBytes: from,
            hashState: hash.snapshot().state,
            partStamp: `${String(parts.length)}:${String(from)}`,
          }).catch(() => undefined);
        }
        throw error;
      }
      hash.update(piece);
      parts.push({ number, etag, sha256: pieceSha });
      from += length;
      if (from < content.bytes) {
        // Saving lets go of the claim: it is taken again to go on.
        const saved = await saveSecondCopyProgress(db, org, content.sha256, token, {
          doneBytes: from,
          hashState: hash.snapshot().state,
          partStamp: `${String(parts.length)}:${String(from)}`,
        });
        const again = saved
          ? await claimSecondCopyProgress(db, org, content.sha256, token, PART_CLAIM_MS)
          : null;
        if (again === null) return "partial";
      }
    }
    if (hash.hex() !== content.sha256) {
      await giveUp(uploadId);
      return sourceChanged(content);
    }
    await client.finishUpload(key, uploadId, parts);
    await dropSecondCopyProgress(db, org, content.sha256, token);
    // Copied onto itself, the object gains a whole SHA-256 (where the
    // service keeps one), so the checks needn't download it (at most 5 GiB).
    if (content.bytes <= 5 * 1024 ** 3) await client.copyWithin(key, key).catch(() => undefined);
    const after = await client.head(key, signal);
    if (
      after?.size !== content.bytes ||
      (after.sha256 !== undefined && after.sha256 !== content.sha256)
    ) {
      await client.remove(key).catch(() => undefined);
      return "failed";
    }
    return record(
      content,
      "Copied to the second storage location (a bucket) in parts across runs, each part with its own SHA-256; the bytes sent hash to the content's SHA-256.",
    );
  };

  let after: Awaited<ReturnType<typeof contentsNeedingSecondCopy>>[number] | undefined;
  try {
    outer: for (;;) {
      if (overTime()) break;
      const batch = await contentsNeedingSecondCopy(db, BATCH, {
        timeoutMs: timeoutMs(),
        ...(after === undefined ? {} : { after }),
      });
      if (batch.length === 0) break;
      for (const content of batch) {
        if (overTime()) break outer;
        after = content;
        const stop = new AbortController();
        const onAbort = () => {
          stop.abort();
        };
        options.signal?.addEventListener("abort", onAbort, { once: true });
        const started = now();
        watch.timedOut = false;
        const timer = setTimeout(() => {
          watch.timedOut = true;
          stop.abort();
        }, options.maxCopyMs);
        let outcome: Outcome;
        try {
          outcome = await (content.bytes >= multipartFrom
            ? copyInParts(content, stop.signal, started + options.maxCopyMs / 3)
            : copyOne(content, stop.signal));
        } catch (error) {
          outcome = error instanceof BucketError && error.code === "stalled" ? "stalled" : "failed";
        } finally {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", onAbort);
        }
        if (outcome === "copied") {
          totals.copied++;
          continue;
        }
        if (outcome === "not_held" || outcome === "busy") continue;
        if (outcome === "partial") break outer;
        totals.failed++;
        if (ranOver() && !stopped() && (outcome === "stalled" || outcome === "failed")) {
          // The smallest go first, so only this one and larger ones wait.
          report("second location: a file too large to copy within a run", "second_copy_slow");
          break outer;
        }
        if (stopped()) break outer;
        switch (outcome) {
          case "source_gone":
            continue;
          case "source_changed":
            report(`fixity: copy changed: ${content.organizationId}`, "fixity_mismatch");
            continue;
          case "occupied":
            report(
              "second location: another file is where a copy belongs; it is left as it is",
              "second_copy_occupied",
            );
            continue;
          case "stalled":
            report("second location: the bucket stopped answering", "second_copy_stalled");
            break outer;
          case "failed":
            report(
              "second location: a copy couldn't be written to the bucket",
              "second_copy_write",
            );
            break outer;
        }
      }
      if (batch.length < BATCH) break;
    }
  } catch (error) {
    if (!isTimeout(error)) throw error;
  }

  // Temporary keys a killed repair left (hours old).
  if (!stopped() && !overTime()) {
    try {
      const keys = (await client.list(100)).filter((k) =>
        new RegExp(`^${INCOMING_PREFIX.replace(".", "\\.")}[0-9a-f]{32}$`).test(k),
      );
      for (const k of keys) {
        const info = await client.head(k);
        if (info !== undefined && now() - info.modifiedMs > STALE_INCOMING_MS) {
          await client.remove(k);
        }
      }
    } catch {
      // Next time.
    }
  }
  return totals;
}
