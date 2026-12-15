/**
 * The outbound side of a sync run (T-162c3, D-488): the only requests
 * Oculus makes to another install. As D-299's look-ups: HTTPS only, to a
 * host the install's settings list in `OCULUS_SYNC_HOSTS` (nothing is
 * reached while it is empty), public addresses only (`publicLookup`), no
 * redirect followed, a time limit per request, and a size limit on what is
 * sent and read. JSON only; the other install's key goes in
 * `X-Oculus-Sync-Key` and nowhere else (never in an address or a log).
 * Loaded only by the background run.
 */
import { request as httpsRequest } from "node:https";
import type { Readable } from "node:stream";
import { publicLookup } from "./update-github.js";

/** The variable listing the hosts a run may reach: `host` or `host:port`, comma separated. */
export const SYNC_HOSTS_ENV = "OCULUS_SYNC_HOSTS";
/** How long one request may take. */
export const SYNC_REQUEST_MS = 30_000;
/** The most a reply may hold (a page of 500 entries, or 100 records' content). */
export const SYNC_MAX_REPLY_BYTES = 16 * 1024 * 1024;
/** The most one request may send (one record's content). */
export const SYNC_MAX_SEND_BYTES = 4 * 1024 * 1024;

export interface SyncReply {
  readonly status: number;
  /** The parsed JSON body; undefined when there was none or it wasn't JSON. */
  readonly json: unknown;
}

/** One request to the other install; throws a `SyncTransportError` when it can't be made. */
export type SyncTransport = (
  method: "GET" | "PUT",
  url: URL,
  headers: Readonly<Record<string, string>>,
  body: unknown,
  signal: AbortSignal,
) => Promise<SyncReply>;

/** Why a request couldn't be made, in a word (logged and shown; never the address or key). */
export class SyncTransportError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "SyncTransportError";
  }
}

/** The hosts a run may reach (lower case, `host` or `host:port`). */
export function syncHostsAllowed(env: Readonly<Record<string, string | undefined>>): string[] {
  const raw = env[SYNC_HOSTS_ENV] ?? "";
  return [
    ...new Set(
      raw
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter((h) => /^[a-z0-9.-]+(:[0-9]{1,5})?$/.test(h)),
    ),
  ];
}

/** Whether `url` is HTTPS to a host the settings allow (its port as written, 443 by default). */
export function syncHostAllowed(url: URL, allowed: readonly string[]): boolean {
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  const port = url.port === "" ? "443" : url.port;
  return allowed.some((a) => {
    const [h, p] = a.split(":");
    return h === host && (p ?? "443") === port;
  });
}

/** The real transport: Node's HTTPS, public addresses only, no agent pooling, no redirect. */
export const httpsSyncTransport: SyncTransport = (method, url, headers, body, signal) =>
  new Promise((resolve, reject) => {
    if (url.protocol !== "https:") {
      reject(new SyncTransportError("not_https"));
      return;
    }
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), "utf8");
    if (payload !== undefined && payload.length > SYNC_MAX_SEND_BYTES) {
      reject(new SyncTransportError("too_large_to_send"));
      return;
    }
    const req = httpsRequest(
      url,
      {
        method,
        headers: {
          ...headers,
          accept: "application/json",
          "user-agent": "Oculus sync",
          ...(payload === undefined
            ? {}
            : {
                "content-type": "application/json",
                "content-length": String(payload.length),
              }),
        },
        lookup: publicLookup,
        agent: false,
        signal,
        timeout: SYNC_REQUEST_MS,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const type = res.headers["content-type"] ?? "";
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > SYNC_MAX_REPLY_BYTES) {
            res.destroy(new SyncTransportError("reply_too_large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", (error) => {
          reject(error instanceof SyncTransportError ? error : new SyncTransportError("failed"));
        });
        res.on("end", () => {
          let json: unknown;
          if (/^application\/json\b/i.test(type) && size > 0) {
            try {
              json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            } catch {
              json = undefined;
            }
          }
          resolve({ status, json });
        });
      },
    );
    req.on("timeout", () => req.destroy(new SyncTransportError("timeout")));
    req.on("error", (error: NodeJS.ErrnoException) => {
      if (error instanceof SyncTransportError) reject(error);
      else if (error.code === "EOCULUSPRIVATEADDRESS") reject(new SyncTransportError("not_public"));
      else reject(new SyncTransportError("unreachable"));
    });
    req.end(payload);
  });

