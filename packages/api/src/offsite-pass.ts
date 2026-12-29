/**
 * Off-site copies (S-594, D-781): the background job's pass that sends each
 * organization's files, and its finished bags when asked, to the
 * S3-compatible storage its system manager set up (Settings › Off-site
 * copies). In the background job only, never inside a request; loaded only
 * then (S-188). The requests are the second location's (second-bucket.ts:
 * signed here, no SDK, no redirect followed), to public addresses only
 * unless the operator allows others.
 *
 * **One copy.** A file under `MULTIPART_FROM_BYTES` goes in one request with
 * its SHA-256 for the storage to check; the bytes sent are hashed too, and
 * the storage is then asked what it holds. A larger one goes in parts, each
 * with its own SHA-256, across runs: `offsite_copies` keeps how far it got,
 * and it is taken up only when the parts the storage lists are exactly
 * those. A copy counts only when every byte read hashes to the file (a bag
 * has no hash beforehand: the bytes read give it) and the storage answers
 * the right size and, where it keeps one, the right SHA-256.
 *
 * **Nothing is overwritten or deleted by itself.** The same bytes found at a
 * key are recorded as the copy; other bytes there are left and said. A
 * record withdrawn or a file removed here changes nothing off-site: its copy
 * goes only when a person asks (`removal_asked_at`).
 *
 * **The mark** `.oculus-offsite` names the organization and the install, so
 * two never fill one folder. An unmarked folder is filled only while empty.
 *
 * **Looking again.** A copy not asked about for 90 days is asked for its
 * size and SHA-256 (never downloaded); one that is gone is sent again.
 */
