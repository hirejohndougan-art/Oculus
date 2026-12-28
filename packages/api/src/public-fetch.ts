/**
 * A `fetch` that reaches public addresses only (S-443, D-741), for addresses
 * another site's document names, as a sign-in provider's do: https, no
 * redirect followed, and every address the name resolves to must be public
 * (`publicLookup`, checked for the very connection made, so a name that
 * changes its answer gains nothing). An IP written in the address is never
 * looked up, so it is checked here. It takes a method, headers, a text body
 * and a signal, and answers a `Response`.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { publicAddress, publicLookup } from "./update-github.js";

type ReplyBody = ConstructorParameters<typeof Response>[0];

export const publicFetch: typeof fetch = (input, init = {}) =>
  new Promise((resolve, reject) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.protocol !== "https:") {
      reject(new TypeError("not https"));
      return;
    }
    const literal = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(literal) !== 0 && !publicAddress(literal)) {
      reject(new TypeError("not a public address"));
      return;
    }
    const { body } = init;
    if (body !== undefined && body !== null && typeof body !== "string") {
      reject(new TypeError("only a text body"));
      return;
    }
    const req = httpsRequest(
      url,
      {
        method: init.method ?? "GET",
        headers: {
          ...Object.fromEntries(new Headers(init.headers)),
          ...(typeof body === "string"
            ? { "content-length": String(Buffer.byteLength(body, "utf8")) }
            : {}),
        },
        lookup: publicLookup,
        agent: false,
        ...(init.signal === undefined || init.signal === null ? {} : { signal: init.signal }),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status < 200 || (status >= 300 && status < 400)) {
          res.destroy();
          reject(new TypeError("redirected"));
          return;
        }
        const empty = status === 204 || status === 205;
        if (empty) res.resume();
        const headers = new Headers();
        const type = res.headers["content-type"];
        if (type !== undefined) headers.set("content-type", type);
        // How long a busy partner asks to be left alone (T-216).
        const later = res.headers["retry-after"];
        if (later !== undefined) headers.set("retry-after", later);
        resolve(
          new Response(empty ? null : (Readable.toWeb(res) as ReplyBody), {
            status,
            headers,
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body ?? undefined);
  });

/** What an address answered: its status, and where it sends on to when it does. */
export interface PublicAnswer {
  readonly status: number;
  readonly location?: string;
}

/**
 * Asks a public address whether it is there (T-209c), for the broken link
 * check: the same guard as `publicFetch`, on the very connection made, but
 * plain http too, since a page may link to one. Only the ordinary ports are
 * asked, no body is read, and nothing is sent of the page that links to it. A
 * redirect is given back, not followed, so whoever follows it asks here again
 * and the guard holds at every step.
 */
export const publicAnswer = (address: string, signal: AbortSignal): Promise<PublicAnswer> =>
  new Promise((resolve, reject) => {
    const url = new URL(address);
    const literal = url.hostname.replace(/^\[|\]$/g, "");
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.port !== "" ||
      url.username !== "" ||
      url.password !== "" ||
      (isIP(literal) !== 0 && !publicAddress(literal))
    ) {
      reject(new TypeError("not a public address"));
      return;
    }
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = send(
      url,
      {
        method: "GET",
        headers: { accept: "text/html,*/*;q=0.8", "user-agent": "Oculus link check" },
        lookup: publicLookup,
        agent: false,
        signal,
      },
      (res) => {
        const { location } = res.headers;
        resolve({ status: res.statusCode ?? 0, ...(location === undefined ? {} : { location }) });
        res.destroy();
      },
    );
    req.on("error", reject);
    req.end();
  });
