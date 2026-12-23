/**
 * The requests Oculus makes to an organization's Archivematica (T-144b6,
 * D-548), and the operator's settings that bound them. As the look-ups
 * (D-299) and sync (D-488): HTTPS only, to a host the operator lists in
 * `OCULUS_ARCHIVEMATICA_HOSTS` (nothing is reached while it is empty),
 * public addresses only unless `OCULUS_ARCHIVEMATICA_PRIVATE=on` (an
 * Archivematica on the organization's own network), no redirect
 * followed, a time limit per request and a size limit on each reply. The
 * key goes in the `Authorization` header and nowhere else (never in an
 * address or a log). Loaded only by the background pass and the
 * Archivematica routes.
 *
 * The transfer folder (`OCULUS_ARCHIVEMATICA_TRANSFER_DIR`) is where the
 * pass writes the ZIPs Archivematica reads through a transfer source
 * location. It is shared with Archivematica, so unlike the backup folder
 * it may be another user's; it must already exist, be a real folder (not
 * a link), and be outside the web folders, the files folder and the app.
 *
 * On a server with several organizations, each one's Archivematica must read
 * only its own bags (S-540, D-752): `OCULUS_ARCHIVEMATICA_TRANSFER_DIRS` gives
 * an organization a folder of its own, `<organization ID>=<folder>`, several
 * separated by semicolons or new lines. Each passes the same checks and may
 * not be, hold or be inside another's or the shared one.
 */