import { createHash, randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import type { Database, SecretKeyring } from "@oculus/db";
import type { OffsiteConnection, OffsiteItem } from "@oculus/db/on-demand";
import type { FileStore } from "@oculus/service";
import { ResumableSha256 } from "./fixity-sha256.js";
import {
  BucketClient,
  BucketError,
  MULTIPART_FROM_BYTES,
  PART_BYTES,
  parseBucket,
  streamOf,
  type BucketClientOptions,
} from "./second-bucket.js";

type Env = Readonly<Record<string, string | undefined>>;

/** `on`: storage on a private network (or, over plain HTTP, on this machine) may be used too. */
export const OFFSITE_PRIVATE_ENV = "OCULUS_OFFSITE_PRIVATE";
/** The object naming whose folder it is. */
export const OFFSITE_MARKER = ".oculus-offsite";
/** How long one pass may spend starting copies in a cron run. */
export const OFFSITE_PASS_MS = 10_000;
/** On a server that stays up. */
export const OFFSITE_PASS_ALWAYS_ON_MS = 5_000;
/** The longest a copy may run past the pass's time in a cron run. */
export const OFFSITE_OVERRUN_MS = 20_000;
/** The longest one copy may take on a server that stays up. */
const ALWAYS_ON_COPY_MS = 15 * 60_000;
const BATCH = 100;
/** Copies asked about again in one pass. */
const CHECKS = 20;

export type OffsiteProblem =
  | "bad_address"
  | "not_https"
  | "bad_region"
  | "bad_keys"
  | "secret_unreadable"
  | "private_address"
  | "unreachable"
  | "stalled"
  | "refused"
  | "missing"
  | "unusable"
  | "other_organization"
  | "other_install"
  | "not_empty"
  | "mark_lost";

/** What the Problems list says (never an address or a key). */
export const OFFSITE_WORDS: Readonly<Record<OffsiteProblem, string>> = {
  bad_address: "its address isn't a bucket's",
  not_https: "its address must start with https://",
  bad_region: "its region is wrong",
  bad_keys: "its access key isn't one",
  secret_unreadable: "its secret opens with none of the server's keys; paste it again",
  private_address: "its address is on a private network, which this server doesn't allow",
  unreachable: "the storage couldn't be reached",
  stalled: "the storage stopped answering",
  refused: "the storage refused the access key",
  missing: "there is no bucket at that address",
  unusable: "the storage answered in a way Oculus doesn't understand",
  other_organization: "the storage is marked as another organization's",
  other_install: "the storage is marked as another Oculus install's",
  not_empty: "the storage holds other files; Oculus only fills an empty folder",
  mark_lost: "the storage no longer holds Oculus's mark",
};

const PARSE_PROBLEMS: Readonly<Record<string, OffsiteProblem>> = {
  bucket_bad_address: "bad_address",
  bucket_not_https: "not_https",
  bucket_bad_region: "bad_region",
  bucket_no_keys: "bad_keys",
};

export function offsitePrivateAllowed(env: Env): boolean {
  return (env[OFFSITE_PRIVATE_ENV] ?? "").trim() === "on";
}

/** What is wrong with an address, region and key as typed; undefined when nothing is (no request made). */
export function offsiteAddressProblem(
  given: { address: string; region: string; keyId: string; secret?: string | undefined },
  env: Env,
): OffsiteProblem | undefined {
  const parsed = parseBucket({ ...given, secret: given.secret ?? "a-secret-kept-already" });
  if (parsed.state === "problem") return PARSE_PROBLEMS[parsed.problem] ?? "bad_address";
  // Plain HTTP is this machine's only, and that is a private address.
  if (parsed.settings.protocol === "http:" && !offsitePrivateAllowed(env)) return "not_https";
  return undefined;
}

function problemOf(error: unknown): OffsiteProblem {
  if (!(error instanceof BucketError)) return "unusable";
  switch (error.code) {
    case "private":
      return "private_address";
    case "wrong_region":
      return "bad_region";
    case "unreachable":
    case "stalled":
    case "refused":
    case "missing":
      return error.code;
    case "status":
    case "bad_answer":
      return "unusable";
  }
}

export type OffsitePlace =
  | {
      readonly state: "ready";
      readonly client: BucketClient;
      readonly marked: boolean;
      /** The mark was written over another install's, as a person asked. */
      readonly took: boolean;
    }
  | { readonly state: "problem"; readonly problem: OffsiteProblem };

/**
 * The organization's storage as set up, asked: reachable, the key accepted,
 * and its own. `claim` marks an empty folder (the pass only; the "Check"
 * button looks and changes nothing).
 */
export async function openOffsite(
  connection: OffsiteConnection,
  options: {
    readonly keyring: SecretKeyring;
    readonly env: Env;
    readonly installId: string;
    readonly hasCopies: boolean;
    readonly claim?: boolean;
    readonly client?: BucketClientOptions | undefined;
  },
): Promise<OffsitePlace> {
  const problem = (p: OffsiteProblem): OffsitePlace => ({ state: "problem", problem: p });
  const { offsiteSecretContext, openSecret } = await import("@oculus/db/on-demand");
  const secret = openSecret(
    options.keyring,
    connection.secretSealed,
    offsiteSecretContext(connection.organizationId),
  );
  if (secret === undefined) return problem("secret_unreadable");
  const given = {
    address: connection.address,
    region: connection.region,
    keyId: connection.keyId,
    secret: secret.toString("utf8"),
  };
  secret.fill(0);
  const bad = offsiteAddressProblem(given, options.env);
  if (bad !== undefined) return problem(bad);
  const parsed = parseBucket(given);
  if (parsed.state !== "set") return problem("bad_address");
  const client = new BucketClient(parsed.settings, {
    ...options.client,
    publicOnly: !offsitePrivateAllowed(options.env),
  });
  const mark = async (took: boolean): Promise<OffsitePlace> => {
    await client.putSmall(
      OFFSITE_MARKER,
      Buffer.from(
        `${JSON.stringify({ organization: connection.organizationId, install: options.installId })}\n`,
      ),
    );
    return { state: "ready", client, marked: true, took };
  };
  try {
    const text = await client.getSmall(OFFSITE_MARKER);
    if (text !== undefined) {
      let found: { organization?: unknown; install?: unknown } | null;
      try {
        found = JSON.parse(text) as typeof found;
      } catch {
        return problem("unusable");
      }
      if (found?.organization !== connection.organizationId) return problem("other_organization");
      if (found.install !== options.installId) {
        if (connection.takeOver && options.claim === true) return await mark(true);
        return problem("other_install");
      }
      return { state: "ready", client, marked: true, took: connection.takeOver };
    }
    if (options.hasCopies) return problem("mark_lost");
    if ((await client.list(2)).length > 0) return problem("not_empty");
    if (options.claim === true) return await mark(connection.takeOver);
    return { state: "ready", client, marked: false, took: false };
  } catch (error) {
    return problem(problemOf(error));
  }
}

export interface OffsitePassOptions {
  readonly db: Database;
  readonly store: FileStore;
  readonly keyring: SecretKeyring;
  readonly env: Env;
  readonly installId: string | undefined;
  /** The folder finished bags are in; undefined when there is none. */
  readonly bagDir: () => string | undefined;
  readonly signal?: AbortSignal;
  readonly budgetMs?: number;
  /** The longest one copy may take (by default the pass's time and `OFFSITE_OVERRUN_MS` in a cron run). */
  readonly maxCopyMs?: number;
  readonly report?: (problem: {
    readonly source: "check";
    readonly place: string;
    readonly errorName: string;
    readonly errorCode: string;
  }) => void;
  /** Tests only. */
  readonly now?: () => number;
  readonly client?: BucketClientOptions;
  readonly multipartFromBytes?: number;
  readonly partBytes?: number;
}

export interface OffsitePassResult {
  readonly copied: number;
  readonly removed: number;
  readonly checked: number;
  readonly failed: number;
}

/** Why one object wasn't sent; kept with it, and shown in words. */
type Failure = "source_gone" | "source_changed" | "occupied" | "not_right" | "too_large";
type Outcome = "copied" | "busy" | "partial" | "not_held" | Failure;

/** Reads the object's bytes from this server, from `start` to `end` (both included). */
type Opener = (slice: { readonly start: number; readonly end: number }) => Readable;

async function readAll(stream: Readable, length: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > length) break;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** One pass: each organization in turn, the one looked at longest ago first. */
export async function copyOffsite(options: OffsitePassOptions): Promise<OffsitePassResult> {
  const { db, installId } = options;
  const totals = { copied: 0, removed: 0, checked: 0, failed: 0 };
  if (installId === undefined) return totals;
  const store = await import("@oculus/db/on-demand");
  const organizations = await store.offsiteOrganizations(db);
  if (organizations.length === 0) return totals;
  const now = options.now ?? Date.now;
  const budget = Math.max(0, options.budgetMs ?? OFFSITE_PASS_MS);
  const deadline = now() + budget;
  const maxCopyMs =
    options.maxCopyMs ??
    (options.budgetMs === undefined ? budget + OFFSITE_OVERRUN_MS : ALWAYS_ON_COPY_MS);
  const stopped = (): boolean => options.signal?.aborted === true;
  const overTime = (): boolean => stopped() || now() >= deadline;
  const timeLeft = (): number => Math.max(1, deadline - now());

  for (const connection of organizations) {
    if (overTime()) break;
    const report = (words: string, code: string): void => {
      options.report?.({
        source: "check",
        place: `off-site copies: ${words}: ${connection.organizationId}`,
        errorName: "failed",
        errorCode: `offsite_${code}`,
      });
    };
    const place = await openOffsite(connection, {
      keyring: options.keyring,
      env: options.env,
      installId,
      hasCopies: await store.anyOffsiteCopies(db, connection),
      claim: true,
      client: options.client,
    });
    if (place.state === "problem") {
      await store.saveOffsiteState(db, connection.organizationId, place.problem);
      report(OFFSITE_WORDS[place.problem], place.problem);
      continue;
    }
    if (place.took) {
      await store.clearOffsiteTakeOver(db, connection.organizationId, connection.targetId);
    }
    let problem: OffsiteProblem | null = null;
    try {
      await removeAsked(connection, place.client);
      await sendWaiting(connection, place.client, report);
      await lookAgain(connection, place.client, report);
    } catch (error) {
      // A statement out of time: the next pass goes on.
      if ((error as { code?: unknown } | null)?.code !== "57014") {
        if (!(error instanceof BucketError) && !stopped()) throw error;
        if (!stopped()) {
          problem = problemOf(error);
          report(OFFSITE_WORDS[problem], problem);
        }
      }
    }
    await store.saveOffsiteState(db, connection.organizationId, problem);
  }
  return totals;

  /** What a person asked to be deleted: marked first, only while it still may go. */
  async function removeAsked(connection: OffsiteConnection, client: BucketClient): Promise<void> {
    while (!overTime()) {
      const keys = await store.offsiteCopiesToRemove(db, connection, BATCH);
      for (const key of keys) {
        if (overTime()) return;
        if (!(await store.markOffsiteRemoved(db, connection, key))) continue;
        try {
          await client.remove(key);
        } catch (error) {
          await store.undoOffsiteRemoved(db, connection, key);
          throw error;
        }
        totals.removed++;
      }
      if (keys.length < BATCH) return;
    }
  }

  async function sendWaiting(
    connection: OffsiteConnection,
    client: BucketClient,
    report: (words: string, code: string) => void,
  ): Promise<void> {
    let after: OffsiteItem | undefined;
    while (!overTime()) {
      const batch = await store.offsiteWaiting(db, connection, BATCH, {
        timeoutMs: timeLeft(),
        ...(after === undefined ? {} : { after }),
      });
      for (const item of batch) {
        if (overTime()) return;
        after = item;
        const outcome = await sendOne(connection, client, item);
        if (outcome === "copied") totals.copied++;
        // A part sent and kept: this run's time for copies is spent.
        else if (outcome === "partial") return;
        else if (outcome !== "busy" && outcome !== "not_held") {
          totals.failed++;
          report(FAILURE_WORDS[outcome], outcome);
          // The smallest go first, so only this one and larger ones wait.
          if (outcome === "too_large") return;
        }
      }
      // Bags come in a batch of their own; files follow.
      if (batch.length === 0 || (batch.length < BATCH && batch[0]?.kind === "file")) return;
    }
  }

  /** Claims, sends and records one object. A storage that fails altogether is thrown. */
  async function sendOne(
    connection: OffsiteConnection,
    client: BucketClient,
    item: OffsiteItem,
  ): Promise<Outcome> {
    const token = randomUUID();
    const progress = await store.claimOffsiteCopy(db, connection, item, token);
    if (progress === null) return "busy";
    const stop = new AbortController();
    const onAbort = (): void => {
      stop.abort();
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    if (stopped()) onAbort();
    const watch: { ranOver: boolean } = { ranOver: false };
    const timer = setTimeout(() => {
      watch.ranOver = true;
      stop.abort();
    }, maxCopyMs);
    try {
      const done = await transfer(connection, client, item, token, progress, stop.signal);
      if (done === "partial" || done === "copied") return done;
      if (done === "not_held") {
        await store.dropOffsiteClaim(db, connection, item.key, token);
        return done;
      }
      await store.failOffsiteCopy(db, connection, item.key, token, done);
      return done;
    } catch (error) {
      if (watch.ranOver) {
        await store.failOffsiteCopy(db, connection, item.key, token, "too_large", true);
        return "too_large";
      }
      const code = error instanceof BucketError ? problemOf(error) : "failed";
      // What was sent of a large one is kept for the next try.
      await store.failOffsiteCopy(db, connection, item.key, token, code, true);
      throw error;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    }
  }

  /** The object's bytes here; undefined when there are none of its size. */
  async function source(
    connection: OffsiteConnection,
    item: OffsiteItem,
  ): Promise<{ readonly read: Opener; readonly close: () => Promise<void> } | undefined> {
    if (item.sha256 !== null) {
      const opener = await options.store.openContent(
        connection.organizationId,
        item.sha256,
        item.bytes,
      );
      if (opener === undefined) return undefined;
      return { read: (slice) => opener(slice), close: () => Promise.resolve() };
    }
    const dir = options.bagDir();
    // The name is one the database checked; the file is opened without following a link.
    if (dir === undefined || !/^oculus-bag-[0-9A-Za-z-]+$/.test(item.bagName ?? "")) {
      return undefined;
    }
    const handle = await open(
      join(dir, `${item.bagName ?? ""}.tar`),
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
    ).catch(() => undefined);
    if (handle === undefined) return undefined;
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== item.bytes) {
      await handle.close();
      return undefined;
    }
    return {
      read: (slice) => handle.createReadStream({ ...slice, autoClose: false }),
      close: () => handle.close(),
    };
  }

  /** The object's SHA-256 as this server holds it now; stops with the copy's time (S-1883). */
  async function hashHere(read: Opener, bytes: number, signal: AbortSignal): Promise<string> {
    const h = createHash("sha256");
    for await (const chunk of read({ start: 0, end: bytes - 1 }) as AsyncIterable<Buffer>) {
      signal.throwIfAborted();
      h.update(chunk);
    }
    return h.digest("hex");
  }

  /** A file here that reads as something else: its failed fixity check (D-544). */
  async function changedHere(
    connection: OffsiteConnection,
    item: OffsiteItem,
    found: string | null,
  ): Promise<Outcome> {
    if (item.sha256 !== null) {
      const org = connection.organizationId;
      if (!(await store.contentStillStored(db, org, item.sha256))) return "not_held";
      await store.saveFixityCheck(db, org, item.sha256, "mismatch", {
        sha256: found,
        bytes: item.bytes,
      });
    }
    return "source_changed";
  }

  async function transfer(
    connection: OffsiteConnection,
    client: BucketClient,
    item: OffsiteItem,
    token: string,
    progress: { doneBytes: number; hashState: string | null; parts: number },
    signal: AbortSignal,
  ): Promise<Outcome> {
    const org = connection.organizationId;
    if (item.sha256 !== null && !(await store.contentStillStored(db, org, item.sha256))) {
      return "not_held";
    }
    const from = await source(connection, item);
    if (from === undefined) return "source_gone";
    try {
      const finish = async (sha256: string, note: string): Promise<Outcome> =>
        (await store.finishOffsiteCopy(db, connection, item, token, sha256, note))
          ? "copied"
          : "busy";
      const where = `the organization's off-site storage (${client.settings.host})`;
      // Something already at the key: the copy when it is the same bytes, else left alone.
      const there = await client.head(item.key, signal);
      if (there !== undefined) {
        // Another size is another file: nothing is read to know it.
        if (there.size !== item.bytes) return "occupied";
        const sha256 = item.sha256 ?? (await hashHere(from.read, item.bytes, signal));
        const kept = there.sha256 ?? (await hashThere(client, item.key, signal));
        return kept === sha256
          ? await finish(sha256, `Found already in ${where}, the same bytes.`)
          : "occupied";
      }
      const large = item.bytes >= (options.multipartFromBytes ?? MULTIPART_FROM_BYTES);
      const sent = large
        ? await inParts(connection, client, item, token, progress, from.read, signal)
        : await inOne(connection, client, item, from.read, signal);
      if (typeof sent === "string") return sent;
      // What the storage says it holds, before it counts.
      const after = await client.head(item.key, signal);
      if (
        after?.size !== item.bytes ||
        (after.sha256 !== undefined && after.sha256 !== sent.sha256)
      ) {
        // Just written by this run: never left to read as "occupied".
        await client.remove(item.key).catch(() => undefined);
        return "not_right";
      }
      const proof =
        after.sha256 === undefined
          ? "the storage answered the right size"
          : "the storage answered the same SHA-256";
      return await finish(
        sent.sha256,
        `Copied to ${where}; the bytes sent hash to the file's SHA-256 and ${proof}.`,
      );
    } finally {
      await from.close();
    }
  }

  async function hashThere(client: BucketClient, key: string, signal: AbortSignal) {
    const h = createHash("sha256");
    for await (const chunk of (await client.read(key, { signal })) as AsyncIterable<Buffer>) {
      h.update(chunk);
    }
    return h.digest("hex");
  }

  async function inOne(
    connection: OffsiteConnection,
    client: BucketClient,
    item: OffsiteItem,
    read: Opener,
    signal: AbortSignal,
  ): Promise<{ sha256: string } | Outcome> {
    const sha256 = item.sha256 ?? (await hashHere(read, item.bytes, signal));
    const h = createHash("sha256");
    let size = 0;
    const counted = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        h.update(chunk);
        size += chunk.length;
        done(null, chunk);
      },
    });
    const stream = read({ start: 0, end: item.bytes - 1 });
    // A read error ends the request at once, not after the stall time.
    stream.on("error", (error) => counted.destroy(error));
    try {
      await client.put(item.key, stream.pipe(counted), item.bytes, sha256, signal);
    } catch (error) {
      stream.destroy();
      // Refused as a bad request (a digest that doesn't match): read again
      // to say which side failed.
      if (error instanceof BucketError && error.status === 400) {
        const again = await hashHere(read, item.bytes, signal).catch(() => null);
        signal.throwIfAborted();
        if (again !== sha256) return changedHere(connection, item, again);
      }
      throw error;
    }
    const sent = h.digest("hex");
    if (size !== item.bytes || sent !== sha256) {
      await client.remove(item.key).catch(() => undefined);
      return changedHere(connection, item, sent);
    }
    return { sha256 };
  }

  async function inParts(
    connection: OffsiteConnection,
    client: BucketClient,
    item: OffsiteItem,
    token: string,
    progress: { doneBytes: number; hashState: string | null; parts: number },
    read: Opener,
    signal: AbortSignal,
  ): Promise<{ sha256: string } | Outcome> {
    const { key } = item;
    const least = Math.max(64, Math.floor((options.partBytes ?? PART_BYTES) / 64) * 64);
    // At most 1,000 parts (what one listing of an upload's parts holds).
    const partSize = Math.max(least, Math.ceil(item.bytes / 1000 / 64) * 64);
    let uploadId: string | undefined;
    let parts: { number: number; etag: string; sha256: string }[] = [];
    let done = 0;
    let hash = new ResumableSha256();
    const ids = await client.uploadsAt(key);
    const [only] = ids;
    if (progress.hashState !== null && only !== undefined && ids.length === 1) {
      const listed = await client.partsOf(key, only);
      const asSaved =
        listed.length === progress.parts &&
        listed.reduce((n, p) => n + p.size, 0) === progress.doneBytes &&
        listed.every((p, i) => p.number === i + 1 && p.sha256 !== undefined && p.size === partSize);
      if (asSaved) {
        uploadId = only;
        parts = listed.map((p) => ({ number: p.number, etag: p.etag, sha256: p.sha256 ?? "" }));
        done = progress.doneBytes;
        hash = new ResumableSha256({ doneBytes: done, state: progress.hashState });
      }
    }
    const save = (hold: boolean): Promise<boolean> =>
      store.saveOffsiteProgress(
        db,
        connection,
        key,
        token,
        done === 0
          ? { doneBytes: 0, hashState: null, parts: 0 }
          : { doneBytes: done, hashState: hash.snapshot().state, parts: parts.length },
        hold,
      );
    if (uploadId === undefined) {
      for (const id of ids) await client.abortUpload(key, id);
      // Nothing saved of an earlier upload may be taken up with this one.
      if (!(await save(true))) return "busy";
      uploadId = await client.startUpload(key);
    }
    while (done < item.bytes) {
      // Out of time between parts: the next run goes on from here.
      if (overTime() && parts.length > 0) return (await save(false)) ? "partial" : "busy";
      const length = Math.min(partSize, item.bytes - done);
      const piece = await readAll(read({ start: done, end: done + length - 1 }), length);
      if (piece.length !== length) {
        await client.abortUpload(key, uploadId);
        return changedHere(connection, item, null);
      }
      const pieceSha = createHash("sha256").update(piece).digest("hex");
      const number = parts.length + 1;
      const etag = await client.sendPart(
        key,
        uploadId,
        number,
        streamOf(piece),
        length,
        pieceSha,
        signal,
      );
      hash.update(piece);
      parts.push({ number, etag, sha256: pieceSha });
      done += length;
      if (done < item.bytes && !(await save(true))) return "busy";
    }
    const sha256 = hash.hex();
    if (item.sha256 !== null && sha256 !== item.sha256) {
      await client.abortUpload(key, uploadId);
      return changedHere(connection, item, sha256);
    }
    await client.finishUpload(key, uploadId, parts);
    // Copied onto itself, the object gains a whole SHA-256 where the
    // storage keeps one, so later looks needn't download it (at most 5 GiB).
    if (item.bytes <= 5 * 1024 ** 3) await client.copyWithin(key, key).catch(() => undefined);
    return { sha256 };
  }

  /** Copies not asked about for 90 days: their size and SHA-256, never their bytes. */
  async function lookAgain(
    connection: OffsiteConnection,
    client: BucketClient,
    report: (words: string, code: string) => void,
  ): Promise<void> {
    if (overTime()) return;
    for (const copy of await store.offsiteCopiesToCheck(db, connection, CHECKS)) {
      if (overTime()) return;
      const there = await client.head(copy.key);
      const failure =
        there === undefined
          ? "missing"
          : there.size !== copy.bytes ||
              (there.sha256 !== undefined && there.sha256 !== copy.sha256)
            ? "changed"
            : null;
      await store.saveOffsiteCheck(db, connection, copy.key, failure);
      totals.checked++;
      if (failure === null) continue;
      totals.failed++;
      report(
        failure === "missing"
          ? "a copy is gone from the storage; it is sent again"
          : "a copy in the storage isn't what was sent",
        `copy_${failure}`,
      );
    }
  }
}

const FAILURE_WORDS: Readonly<Record<Failure, string>> = {
  source_gone: "a file isn't here to be copied",
  source_changed: "a file here isn't what was uploaded, so it wasn't sent",
  occupied: "another file is where a copy belongs; it is left as it is",
  not_right: "a copy didn't arrive as it was sent; it is tried again",
  too_large: "a file is too large to copy within a run",
};
