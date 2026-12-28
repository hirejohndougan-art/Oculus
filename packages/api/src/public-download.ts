/**
 * Downloading a file from a public web address, for the Claude connector's
 * `upload_from_url` (T-128d): the server fetches it, so nothing has to pass
 * through the person's browser.
 *
 * What it will reach, and why (the request is the server's, on the
 * server's network, so it must never become a way into that network):
 *
 * - `http:` or `https:` only, no user name or password in the address, on
 *   the scheme's own port (80 or 443) only.
 * - Every address the name resolves to must be public (update-github.ts
 *   `publicLookup`: no private, loopback, link-local, shared, multicast,
 *   documentation or reserved ranges, and no IPv6 form carrying an IPv4
 *   address). An address written as an IP is checked the same way, since
 *   Node doesn't look those up. The connection goes to the address checked:
 *   the lookup is the connection's own, so a name can't change between the
 *   check and the connection.
 * - Redirects are followed by hand, at most `MAX_REDIRECTS`, each one
 *   checked again as above.
 * - No cookies, no credentials, no proxy, no pooled connection. Nothing
 *   about the person or Oculus is sent but a fixed user agent.
 * - The body is handed on as it arrives; the caller caps its size
 *   (file-store `receive`). A reply that says it is larger is refused first.
 *
 * Refusals name a code only, never the address or anything the far server
 * said, which can be anything.
 */
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { publicAddress, publicLookup } from "./update-github.js";

/** Redirects followed before giving up. */
export const MAX_REDIRECTS = 5;
/** How long a connection may sit with nothing arriving. */
export const DOWNLOAD_IDLE_MS = 60_000;
/** The longest address taken. */
export const MAX_URL_LENGTH = 2000;
const USER_AGENT = "Oculus (collections platform; file import)";

export type DownloadRefusal =
  | "bad_url"
  | "not_public"
  | "too_many_redirects"
  | "not_found"
  | "http_error"
  | "unreachable"
  | "too_large";

export class DownloadError extends Error {
  constructor(readonly code: DownloadRefusal) {
    super(code);
    this.name = "DownloadError";
  }
}

/** What arrived: the body as bytes, and what the far server said about it (hints only). */
export interface Download {
  readonly chunks: AsyncIterable<Uint8Array>;
  /** The name the server gave (Content-Disposition) or the address's last part. */
  readonly name: string | undefined;
  /** The type the server claimed, lower case, without parameters. */
  readonly contentType: string | undefined;
  /** The length the server declared, if any. */
  readonly declaredBytes: number | undefined;
  /** Where it came from in the end, after any redirect. */
  readonly address: string;
  /** Stops reading and frees the connection. */
  close(): void;
}

/** One GET to a checked address; replaceable in tests. */
export type RawGet = (url: URL, signal: AbortSignal) => Promise<IncomingMessage>;

const realGet: RawGet = (url, signal) => getWith(url, signal, true);

/** The real GET, public addresses only (publicLookup), for other readers of outside addresses. */
export const publicGet: RawGet = realGet;

/**
 * One GET to an address the admin confirmed may be private (the Omeka S
 * import's test install, D-526): the same request without `publicLookup`.
 */
export const confirmedPrivateGet: RawGet = (url, signal) => getWith(url, signal, false);

function getWith(url: URL, signal: AbortSignal, publicOnly: boolean): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = request(
      url,
      {
        method: "GET",
        headers: { "user-agent": USER_AGENT, accept: "*/*", "accept-encoding": "identity" },
        ...(publicOnly ? { lookup: publicLookup } : {}),
        agent: false,
        signal,
        timeout: DOWNLOAD_IDLE_MS,
      },
      resolve,
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

/**
 * The address, checked: a `URL` the download may go to, or a refusal.
 * `allowPrivate` (only when an admin confirmed it, D-526) skips the checks
 * that keep the request off private networks and other ports; the rest
 * (http or https, no user name or password, a host) still apply.
 */
export function checkedUrl(text: unknown, base?: URL, allowPrivate = false): URL {
  if (typeof text !== "string" || text === "" || text.length > MAX_URL_LENGTH) {
    throw new DownloadError("bad_url");
  }
  let url: URL;
  try {
    url = base === undefined ? new URL(text) : new URL(text, base);
  } catch {
    throw new DownloadError("bad_url");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new DownloadError("bad_url");
  if (url.username !== "" || url.password !== "") throw new DownloadError("bad_url");
  if (allowPrivate) {
    if (url.hostname === "") throw new DownloadError("bad_url");
    url.hash = "";
    return url;
  }
  // The scheme's own port only: not a way to reach other services on a public host.
  if (url.port !== "") throw new DownloadError("not_public");
  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  if (host === "" || host.toLowerCase() === "localhost" || host.endsWith(".localhost")) {
    throw new DownloadError("not_public");
  }
  // An IP written in the address isn't looked up: check it here.
  if (isIP(host) !== 0 && !publicAddress(host)) throw new DownloadError("not_public");
  url.hash = "";
  return url;
}

/** The file name a reply's Content-Disposition gives, if a plain one. */
export function dispositionName(header: string | undefined): string | undefined {
  if (header === undefined || header.length > 1000) return undefined;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (star?.[1] !== undefined) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // Fall through to the plain form.
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;\s]+))/.exec(header);
  return plain?.[1] ?? plain?.[2];
}

/** The address's last path part, decoded, if it looks like a file name. */
export function pathName(url: URL): string | undefined {
  const last = url.pathname.split("/").pop() ?? "";
  if (last === "") return undefined;
  try {
    return decodeURIComponent(last);
  } catch {
    return undefined;
  }
}

/**
 * Starts downloading `address`: follows checked redirects, refuses a reply
 * that isn't 200 or that declares more than `maxBytes`, and hands on the
 * body as it arrives. Throws `DownloadError` with a code.
 */
export async function startDownload(
  address: unknown,
  options: {
    readonly signal: AbortSignal;
    readonly maxBytes: number;
    readonly get?: RawGet;
    /** Only when an admin confirmed a private address (D-526); `get` should then be `confirmedPrivateGet`. */
    readonly allowPrivate?: boolean;
  },
): Promise<Download> {
  const allowPrivate = options.allowPrivate === true;
  const get = options.get ?? (allowPrivate ? confirmedPrivateGet : realGet);
  let url = checkedUrl(address, undefined, allowPrivate);
  for (let hop = 0; ; hop += 1) {
    let reply: IncomingMessage;
    try {
      reply = await get(url, options.signal);
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      throw new DownloadError(code === "EOCULUSPRIVATEADDRESS" ? "not_public" : "unreachable");
    }
    const status = reply.statusCode ?? 0;
    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = reply.headers.location;
      reply.destroy();
      if (hop >= MAX_REDIRECTS) throw new DownloadError("too_many_redirects");
      url = checkedUrl(location, url, allowPrivate);
      continue;
    }
    if (status !== 200) {
      reply.destroy();
      throw new DownloadError(status === 404 || status === 410 ? "not_found" : "http_error");
    }
    const lengthText = reply.headers["content-length"];
    const declared =
      typeof lengthText === "string" && /^\d{1,15}$/.test(lengthText)
        ? Number(lengthText)
        : undefined;
    if (declared !== undefined && declared > options.maxBytes) {
      reply.destroy();
      throw new DownloadError("too_large");
    }
    const type = reply.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
    const name = dispositionName(reply.headers["content-disposition"]) ?? pathName(url);
    return {
      chunks: reply,
      name,
      contentType: type === "" ? undefined : type,
      declaredBytes: declared,
      address: url.href,
      close: () => {
        reply.destroy();
      },
    };
  }
}
