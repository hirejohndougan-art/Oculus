/**
 * A `fetch` that reaches public addresses only (S-443, D-741), for addresses
 * another site's document names, as a sign-in provider's do: https, no
 * redirect followed, and every address the name resolves to must be public
 * (`publicLookup`, checked for the very connection made, so a name that
 * changes its answer gains nothing). An IP written in the address is never
 * looked up, so it is checked here. It takes a method, headers, a text body
 * and a signal, and answers a `Response`.
 */
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { publicAddress, publicLookup } from "./update-github.js";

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
        resolve(
          new Response(empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), {
            status,
            headers,
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body ?? undefined);
  });
