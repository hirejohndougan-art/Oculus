/**
 * S-542b1 (D-630): an S3-compatible storage bucket as the second storage
 * location, reached over HTTPS without the host mounting it (shared hosting
 * can't mount one). The folder (`OCULUS_SECOND_COPY_DIR`, second-location.ts)
 * stays the other way; the two are never set together.
 *
 * **Settings**, in the server's environment only (never typed into the
 * browser, never shown to it, never logged):
 * - `OCULUS_SECOND_COPY_BUCKET`: the bucket's address. With a path, the
 *   first part is the bucket and the rest a prefix inside it
 *   (`https://s3.us-east-1.amazonaws.com/my-bucket/oculus`, the "path style"
 *   every S3-compatible service answers); with none, the host is the
 *   bucket's own (`https://my-bucket.s3.us-east-1.amazonaws.com`). HTTPS
 *   only; plain HTTP only to this machine (a local test service).
 * - `OCULUS_SECOND_COPY_BUCKET_REGION` (default `us-east-1`; Cloudflare R2
 *   uses `auto`).
 * - `OCULUS_SECOND_COPY_BUCKET_KEY_ID` and `OCULUS_SECOND_COPY_BUCKET_SECRET`:
 *   an access key that may read, write, list and delete in that bucket (or
 *   prefix) only.
 *
 * **Requests** are signed with AWS Signature Version 4 (written here with
 * node:crypto; no SDK, so nothing is added to what the server loads at
 * start) and sent with node:https, whose parser is native code (Node's own
 * fetch loads WebAssembly, which shared hosting's memory limit refuses,
 * S-179). Bodies are streamed, never held whole. A content is written with
 * its SHA-256 as `x-amz-checksum-sha256`, so a service that checks it
 * refuses bytes that aren't the content; and `HEAD` asks for it back
 * (`x-amz-checksum-mode: ENABLED`), D-544's "checked by the provider's
 * checksum where offered". Contents of `MULTIPART_FROM_BYTES` or more go up
 * in parts (S3's multipart upload), so a large file can be sent across
 * runs.
 *
 * **The mark.** As for the folder: the object `.oculus-second-copy` names
 * the install (the files folder's ID), written the first time Oculus copies
 * into an empty bucket (or prefix). A bucket marked for another install is
 * refused, one holding other objects and no mark is refused, and one with
 * no mark while copies are recorded there is refused (the bucket or prefix
 * changed, or it was emptied: never filled again without a person).
 *
 * **Time.** Every request has a deadline (`BUCKET_REQUEST_MS` by default,
 * longer for a body), and a stall (no bytes moving) ends it; nothing waits
 * on the network for ever.
 *
 * Layout: the files folder's own (`<organization>/sha256/<xx>/<sha256>`,
 * file-store.ts), under the prefix, so the bucket can be copied back into a
 * files folder as it is.
 */
import { createHash, createHmac } from "node:crypto";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable, Transform } from "node:stream";
import { publicAddress, publicLookup } from "./update-github.js";

type Env = Readonly<Record<string, string | undefined>>;

export const SECOND_COPY_BUCKET_ENV = "OCULUS_SECOND_COPY_BUCKET";
export const SECOND_COPY_BUCKET_REGION_ENV = "OCULUS_SECOND_COPY_BUCKET_REGION";
export const SECOND_COPY_BUCKET_KEY_ID_ENV = "OCULUS_SECOND_COPY_BUCKET_KEY_ID";
export const SECOND_COPY_BUCKET_SECRET_ENV = "OCULUS_SECOND_COPY_BUCKET_SECRET";
/** The folder's setting: never set together with the bucket. */
const SECOND_COPY_DIR_ENV = "OCULUS_SECOND_COPY_DIR";
/** The object naming the install the bucket (or prefix) belongs to. */
export const BUCKET_MARKER = ".oculus-second-copy";
/** A request with no body may take this long in all. */
export const BUCKET_REQUEST_MS = 15_000;
/** No bytes moving for this long ends a request. */
export const BUCKET_STALL_MS = 30_000;
/** Contents this large or larger go up in parts (one part's size: a single PUT stays short on a slow uplink). */
export const MULTIPART_FROM_BYTES = 16 * 1024 * 1024;
/** Each part but the last (S3's smallest is 5 MiB; its most parts 10,000). */
export const PART_BYTES = 16 * 1024 * 1024;
/** The largest answer body read whole (lists, errors, the mark). */
const MAX_SMALL_BODY = 1024 * 1024;

