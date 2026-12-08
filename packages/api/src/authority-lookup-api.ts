/**
 * Look-ups in outside authority files while cataloging (T-138f1, D-299):
 *
 * - `GET /api/authority-lookup/sources`: the sources and whether look-ups
 *   are on, so the editor shows a "Look up" button or the "paste the URI"
 *   note.
 * - `GET /api/authority-lookup?source=lcnaf&q=<words>`: up to 20 results,
 *   each `{ label, uri, description? }`.
 *
 * Signed-in staff only, counted in the session's `search` bucket. The
 * server, not the browser, asks the source, so the admin's Content Security
 * Policy keeps allowing its own origin only, and the person's browser never
 * talks to the source. The request (core's `lookupUrl`) carries the typed
 * words only. It goes over HTTPS to the source's one host, to public
 * addresses only (`httpsGet`'s `publicLookup`), with no redirect followed,
 * at most `LOOKUPS_AT_ONCE` at a time in this process, within
 * `LOOKUP_TIMEOUT_MS`, and at most `MAX_LOOKUP_REPLY_BYTES` read. Nothing is
 * stored or logged but the source and the outcome.
 *
 * **Shared hosting (T-111):** a host that blocks outgoing connections, or
 * a source that is down or slow, answers 503 `lookup_unavailable`; the
 * editor then says to paste the URI.
 *
 * **Off unless turned on** (`OCULUS_AUTHORITY_LOOKUPS=on`): the words typed
 * can themselves be private (a donor's name), so an organization chooses to
 * send them to the Library of Congress, Wikidata, VIAF and USGS (S-250). While off, the sources
 * route says so and the look-up answers 404 `lookups_off`. Whether it
 * should be on by default is a question for John (S-251).
 */
import {
  LOOKUP_HOSTS,
  LOOKUP_SOURCES,
  MAX_LOOKUP_REPLY_BYTES,
  isLookupSource,
  lookupResults,
  lookupUrl,
  lookupWords,
} from "@oculus/core";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { queryText, type ApiLogRecord, type Handler } from "./staff-api.js";
import { httpsGet, type HttpGet } from "./update-github.js";

/** How long one look-up may take, in milliseconds. */
export const LOOKUP_TIMEOUT_MS = 8000;
/** Look-ups running at once in this process, at most. */
export const LOOKUPS_AT_ONCE = 4;

export interface AuthorityLookupOptions {
  /** True: look-ups are on (`OCULUS_AUTHORITY_LOOKUPS=on`). Default off. */
  readonly enabled?: boolean;
  /** The transport (tests give a fake); default `httpsGet`. */
  readonly get?: HttpGet;
}

interface Shared {
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  readonly lookups?: AuthorityLookupOptions;
}

/** Whether `OCULUS_AUTHORITY_LOOKUPS` turns look-ups on (`on` only; off otherwise). */
export function authorityLookupsEnabled(
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return (env.OCULUS_AUTHORITY_LOOKUPS ?? "").trim().toLowerCase() === "on";
}

class Unavailable extends Error {}

async function fetchJson(get: HttpGet, url: URL, signal: AbortSignal): Promise<unknown> {
  if (url.protocol !== "https:" || url.port !== "" || !LOOKUP_HOSTS.includes(url.hostname)) {
    throw new Unavailable("host");
  }
  const reply = await get(
    url,
    { accept: "application/json", "user-agent": "Oculus (collections software)" },
    signal,
  );
  try {
    // No redirect is followed: a source that moves answers "unavailable".
    if (reply.status !== 200) throw new Unavailable(`status ${String(reply.status)}`);
    const type = reply.header("content-type") ?? "";
    if (!/^application\/(?:[a-z.-]*\+)?json\s*(?:;|$)/i.test(type)) throw new Unavailable("type");
    const parts: Buffer[] = [];
    let size = 0;
    for await (const chunk of reply.body) {
      size += chunk.length;
      if (size > MAX_LOOKUP_REPLY_BYTES) throw new Unavailable("too big");
      parts.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
    } catch {
      throw new Unavailable("not json");
    }
  } finally {
    reply.close();
  }
}

export function authorityLookupApiRoutes(shared: Shared): OculusRoute[] {
  const { log, signedIn } = shared;
  const enabled = shared.lookups?.enabled === true;
  const get = shared.lookups?.get ?? httpsGet;
  let running = 0;

  return [
    {
      method: "GET",
      path: "/api/authority-lookup/sources",
      handler: signedIn("read", false, () =>
        Promise.resolve({
          enabled,
          sources: LOOKUP_SOURCES.map((s) => ({ key: s.key, label: s.label })),
        }),
      ),
    },
    {
      method: "GET",
      path: "/api/authority-lookup",
      handler: signedIn("search", false, async (request, reply) => {
        if (!enabled) throw new Refusal(404, "lookups_off");
        const source = queryText(request, "source");
        const words = lookupWords(queryText(request, "q"));
        if (!isLookupSource(source) || words === undefined) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              {
                path: [isLookupSource(source) ? "q" : "source"],
                code: isLookupSource(source) ? "invalid_words" : "unknown_source",
                message: isLookupSource(source)
                  ? "Type 1 to 200 characters of plain text to look up."
                  : "There is no such source to look up in.",
              },
            ],
          };
        }
        if (running >= LOOKUPS_AT_ONCE) throw new Refusal(503, "lookup_busy");
        running++;
        const controller = new AbortController();
        const timer = setTimeout(() => {
          controller.abort();
        }, LOOKUP_TIMEOUT_MS);
        try {
          const answer = await fetchJson(get, lookupUrl(source, words), controller.signal);
          return { source, results: lookupResults(source, answer) };
        } catch (error) {
          // The source and why only: never the words or the answer's text.
          const reason =
            error instanceof Unavailable
              ? error.message
              : controller.signal.aborted
                ? "timeout"
                : "connection";
          log({ event: "authority_lookup_failed", operation: source, code: reason });
          throw new Refusal(503, "lookup_unavailable");
        } finally {
          clearTimeout(timer);
          running--;
        }
      }),
    },
  ];
}
