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
 *
 * **Books (T-149b, D-476):** `GET /api/book-lookup?isbn=<isbn>` (`{ book }`:
 * the library-book form's title and fields, or 404 `not_found`) and
 * `GET /api/book-lookup?title=<words>` (`{ results }`, up to 10, each with
 * an ISBN to look up whole when it lists one), asking Open Library
 * (`openlibrary.org`), or with `source=loc` the Library of Congress's catalog
 * (`lx2.loc.gov`, S-484, D-714: MARCXML, and each title result holds its whole
 * `book`, as an old one has no ISBN to ask by), under the same switch, limits and log as the
 * authority look-ups. The ISBN is checked before anything is sent.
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

/** An answer's bytes, when it is of the type `kind` and small enough. */
async function fetchBytes(
  get: HttpGet,
  url: URL,
  signal: AbortSignal,
  kind: { readonly accept: string; readonly type: RegExp },
  hosts: readonly string[],
  maxBytes: number,
): Promise<Buffer> {
  if (url.protocol !== "https:" || url.port !== "" || !hosts.includes(url.hostname)) {
    throw new Unavailable("host");
  }
  const reply = await get(
    url,
    { accept: kind.accept, "user-agent": "Oculus (collections software)" },
    signal,
  );
  try {
    // No redirect is followed: a source that moves answers "unavailable".
    if (reply.status !== 200) throw new Unavailable(`status ${String(reply.status)}`);
    const type = reply.header("content-type") ?? "";
    if (!kind.type.test(type)) throw new Unavailable("type");
    const parts: Buffer[] = [];
    let size = 0;
    for await (const chunk of reply.body) {
      size += chunk.length;
      if (size > maxBytes) throw new Unavailable("too big");
      parts.push(chunk);
    }
    return Buffer.concat(parts);
  } finally {
    reply.close();
  }
}

const JSON_REPLY = {
  accept: "application/json",
  type: /^application\/(?:[a-z.-]*\+)?json\s*(?:;|$)/i,
} as const;
const XML_REPLY = {
  accept: "application/xml, text/xml",
  type: /^(?:application|text)\/(?:[a-z.-]*\+)?xml\s*(?:;|$)/i,
} as const;

async function fetchJson(
  get: HttpGet,
  url: URL,
  signal: AbortSignal,
  hosts: readonly string[] = LOOKUP_HOSTS,
  maxBytes: number = MAX_LOOKUP_REPLY_BYTES,
): Promise<unknown> {
  const bytes = await fetchBytes(get, url, signal, JSON_REPLY, hosts, maxBytes);
  try {
    return JSON.parse(bytes.toString("utf8")) as unknown;
  } catch {
    throw new Unavailable("not json");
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
    {
      method: "GET",
      path: "/api/book-lookup",
      handler: signedIn("search", false, async (request, reply) => {
        if (!enabled) throw new Refusal(404, "lookups_off");
        // Books (T-149b) are loaded with the first book look-up, never at start-up.
        const {
          BOOK_LOOKUP_HOST,
          MAX_BOOK_REPLY_BYTES,
          bookFromOpenLibrary,
          bookLookupUrl,
          bookQuery,
          bookResults,
        } = await import("@oculus/core/library-books");
        const query = bookQuery(queryText(request, "isbn"), queryText(request, "title"));
        if (query === undefined) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              {
                path: [queryText(request, "isbn") === undefined ? "title" : "isbn"],
                code: "invalid_query",
                message: "Type a valid ISBN, or 1 to 200 characters of a title.",
              },
            ],
          };
        }
        const source = queryText(request, "source") ?? "openlibrary";
        if (source !== "openlibrary" && source !== "loc") {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              {
                path: ["source"],
                code: "unknown_source",
                message: "There is no such source to look up in.",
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
        let answer: unknown;
        let loc: { results: unknown } | { book: unknown } | undefined;
        try {
          if (source === "loc") {
            // MARC and the XML reader, loaded only for this source (S-484).
            const marc = await import("@oculus/core/marc");
            const books = marc.locBooks(
              await fetchBytes(
                get,
                marc.locBookUrl(query),
                controller.signal,
                XML_REPLY,
                [marc.LOC_BOOK_HOST],
                MAX_BOOK_REPLY_BYTES,
              ),
            );
            if (!books.ok) throw new Unavailable(books.issues[0]?.code ?? "not xml");
            loc =
              "title" in query
                ? { results: marc.locBookResults(books.value) }
                : { book: marc.locBookWithIsbn(books.value, query.isbn) };
          } else {
            answer = await fetchJson(
              get,
              bookLookupUrl(query),
              controller.signal,
              [BOOK_LOOKUP_HOST],
              MAX_BOOK_REPLY_BYTES,
            );
          }
        } catch (error) {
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
        if (loc !== undefined) {
          if ("book" in loc && loc.book === undefined) throw new Refusal(404, "not_found");
          return loc;
        }
        if ("title" in query) return { results: bookResults(answer) };
        const book = bookFromOpenLibrary(answer, query.isbn);
        if (book === undefined) throw new Refusal(404, "not_found");
        return { book };
      }),
    },
  ];
}