const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const ORGANIZATION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** S3's bucket names (and the looser ones older services allow), never a path. */
const BUCKET_NAME = /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z0-9-]{1,32}$/;
const KEY_ID = /^[A-Za-z0-9._-]{8,128}$/;
const PREFIX_PART = /^[A-Za-z0-9._-]{1,100}$/;

export type BucketProblem =
  | "bucket_both_set"
  | "bucket_bad_address"
  | "bucket_not_https"
  | "bucket_no_keys"
  | "bucket_bad_region"
  | "bucket_unreachable"
  | "bucket_refused"
  | "bucket_missing"
  | "bucket_shared"
  | "bucket_not_ours"
  | "bucket_lost"
  | "bucket_stalled"
  | "bucket_unusable";

/** Where and how to reach the bucket (the secret included: never logged or sent on). */
export interface BucketSettings {
  readonly protocol: "https:" | "http:";
  readonly host: string;
  readonly port: number | undefined;
  /** The bucket's name, first in every path (path style). */
  readonly bucket: string;
  /** Inside the bucket, with a trailing slash ("" for the whole bucket). */
  readonly prefix: string;
  readonly region: string;
  readonly keyId: string;
  readonly secret: string;
}

export type BucketSettingsResult =
  | { readonly state: "not_set" }
  | { readonly state: "problem"; readonly problem: BucketProblem }
  | { readonly state: "set"; readonly settings: BucketSettings };

function loopback(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "");
  return bare === "localhost" || bare === "::1" || (isIP(bare) === 4 && bare.startsWith("127."));
}

/** The bucket's settings as given (no request made). */
export function bucketSettings(env: Env): BucketSettingsResult {
  const given = env[SECOND_COPY_BUCKET_ENV]?.trim() ?? "";
  if (given === "") return { state: "not_set" };
  if ((env[SECOND_COPY_DIR_ENV]?.trim() ?? "") !== "") {
    return { state: "problem", problem: "bucket_both_set" };
  }
  return parseBucket({
    address: given,
    region: env[SECOND_COPY_BUCKET_REGION_ENV]?.trim() ?? "",
    keyId: env[SECOND_COPY_BUCKET_KEY_ID_ENV]?.trim() ?? "",
    secret: env[SECOND_COPY_BUCKET_SECRET_ENV]?.trim() ?? "",
  });
}

/** A bucket's address, region (`us-east-1` when empty) and keys, checked (no request made). */
export function parseBucket(given: {
  readonly address: string;
  readonly region: string;
  readonly keyId: string;
  readonly secret: string;
}): Exclude<BucketSettingsResult, { readonly state: "not_set" }> {
  const problem = (p: BucketProblem) => ({ state: "problem" as const, problem: p });
  let url: URL;
  try {
    url = new URL(given.address);
  } catch {
    return problem("bucket_bad_address");
  }
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") {
    return problem("bucket_bad_address");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return problem("bucket_bad_address");
  if (url.protocol === "http:" && !loopback(url.hostname)) return problem("bucket_not_https");
  // Path style only (the bucket first in the path), which every
  // S3-compatible service answers: copies within the bucket name it so.
  let parts: string[];
  try {
    parts = url.pathname
      .split("/")
      .filter((p) => p !== "")
      .map((p) => decodeURIComponent(p));
  } catch {
    return problem("bucket_bad_address");
  }
  const bucket = parts.shift();
  if (bucket === undefined || !BUCKET_NAME.test(bucket) || bucket.includes("..")) {
    return problem("bucket_bad_address");
  }
  const prefixParts = parts;
  if (prefixParts.some((p) => !PREFIX_PART.test(p) || p === "." || p === "..")) {
    return problem("bucket_bad_address");
  }
  const region = given.region || "us-east-1";
  if (!REGION.test(region)) return problem("bucket_bad_region");
  const { keyId, secret } = given;
  if (!KEY_ID.test(keyId) || secret.length < 8 || secret.length > 256 || /\s/.test(secret)) {
    return problem("bucket_no_keys");
  }
  return {
    state: "set",
    settings: {
      protocol: url.protocol,
      host: url.hostname,
      port: url.port === "" ? undefined : Number(url.port),
      bucket,
      prefix: prefixParts.length === 0 ? "" : `${prefixParts.join("/")}/`,
      region,
      keyId,
      secret,
    },
  };
}

// ---------------------------------------------------------------- signing

const sha256Hex = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("hex");
const hmac = (key: Buffer | string, data: string): Buffer =>
  createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding as SigV4 wants it ("/" kept in paths when `keepSlash`). */