/** A file's bytes as one request answers them (T-162c4a, D-490). */
export interface SyncFileReply {
  readonly status: number;
  /** The body's bytes, on a 200 only; read them once, or not at all. */
  readonly chunks?: AsyncIterable<Uint8Array>;
}

/**
 * A digital asset's files between installs (T-162c4a, D-490): the bytes of
 * one content fetched (`get`) or sent (`put`, its name in
 * `X-Oculus-File-Name`), under the same rules as the JSON requests (HTTPS,
 * listed host, public addresses, no redirect, the key in its header only),
 * with a time limit on each wait for bytes rather than on the whole file.
 */
export interface SyncFileTransport {
  get(
    url: URL,
    headers: Readonly<Record<string, string>>,
    signal: AbortSignal,
  ): Promise<SyncFileReply>;
  put(
    url: URL,
    headers: Readonly<Record<string, string>>,
    body: () => Readable,
    size: number,
    signal: AbortSignal,
  ): Promise<SyncReply>;
}

function fileRequest(
  method: "GET" | "PUT",
  url: URL,
  headers: Readonly<Record<string, string>>,
  signal: AbortSignal,
  extra: Readonly<Record<string, string>>,
): ReturnType<typeof httpsRequest> {
  if (url.protocol !== "https:") throw new SyncTransportError("not_https");
  return httpsRequest(url, {
    method,
    headers: { ...headers, ...extra, "user-agent": "Oculus sync" },
    lookup: publicLookup,
    agent: false,
    signal,
    // Of quiet on the socket: a large file may take longer than this in all.
    timeout: SYNC_REQUEST_MS,
  });
}

/** Node's HTTPS for files: public addresses only, no agent pooling, no redirect. */
export const httpsSyncFileTransport: SyncFileTransport = {
  get: (url, headers, signal) =>
    new Promise((resolve, reject) => {
      let req: ReturnType<typeof httpsRequest>;
      try {
        req = fileRequest("GET", url, headers, signal, { accept: "application/octet-stream" });
      } catch (error) {
        reject(error instanceof SyncTransportError ? error : new SyncTransportError("failed"));
        return;
      }
      req.on("response", (res) => {
        const status = res.statusCode ?? 0;
        if (status !== 200) {
          res.resume();
          resolve({ status });
          return;
        }
        resolve({ status, chunks: res });
      });
      req.on("timeout", () => req.destroy(new SyncTransportError("timeout")));
      req.on("error", (error: NodeJS.ErrnoException) => {
        if (error instanceof SyncTransportError) reject(error);
        else if (error.code === "EOCULUSPRIVATEADDRESS")
          reject(new SyncTransportError("not_public"));
        else reject(new SyncTransportError("unreachable"));
      });
      req.end();
    }),
  put: (url, headers, body, size, signal) =>
    new Promise((resolve, reject) => {
      let req: ReturnType<typeof httpsRequest>;
      try {
        req = fileRequest("PUT", url, headers, signal, {
          accept: "application/json",
          "content-type": "application/octet-stream",
          "content-length": String(size),
        });
      } catch (error) {
        reject(error instanceof SyncTransportError ? error : new SyncTransportError("failed"));
        return;
      }
      req.on("response", (res) => {
        const status = res.statusCode ?? 0;
        const chunks: Buffer[] = [];
        let read = 0;
        res.on("data", (chunk: Buffer) => {
          read += chunk.length;
          if (read > 64 * 1024) {
            res.destroy(new SyncTransportError("reply_too_large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", () => {
          reject(new SyncTransportError("failed"));
        });
        res.on("end", () => {
          let json: unknown;
          try {
            json = read > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
          } catch {
            json = undefined;
          }
          resolve({ status, json });
        });
      });
      req.on("timeout", () => req.destroy(new SyncTransportError("timeout")));
      req.on("error", (error: NodeJS.ErrnoException) => {
        if (error instanceof SyncTransportError) reject(error);
        else if (error.code === "EOCULUSPRIVATEADDRESS")
          reject(new SyncTransportError("not_public"));
        else reject(new SyncTransportError("unreachable"));
      });
      const source = body();
      source.on("error", () => req.destroy(new SyncTransportError("failed")));
      source.pipe(req);
    }),
};