import { lstatSync, realpathSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { lookup as dnsLookup } from "node:dns";
import { isIP } from "node:net";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { ArchivematicaTransportError } from "@oculus/core/archivematica";
import type { ArchivematicaClient, ArchivematicaReply } from "@oculus/service";
import { backupDirFromEnv } from "./scheduled-backups.js";
import { publicAddress, publicLookup } from "./update-github.js";

/** The hosts the pass may reach: `host` or `host:port`, comma separated. */
export const ARCHIVEMATICA_HOSTS_ENV = "OCULUS_ARCHIVEMATICA_HOSTS";
/** `on`: addresses on private networks may be reached too. */
export const ARCHIVEMATICA_PRIVATE_ENV = "OCULUS_ARCHIVEMATICA_PRIVATE";
/** The folder Archivematica reads transfers from. */
export const ARCHIVEMATICA_DIR_ENV = "OCULUS_ARCHIVEMATICA_TRANSFER_DIR";
/** Organizations' own transfer folders: `<organization ID>=<folder>;…` (S-540). */
export const ARCHIVEMATICA_DIRS_ENV = "OCULUS_ARCHIVEMATICA_TRANSFER_DIRS";
/** The most a JSON reply may hold. */
export const MAX_JSON_REPLY_BYTES = 4 * 1024 * 1024;
/** The most a JSON request may send. */
const MAX_SEND_BYTES = 64 * 1024;

type Env = Readonly<Record<string, string | undefined>>;

/** The hosts allowed (lower case, `host` or `host:port`). */
export function archivematicaHosts(env: Env): string[] {
  const raw = env[ARCHIVEMATICA_HOSTS_ENV] ?? "";
  return [
    ...new Set(
      raw
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter((h) => /^[a-z0-9.-]+(:[0-9]{1,5})?$/.test(h)),
    ),
  ];
}

/** Whether `address` is HTTPS to an allowed host (its port as written, 443 by default). */
export function archivematicaHostAllowed(address: string, allowed: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  const port = url.port === "" ? "443" : url.port;
  return allowed.some((a) => {
    const [h, p] = a.split(":");
    return h === host && (p ?? "443") === port;
  });
}

const PUBLIC_FOLDERS = new Set(["public_html", "www", "htdocs", "httpdocs", "wwwroot"]);

function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function real(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

/** The shared transfer folder, or why it can't be used; `undefined` when none is set. */
export function archivematicaFolder(
  env: Env,
  appDir: string = process.cwd(),
): { readonly dir: string } | { readonly problem: string } | undefined {
  const dir = env[ARCHIVEMATICA_DIR_ENV]?.trim() ?? "";
  return dir === "" ? undefined : checkedFolder(dir, env, appDir);
}

const ORGANIZATION = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The organizations' own folders as set; `malformed` when any entry can't be read. */
export function archivematicaOwnFolders(env: Env): {
  readonly folders: ReadonlyMap<string, string>;
  readonly malformed: boolean;
} {
  const folders = new Map<string, string>();
  let malformed = false;
  for (const entry of (env[ARCHIVEMATICA_DIRS_ENV] ?? "").split(/[;\n]/)) {
    const text = entry.trim();
    if (text === "") continue;
    const at = text.indexOf("=");
    const id = text.slice(0, at).trim().toLowerCase();
    const dir = text.slice(at + 1).trim();
    if (at < 0 || !ORGANIZATION.test(id) || dir === "" || folders.has(id)) malformed = true;
    else folders.set(id, dir);
  }
  return { folders, malformed };
}

/**
 * The folder one organization's bags go in (S-540): its own when it has one,
 * else the shared one. A setting that can't be read, or folders that overlap,
 * is a problem, never quietly the shared folder.
 */
export function archivematicaFolderFor(
  env: Env,
  organizationId: string,
  appDir: string = process.cwd(),
):
  | { readonly dir: string; readonly own: boolean }
  | { readonly problem: string; readonly own: boolean }
  | undefined {
  const { folders, malformed } = archivematicaOwnFolders(env);
  const mine = folders.get(organizationId);
  const own = mine !== undefined;
  if (!own && malformed) return { problem: "folders_unreadable", own };
  const found = own ? checkedFolder(mine, env, appDir) : archivematicaFolder(env, appDir);
  if (found === undefined) return undefined;
  if ("problem" in found) return { ...found, own };
  const shared = env[ARCHIVEMATICA_DIR_ENV]?.trim() ?? "";
  const others = [...folders].filter(([id]) => id !== organizationId).map(([, dir]) => dir);
  if (own && shared !== "") others.push(shared);
  for (const other of others) {
    const kept = real(other) ?? resolve(other);
    if (inside(kept, found.dir) || inside(found.dir, kept)) {
      return { problem: "folder_overlap", own };
    }
  }
  return { ...found, own };
}

/** Whether an organization has a folder of its own set (whatever its state). */
export function hasOwnArchivematicaFolder(env: Env): (organizationId: string) => boolean {
  const { folders } = archivematicaOwnFolders(env);
  return (organizationId) => folders.has(organizationId);
}

/** A folder the operator named, or why it can't be used. */
function checkedFolder(
  dir: string,
  env: Env,
  appDir: string,
): { readonly dir: string } | { readonly problem: string } {
  if (!isAbsolute(dir)) return { problem: "folder_not_absolute" };
  let stat;
  try {
    stat = lstatSync(dir);
  } catch {
    return { problem: "folder_missing" };
  }
  if (stat.isSymbolicLink()) return { problem: "folder_link" };
  if (!stat.isDirectory()) return { problem: "folder_not_folder" };
  const kept = real(dir);
  if (kept === undefined) return { problem: "folder_missing" };
  if (kept.split(sep).some((s) => PUBLIC_FOLDERS.has(s.toLowerCase()))) {
    return { problem: "folder_public" };
  }
  const files = env.OCULUS_FILES_DIR?.trim() ?? "";
  if (files !== "" && isAbsolute(files)) {
    const filesReal = real(files) ?? resolve(files);
    if (inside(filesReal, kept) || inside(kept, filesReal)) return { problem: "folder_in_files" };
  }
  const backups = backupDirFromEnv(env);
  if (isAbsolute(backups)) {
    const backupsReal = real(backups) ?? resolve(backups);
    if (inside(backupsReal, kept) || inside(kept, backupsReal)) {
      return { problem: "folder_in_backups" };
    }
  }
  const app = real(appDir) ?? resolve(appDir);
  if (inside(app, kept) || inside(kept, app)) return { problem: "folder_in_app" };
  return { dir: join(kept) };
}

/**
 * The real transport: Node's HTTPS, to allowed hosts only, no agent
 * pooling, no redirect. `allowPrivate` lets addresses on private networks
 * be reached (the operator's choice).
 */
export function httpsArchivematicaClient(options: {
  readonly hosts: readonly string[];
  readonly allowPrivate: boolean;
}): ArchivematicaClient {
  const call = (
    method: "GET" | "POST",
    address: string,
    authorization: string,
    payload: Buffer | undefined,
    accept: string,
    signal: AbortSignal,
    timeoutMs: number,
    maxBytes: number,
    /** Hands a 200's body on as it arrives instead of keeping it. */
    stream: ((bytes: Uint8Array) => boolean) | undefined,
  ): Promise<ArchivematicaReply> =>
    new Promise((resolvePromise, reject) => {
      if (!archivematicaHostAllowed(address, options.hosts)) {
        reject(new ArchivematicaTransportError("not_allowed"));
        return;
      }
      // An address written as an IP is never looked up, so the lookup's
      // check of public addresses is made here.
      const literal = new URL(address).hostname.replace(/^\[|\]$/g, "");
      if (!options.allowPrivate && isIP(literal) !== 0 && !publicAddress(literal)) {
        reject(new ArchivematicaTransportError("not_allowed"));
        return;
      }
      let connected = false;
      let settled = false;
      const fail = (error: ArchivematicaTransportError): void => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      const req = httpsRequest(
        new URL(address),
        {
          method,
          headers: {
            authorization,
            accept,
            "user-agent": "Oculus",
            ...(payload === undefined
              ? {}
              : { "content-type": "application/json", "content-length": String(payload.length) }),
          },
          lookup: options.allowPrivate ? dnsLookup : publicLookup,
          agent: false,
          signal,
          timeout: timeoutMs,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const type = res.headers["content-type"] ?? "";
          // A redirect is never followed, nor its body read.
          if (status >= 300 && status < 400) {
            res.resume();
            settled = true;
            resolvePromise({ status });
            return;
          }
          const declared = Number(res.headers["content-length"] ?? "NaN");
          if (Number.isFinite(declared) && declared > maxBytes) {
            res.destroy();
            fail(new ArchivematicaTransportError("too_large"));
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          const handOn = status === 200 ? stream : undefined;
          // Only a 200 streamed may be large: any other reply is kept small.
          const most = handOn === undefined ? Math.min(maxBytes, MAX_JSON_REPLY_BYTES) : maxBytes;
          res.on("data", (chunk: Buffer) => {
            if (settled) return;
            size += chunk.length;
            if (size > most) {
              res.destroy();
              fail(new ArchivematicaTransportError("too_large"));
              return;
            }
            if (handOn === undefined) {
              chunks.push(chunk);
            } else if (!handOn(chunk)) {
              // The reader has had enough (the file is already known to be bad).
              settled = true;
              clearTimeout(whole);
              res.destroy();
              resolvePromise({ status });
            }
          });
          res.on("error", () => {
            fail(new ArchivematicaTransportError("failed"));
          });
          res.on("end", () => {
            if (settled) return;
            settled = true;
            clearTimeout(whole);
            const body = Buffer.concat(chunks);
            if (stream !== undefined) {
              resolvePromise({ status });
              return;
            }
            let json: unknown;
            if (/^application\/json\b/i.test(type) && body.length > 0) {
              try {
                json = JSON.parse(body.toString("utf8"));
              } catch {
                json = undefined;
              }
            }
            resolvePromise({ status, json });
          });
        },
      );
      // The whole request's time limit, not only of quiet on the socket.
      const whole = setTimeout(() => {
        req.destroy();
        fail(new ArchivematicaTransportError(connected ? "timeout" : "not_connected"));
      }, timeoutMs);
      whole.unref();
      req.on("socket", (socket) => {
        socket.once("secureConnect", () => {
          connected = true;
        });
      });
      req.on("timeout", () => {
        req.destroy();
        fail(new ArchivematicaTransportError(connected ? "timeout" : "not_connected"));
      });
      req.on("error", (error: NodeJS.ErrnoException) => {
        clearTimeout(whole);
        if (error.code === "EOCULUSPRIVATEADDRESS") {
          fail(new ArchivematicaTransportError("not_allowed"));
        } else if (!connected) {
          // Before TLS finished, nothing of the request was sent.
          fail(new ArchivematicaTransportError("not_connected"));
        } else {
          fail(new ArchivematicaTransportError("failed"));
        }
      });
      req.end(payload);
    });

  return {
    json(method, url, authorization, body, signal, timeoutMs) {
      const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), "utf8");
      if (payload !== undefined && payload.length > MAX_SEND_BYTES) {
        return Promise.reject(new ArchivematicaTransportError("too_large"));
      }
      return call(
        method,
        url,
        authorization,
        payload,
        "application/json",
        signal,
        timeoutMs,
        MAX_JSON_REPLY_BYTES,
        undefined,
      );
    },
    download(url, authorization, signal, timeoutMs, maxBytes, chunk) {
      return call("GET", url, authorization, undefined, "*/*", signal, timeoutMs, maxBytes, chunk);
    },
  };
}