export function uriEncode(text: string, keepSlash: boolean): string {
  let out = "";
  for (const byte of Buffer.from(text, "utf8")) {
    const c = String.fromCharCode(byte);
    if (/[A-Za-z0-9\-._~]/.test(c) || (keepSlash && c === "/")) out += c;
    else out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

export interface SignInput {
  readonly method: string;
  /** The path, not yet encoded. */
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  /** Lower-case names; `host` and `x-amz-date` included by the caller. */
  readonly headers: Readonly<Record<string, string>>;
  /** The payload's SHA-256 in hex, or `UNSIGNED-PAYLOAD`. */
  readonly payloadHash: string;
  readonly region: string;
  readonly service: string;
  readonly keyId: string;
  readonly secret: string;
  /** `YYYYMMDDTHHMMSSZ`. */
  readonly amzDate: string;
}

/** The `Authorization` header of a SigV4 request (AWS's documented steps). */
export function signV4(input: SignInput): string {
  const names = Object.keys(input.headers)
    .map((n) => n.toLowerCase())
    .sort();
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers)) {
    lower[k.toLowerCase()] = v.trim().replace(/\s+/g, " ");
  }
  const canonicalQuery = Object.keys(input.query)
    .sort()
    .map((k) => `${uriEncode(k, false)}=${uriEncode(input.query[k] ?? "", false)}`)
    .join("&");
  const canonical = [
    input.method,
    uriEncode(input.path, true),
    canonicalQuery,
    names.map((n) => `${n}:${lower[n] ?? ""}\n`).join(""),
    names.join(";"),
    input.payloadHash,
  ].join("\n");
  const day = input.amzDate.slice(0, 8);
  const scope = `${day}/${input.region}/${input.service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", input.amzDate, scope, sha256Hex(canonical)].join("\n");
  const key = hmac(
    hmac(hmac(hmac(`AWS4${input.secret}`, day), input.region), input.service),
    "aws4_request",
  );
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${input.keyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
}

const amzDateOf = (ms: number): string =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

// ---------------------------------------------------------------- requests

/** A request the bucket answered with something other than success (never the secret). */
export class BucketError extends Error {
  constructor(
    readonly code:
      | "unreachable"
      | "private"
      | "stalled"
      | "refused"
      | "missing"
      | "wrong_region"
      | "status"
      | "bad_answer",
    readonly status: number | undefined,
    /** S3's own error code (`NoSuchBucket`, `AccessDenied` …), when it sent one. */
    readonly s3Code: string | undefined,
  ) {
    super(`bucket ${code}${status === undefined ? "" : ` (${String(status)})`}`);
    this.name = "BucketError";
  }
}

export interface BucketRequest {
  readonly method: "GET" | "PUT" | "HEAD" | "DELETE" | "POST";
  /** The object's key under the prefix ("" for the bucket itself). */
  readonly key: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
  /** A small body (signed) or a stream with its length (unsigned payload). */
  readonly body?: Buffer | { readonly stream: Readable; readonly length: number } | undefined;
  /** In all (default `BUCKET_REQUEST_MS`; none for a streamed body: the stall ends it). */
  readonly timeoutMs?: number | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface BucketAnswer {
  readonly status: number;
  readonly headers: IncomingMessage["headers"];
  readonly body: Readable;
}

export interface BucketClientOptions {
  /** Tests only: the clock. */
  readonly now?: () => number;
  /** Tests only: how long no bytes may move. */
  readonly stallMs?: number;
  /** Only addresses on the public internet are connected to (S-594: an address a person typed). */
  readonly publicOnly?: boolean;
}

export interface BucketObjectInfo {
  readonly size: number;
  /** The SHA-256 the service keeps for the object, in hex, when it offers one. */
  readonly sha256: string | undefined;
  /** When it was last written (milliseconds), and its ETag: together, its stamp. */
  readonly modifiedMs: number;
  readonly etag: string;
}

/** An S3-compatible bucket, reached with the settings given. */
export class BucketClient {
  private readonly now: () => number;
  private readonly stallMs: number;
  private readonly publicOnly: boolean;

  readonly settings: BucketSettings;

  constructor(settings: BucketSettings, options: BucketClientOptions = {}) {
    // The secret kept out of anything that lists or prints the settings.
    const { secret, ...shown } = settings;
    this.settings = Object.defineProperty({ ...shown }, "secret", {
      value: secret,
      enumerable: false,
    }) as BucketSettings;
    this.now = options.now ?? Date.now;
    this.stallMs = options.stallMs ?? BUCKET_STALL_MS;
    this.publicOnly = options.publicOnly === true;
  }

  /** The key of a content, as in the files folder. */
  contentKey(organizationId: string, sha256: string): string {
    if (!ORGANIZATION.test(organizationId) || !SHA256_HEX.test(sha256)) {
      throw new TypeError("bad content");
    }
    return `${organizationId}/sha256/${sha256.slice(0, 2)}/${sha256}`;
  }

  private path(key: string): string {
    const { bucket, prefix } = this.settings;
    return key === "" ? `/${bucket}/` : `/${bucket}/${prefix}${key}`;
  }

  /** Sends one signed request; the answer's body is the caller's to read or drop. */
  send(req: BucketRequest): Promise<BucketAnswer> {
    const s = this.settings;
    // An address written as an IP is never looked up, so it is checked here.
    const literal = s.host.replace(/^\[|\]$/g, "");
    if (this.publicOnly && isIP(literal) !== 0 && !publicAddress(literal)) {
      return Promise.reject(new BucketError("private", undefined, undefined));
    }
    const path = this.path(req.key);
    const query = req.query ?? {};
    const small = Buffer.isBuffer(req.body) ? req.body : undefined;
    const streamed = req.body !== undefined && !Buffer.isBuffer(req.body) ? req.body : undefined;
    const payloadHash =
      streamed !== undefined ? "UNSIGNED-PAYLOAD" : sha256Hex(small ?? Buffer.alloc(0));
    const amzDate = amzDateOf(this.now());
    const hostHeader = s.port === undefined ? s.host : `${s.host}:${String(s.port)}`;
    const headers: Record<string, string> = {
      host: hostHeader,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      ...Object.fromEntries(
        Object.entries(req.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
      ),
    };
    const length = small?.length ?? streamed?.length;
    if (length !== undefined && req.method !== "GET" && req.method !== "HEAD") {
      headers["content-length"] = String(length);
    }
    const authorization = signV4({
      method: req.method,
      path,
      query,
      headers,
      payloadHash,
      region: s.region,
      service: "s3",
      keyId: s.keyId,
      secret: s.secret,
      amzDate,
    });
    const search = Object.keys(query)
      .sort()
      .map((k) => `${uriEncode(k, false)}=${uriEncode(query[k] ?? "", false)}`)
      .join("&");
    const send = s.protocol === "https:" ? httpsRequest : httpRequest;
    return new Promise<BucketAnswer>((resolve, reject) => {
      // Until the answer's headers: a failure rejects. After: it ends the body.
      let answered: { answer: IncomingMessage; body: Transform } | undefined;
      let over = false;
      const fail = (error: BucketError) => {
        if (over) return;
        over = true;
        cleanup();
        if (answered === undefined) {
          outgoing.destroy();
          reject(error);
        } else {
          answered.answer.destroy();
          answered.body.destroy(error);
        }
      };
      const outgoing = send({
        method: req.method,
        host: s.host,
        port: s.port,
        path: `${uriEncode(path, true)}${search === "" ? "" : `?${search}`}`,
        headers: { ...headers, authorization },
        // A connection of its own; certificates checked (the default).
        agent: false,
        ...(this.publicOnly ? { lookup: publicLookup } : {}),
      });
      let stall: NodeJS.Timeout | undefined;
      const bump = () => {
        if (stall !== undefined) clearTimeout(stall);
        stall = setTimeout(() => {
          fail(new BucketError("stalled", undefined, undefined));
        }, this.stallMs);
      };
      // The answer's headers must come within the time limit (a streamed
      // body has none of its own: the stall watches it).
      let total =
        streamed === undefined || req.timeoutMs !== undefined
          ? setTimeout(() => {
              fail(new BucketError("stalled", undefined, undefined));
            }, req.timeoutMs ?? BUCKET_REQUEST_MS)
          : undefined;
      const onAbort = () => {
        fail(new BucketError("stalled", undefined, undefined));
      };
      req.signal?.addEventListener("abort", onAbort, { once: true });
      const cleanup = () => {
        if (stall !== undefined) clearTimeout(stall);
        if (total !== undefined) clearTimeout(total);
        req.signal?.removeEventListener("abort", onAbort);
      };
      // The stall watches bytes moving: a body being sent, or the answer's.
      if (streamed !== undefined) bump();
      if (req.signal?.aborted === true) onAbort();
      outgoing.on("error", (error: NodeJS.ErrnoException) => {
        const refused = error.code === "EOCULUSPRIVATEADDRESS";
        fail(new BucketError(refused ? "private" : "unreachable", undefined, undefined));
      });
      outgoing.on("response", (answer) => {
        if (over) {
          answer.destroy();
          return;
        }
        if (total !== undefined) clearTimeout(total);
        total = undefined;
        bump();
        // The caller reads the body through this, which keeps the stall timer going.
        const body = new Transform({
          transform(chunk: Buffer, _encoding, done) {
            bump();
            done(null, chunk);
          },
        });
        answered = { answer, body };
        answer.on("error", () => {
          fail(new BucketError("unreachable", undefined, undefined));
        });
        body.on("close", () => {
          over = true;
          cleanup();
          answer.destroy();
        });
        answer.pipe(body);
        resolve({ status: answer.statusCode ?? 0, headers: answer.headers, body });
      });
      if (streamed !== undefined) {
        streamed.stream.on("data", bump);
        streamed.stream.on("error", () => {
          fail(new BucketError("bad_answer", undefined, undefined));
        });
        streamed.stream.pipe(outgoing);
      } else {
        outgoing.end(small);
      }
    });
  }

  /** Reads a small answer whole (at most `MAX_SMALL_BODY`). */
  private async text(answer: BucketAnswer): Promise<string> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of answer.body as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_SMALL_BODY) {
        answer.body.destroy();
        throw new BucketError("bad_answer", answer.status, undefined);
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  /** Turns an answer that isn't success into a `BucketError` (its body read for S3's code). */
  private async failure(answer: BucketAnswer): Promise<BucketError> {
    let s3Code: string | undefined;
    if (answer.status !== 0) {
      const body = await this.text(answer).catch(() => "");
      const found = /<Code>([A-Za-z0-9.]{1,64})<\/Code>/.exec(body)?.[1];
      s3Code = found;
    } else {
      answer.body.destroy();
    }
    if (
      answer.status === 301 ||
      s3Code === "AuthorizationHeaderMalformed" ||
      s3Code === "PermanentRedirect"
    ) {
      return new BucketError("wrong_region", answer.status, s3Code);
    }
    const code =
      answer.status === 401 || answer.status === 403
        ? "refused"
        : answer.status === 404
          ? "missing"
          : "status";
    return new BucketError(code, answer.status, s3Code);
  }

  /** An object's size and kept checksum; undefined when there is none at that key. */
  async head(key: string, signal?: AbortSignal): Promise<BucketObjectInfo | undefined> {
    const answer = await this.send({
      method: "HEAD",
      key,
      headers: { "x-amz-checksum-mode": "ENABLED" },
      signal,
    });
    answer.body.resume();
    if (answer.status === 404) return undefined;
    if (answer.status !== 200) throw await this.failure(answer);
    const size = Number(answer.headers["content-length"]);
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new BucketError("bad_answer", answer.status, undefined);
    }
    const kept = answer.headers["x-amz-checksum-sha256"];
    const sha = typeof kept === "string" ? base64ToHex(kept) : undefined;
    const modified = Date.parse(answer.headers["last-modified"] ?? "");
    const etag = answer.headers.etag;
    return {
      size,
      sha256: sha,
      modifiedMs: Number.isNaN(modified) ? 0 : modified,
      etag: typeof etag === "string" ? etag.slice(0, 200) : "",
    };
  }

  /** The object's bytes (from `start`, when given), streamed. Missing: `BucketError("missing")`. */
  async read(
    key: string,
    options: { start?: number; end?: number; signal?: AbortSignal } = {},
  ): Promise<Readable> {
    const headers: Record<string, string> = {};
    const ranged = (options.start !== undefined && options.start > 0) || options.end !== undefined;
    if (ranged) {
      headers.range = `bytes=${String(options.start ?? 0)}-${options.end === undefined ? "" : String(options.end)}`;
    }
    const answer = await this.send({
      method: "GET",
      key,
      headers,
      timeoutMs: undefined,
      signal: options.signal,
      body: undefined,
    });
    // A range asked for must be answered as one (a service that ignored it sends from byte 0).
    const ok = ranged ? answer.status === 206 : answer.status === 200;
    if (!ok) throw await this.failure(answer);
    return answer.body;
  }

  /**
   * Writes a content whole from a stream of exactly `length` bytes, with
   * its SHA-256 (when known) for the service to check where it does.
   */
  async put(
    key: string,
    body: Readable,
    length: number,
    sha256: string | undefined,
    signal?: AbortSignal,
  ): Promise<void> {
    if (sha256 !== undefined && !SHA256_HEX.test(sha256)) throw new TypeError("bad checksum");
    const answer = await this.send({
      method: "PUT",
      key,
      headers: {
        ...(sha256 === undefined ? {} : { "x-amz-checksum-sha256": hexToBase64(sha256) }),
        "content-type": "application/octet-stream",
      },
      body: { stream: body, length },
      signal,
    });
    if (answer.status !== 200) throw await this.failure(answer);
    answer.body.resume();
  }

  /** Writes a small object (the mark). */
  async putSmall(key: string, body: Buffer): Promise<void> {
    const answer = await this.send({
      method: "PUT",
      key,
      headers: { "content-type": "application/json" },
      body,
    });
    if (answer.status !== 200) throw await this.failure(answer);
    answer.body.resume();
  }

  /** A small object's text (at most 1 MiB); undefined when missing. */
  async getSmall(key: string): Promise<string | undefined> {
    const answer = await this.send({ method: "GET", key });
    if (answer.status === 404) {
      answer.body.resume();
      return undefined;
    }
    if (answer.status !== 200) throw await this.failure(answer);
    return this.text(answer);
  }

  /** Removes an object; missing already is fine. */
  async remove(key: string): Promise<void> {
    const answer = await this.send({ method: "DELETE", key });
    answer.body.resume();
    if (answer.status !== 204 && answer.status !== 200 && answer.status !== 404) {
      throw await this.failure(answer);
    }
  }

  /** The first keys under the prefix (at most `max`, 1 to 1000), the prefix taken off. */
  async list(max: number): Promise<string[]> {
    const answer = await this.send({
      method: "GET",
      key: "",
      query: {
        "list-type": "2",
        "max-keys": String(Math.min(1000, Math.max(1, Math.floor(max)))),
        ...(this.settings.prefix === "" ? {} : { prefix: this.settings.prefix }),
      },
    });
    if (answer.status !== 200) throw await this.failure(answer);
    const xml = await this.text(answer);
    return [...xml.matchAll(/<Key>([^<]{1,1024})<\/Key>/g)]
      .map((m) => xmlText(m[1] ?? ""))
      .map((k) => k.slice(this.settings.prefix.length));
  }

  // ------------------------------------------------------------ multipart

  /** Begins a multipart upload; answers its ID. */
  async startUpload(key: string): Promise<string> {
    const answer = await this.send({
      method: "POST",
      key,
      query: { uploads: "" },
      headers: { "content-type": "application/octet-stream", "x-amz-checksum-algorithm": "SHA256" },
      body: Buffer.alloc(0),
    });
    if (answer.status !== 200) throw await this.failure(answer);
    const id = /<UploadId>([^<]{1,1024})<\/UploadId>/.exec(await this.text(answer))?.[1];
    if (id === undefined) throw new BucketError("bad_answer", answer.status, undefined);
    return xmlText(id);
  }

  /** Sends one part (numbered from 1) with its own SHA-256; answers its ETag. */
  async sendPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Readable,
    length: number,
    sha256: string,
    signal?: AbortSignal,
  ): Promise<string> {
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
      throw new TypeError("bad part");
    }
    const answer = await this.send({
      method: "PUT",
      key,
      query: { partNumber: String(partNumber), uploadId },
      headers: { "x-amz-checksum-sha256": hexToBase64(sha256) },
      body: { stream: body, length },
      signal,
    });
    if (answer.status !== 200) throw await this.failure(answer);
    answer.body.resume();
    const etag = answer.headers.etag;
    if (typeof etag !== "string" || etag.length > 200) {
      throw new BucketError("bad_answer", answer.status, undefined);
    }
    return etag;
  }

  /** Joins the parts sent into the object. */
  async finishUpload(
    key: string,
    uploadId: string,
    parts: readonly { readonly number: number; readonly etag: string; readonly sha256: string }[],
  ): Promise<void> {
    const xml = `<CompleteMultipartUpload>${parts
      .map(
        (p) =>
          `<Part><PartNumber>${String(p.number)}</PartNumber><ETag>${xmlEscape(p.etag)}</ETag><ChecksumSHA256>${hexToBase64(p.sha256)}</ChecksumSHA256></Part>`,
      )
      .join("")}</CompleteMultipartUpload>`;
    const answer = await this.send({
      method: "POST",
      key,
      query: { uploadId },
      headers: { "content-type": "application/xml" },
      body: Buffer.from(xml, "utf8"),
      timeoutMs: 120_000,
    });
    // S3 may answer 200 with an error in the body.
    if (answer.status !== 200) throw await this.failure(answer);
    const text = await this.text(answer);
    if (text.includes("<Error>")) {
      const code = /<Code>([A-Za-z0-9.]{1,64})<\/Code>/.exec(text)?.[1];
      throw new BucketError("status", answer.status, code);
    }
  }

  /** Multipart uploads begun at exactly this key and not finished or given up (at most 1000). */
  async uploadsAt(key: string): Promise<string[]> {
    const full = `${this.settings.prefix}${key}`;
    const answer = await this.send({
      method: "GET",
      key: "",
      query: { uploads: "", prefix: full, "max-uploads": "1000" },
    });
    if (answer.status !== 200) throw await this.failure(answer);
    const xml = await this.text(answer);
    const ids: string[] = [];
    for (const m of xml.matchAll(/<Upload>([\s\S]*?)<\/Upload>/g)) {
      const block = m[1] ?? "";
      const k = /<Key>([^<]{1,1024})<\/Key>/.exec(block)?.[1];
      const id = /<UploadId>([^<]{1,1024})<\/UploadId>/.exec(block)?.[1];
      if (k !== undefined && id !== undefined && xmlText(k) === full) ids.push(xmlText(id));
    }
    return ids;
  }

  /** The parts sent so far of an upload, in order (at most 1000). */
  async partsOf(
    key: string,
    uploadId: string,
  ): Promise<{ number: number; etag: string; size: number; sha256: string | undefined }[]> {
    const answer = await this.send({
      method: "GET",
      key,
      query: { uploadId, "max-parts": "1000" },
    });
    if (answer.status !== 200) throw await this.failure(answer);
    const xml = await this.text(answer);
    const parts = [...xml.matchAll(/<Part>([\s\S]*?)<\/Part>/g)].map((m) => {
      const block = m[1] ?? "";
      const checksum = /<ChecksumSHA256>([^<]{1,100})<\/ChecksumSHA256>/.exec(block)?.[1];
      return {
        number: Number(/<PartNumber>(\d{1,5})<\/PartNumber>/.exec(block)?.[1] ?? "0"),
        etag: xmlText(/<ETag>([^<]{1,200})<\/ETag>/.exec(block)?.[1] ?? ""),
        size: Number(/<Size>(\d{1,15})<\/Size>/.exec(block)?.[1] ?? "-1"),
        sha256: checksum === undefined ? undefined : base64ToHex(checksum),
      };
    });
    return parts.sort((a, b) => a.number - b.number);
  }

  /** Copies an object within the bucket (at most 5 GiB, S3's limit for one copy). */
  async copyWithin(from: string, to: string): Promise<void> {
    const source = this.path(from).replace(/^\//, "");
    const answer = await this.send({
      method: "PUT",
      key: to,
      headers: {
        "x-amz-copy-source": uriEncode(source, true),
        "x-amz-checksum-algorithm": "SHA256",
        // A copy onto itself (to gain a whole SHA-256) must say it replaces.
        ...(from === to ? { "x-amz-metadata-directive": "REPLACE" } : {}),
      },
      body: Buffer.alloc(0),
      timeoutMs: 120_000,
    });
    if (answer.status !== 200) throw await this.failure(answer);
    const text = await this.text(answer);
    if (text.includes("<Error>")) {
      throw new BucketError(
        "status",
        answer.status,
        /<Code>([A-Za-z0-9.]{1,64})<\/Code>/.exec(text)?.[1],
      );
    }
  }

  /** Gives up a multipart upload (its parts removed); gone already is fine. */
  async abortUpload(key: string, uploadId: string): Promise<void> {
    const answer = await this.send({ method: "DELETE", key, query: { uploadId } });
    answer.body.resume();
    if (answer.status !== 204 && answer.status !== 200 && answer.status !== 404) {
      throw await this.failure(answer);
    }
  }
}

const xmlText = (s: string): string =>
  s
    // Services written in Go (MinIO and others) write a quote as `&#34;` (S-1724).
    .replace(/&#(?:x([0-9a-f]{1,6})|([0-9]{1,7}));/gi, (whole, hex?: string, decimal?: string) => {
      const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const xmlEscape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function hexToBase64(hex: string): string {
  return Buffer.from(hex, "hex").toString("base64");
}

/** A base64 SHA-256 as hex; undefined when it isn't one (a multipart object's is `…-<parts>`). */
export function base64ToHex(b64: string): string | undefined {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(b64)) return undefined;
  return Buffer.from(b64, "base64").toString("hex");
}

// ---------------------------------------------------------------- the location

export type BucketLocation =
  | { readonly state: "not_set" }
  | { readonly state: "problem"; readonly problem: BucketProblem }
  | {
      readonly state: "ready";
      readonly client: BucketClient;
      /** Marked as this install's (false: empty, and not yet claimed). */
      readonly marked: boolean;
    };

export interface BucketLocationOptions {
  /** The files folder's install ID. */
  readonly installId?: string | undefined;
  /** Marks an empty, unmarked bucket (or prefix) as this install's (the copy pass only). */
  readonly claim?: boolean;
  /** Whether copies are recorded as in the second location now. */
  readonly hasCopies?: boolean;
  /** Tests only. */
  readonly client?: BucketClientOptions;
}

/** The bucket as configured, checked: reachable, the keys accepted, and ours (see the header). */
export async function bucketLocation(
  env: Env,
  options: BucketLocationOptions = {},
): Promise<BucketLocation> {
  const given = bucketSettings(env);
  if (given.state !== "set") return given;
  const client = new BucketClient(given.settings, options.client);
  const problem = (p: BucketProblem): BucketLocation => ({ state: "problem", problem: p });
  try {
    const markText = await client.getSmall(BUCKET_MARKER);
    if (markText !== undefined) {
      let install: unknown;
      try {
        install = (JSON.parse(markText) as { install?: unknown } | null)?.install;
      } catch {
        return problem("bucket_unusable");
      }
      if (typeof install !== "string" || !INSTALL_ID.test(install)) {
        return problem("bucket_unusable");
      }
      if (options.installId !== undefined && install !== options.installId) {
        return problem("bucket_shared");
      }
      return { state: "ready", client, marked: true };
    }
    if (options.hasCopies === true) return problem("bucket_lost");
    // The empty object a storage console makes for a new folder isn't a file (S-1724).
    if ((await client.list(2)).some((key) => key !== "")) return problem("bucket_not_ours");
    if (options.claim === true && options.installId !== undefined) {
      if (!INSTALL_ID.test(options.installId)) return problem("bucket_unusable");
      await client.putSmall(
        BUCKET_MARKER,
        Buffer.from(`${JSON.stringify({ install: options.installId })}\n`),
      );
      return { state: "ready", client, marked: true };
    }
    return { state: "ready", client, marked: false };
  } catch (error) {
    if (!(error instanceof BucketError)) return problem("bucket_unusable");
    if (error.code === "unreachable") return problem("bucket_unreachable");
    if (error.code === "stalled") return problem("bucket_stalled");
    if (error.code === "refused") return problem("bucket_refused");
    if (error.code === "missing") return problem("bucket_missing");
    if (error.code === "wrong_region") return problem("bucket_bad_region");
    return problem("bucket_unusable");
  }
}

/** Plain words for each problem, for the host check and the Problems list (never an address or key). */
export const BUCKET_WORDS: Readonly<Record<BucketProblem, string>> = {
  bucket_both_set: `Both ${SECOND_COPY_DIR_ENV} and ${SECOND_COPY_BUCKET_ENV} are set; set only one second location.`,
  bucket_bad_address: `${SECOND_COPY_BUCKET_ENV} isn't a bucket address like https://s3.<region>.amazonaws.com/<bucket>, the bucket first in the path (with an optional folder after it).`,
  bucket_not_https: `${SECOND_COPY_BUCKET_ENV} must be an https:// address.`,
  bucket_no_keys: `${SECOND_COPY_BUCKET_KEY_ID_ENV} and ${SECOND_COPY_BUCKET_SECRET_ENV} must name the bucket's access key.`,
  bucket_bad_region: `${SECOND_COPY_BUCKET_REGION_ENV} isn't a region name, or not the bucket's region.`,
  bucket_unreachable: "The second location's bucket couldn't be reached.",
  bucket_refused:
    "The second location's bucket refused the access key (wrong key, or it may not read, write and list there).",
  bucket_missing: "The second location's bucket doesn't exist at that address.",
  bucket_shared: "The second location's bucket is marked as another Oculus install's.",
  bucket_not_ours:
    "The second location's bucket (or its folder) holds other files and isn't marked as Oculus's; Oculus only fills an empty one.",
  bucket_lost:
    "The second location's bucket has lost Oculus's mark although copies are recorded there: the address or folder may have changed, or it was emptied.",
  bucket_stalled: "The second location's bucket didn't answer in time.",
  bucket_unusable: "The second location's bucket couldn't be used.",
};

/** Bytes as a stream (for small uploads in tests and the mark). */
export const streamOf = (data: Buffer): Readable =>
  Readable.from(
    (function* () {
      // In 64 KiB pieces, so the stall timer sees bytes moving as they go.
      for (let at = 0; at < data.length; at += 65_536) yield data.subarray(at, at + 65_536);
    })(),
  );
