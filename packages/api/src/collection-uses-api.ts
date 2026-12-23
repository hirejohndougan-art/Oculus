/**
 * Uses of the collection over HTTP (S-616, D-649; service:
 * collection-uses.ts), mounted by `staffApiRoutes` behind the same session,
 * CSRF, origin, size, type and per-session rules as every staff route
 * (D-079), and loaded on first use (staff-api.ts `COLLECTION_USE_ROUTES`).
 * The service decides who may do what; every use is of the working site.
 *
 * - `GET /api/collection-uses?month=YYYY-MM` (or `?from=&to=`): `{ uses,
 *   calendar?, more, mayEdit }`, each use `{ use, siteId, version, titles,
 *   recordedBy, recordedAt, changedBy, changedAt }`.
 * - `GET /api/collection-uses/:id`: one use.
 * - `POST /api/collection-uses` `{ use }`: records one. `201`.
 * - `PUT /api/collection-uses/:id` `{ use, expectedVersion }`: changes one;
 *   `412 version_conflict` when someone changed it meanwhile.
 * - `POST /api/collection-uses/from-request` `{ submissionId, date,
 *   personId, objectIds? }`: a research request becomes a booked visit.
 *   `201`; `409 already_booked` for a request that already is one.
 * - `GET /api/collection-uses/from-request/:submissionId`: `{ useId }`, the
 *   visit a request became, or null.
 * - `GET /api/collection-uses/counts?format=csv`: finished uses per year and
 *   kind (uses, people, different objects) for grant reports, as JSON
 *   `{ counts }` or a CSV download.
 *
 * Uses are never deleted (cancel one instead). A missing use, request or
 * site, or one out of sight, answers 404. STAFF ONLY. Every value in a reply is data:
 * nothing here is rendered as markup.
 */
import { reportCsvCell } from "@oculus/core";
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** The columns of the yearly counts' CSV, in English (the grant report's own words). */
export const COUNT_COLUMNS = ["Year", "Kind of use", "Uses", "People", "Different objects"];

/** The kinds of use in a grant report's words. */
export const KIND_WORDS: Readonly<Record<string, string>> = Object.freeze({
  "research-visit": "Research visit",
  "group-visit": "Class or group visit",
  "photography-filming": "Photography or filming",
  "event-handling": "Handling for an event",
  "reproduction-request": "Reproduction request",
});

interface Failed {
  readonly ok: false;
  readonly issues: readonly { code: string }[];
}

/** A missing or unseen use, request or site answers 404; a request already booked 409. */
function missing(result: Failed, reply: OculusReply): unknown {
  if (
    result.issues.some(
      (i) => i.code === "unknown_use" || i.code === "unknown_request" || i.code === "unknown_site",
    )
  ) {
    throw new Refusal(404, "not_found");
  }
  if (result.issues.some((i) => i.code === "already_booked")) {
    reply.status(409);
    return { error: "already_booked", issues: result.issues };
  }
  return undefined;
}

function useBody(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const use = body.use;
  if (typeof use !== "object" || use === null || Array.isArray(use)) {
    throw new Refusal(400, "bad_body");
  }
  return use as Record<string, unknown>;
}

export function collectionUseApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/collection-uses",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const q = request.query;
        const query: Record<string, unknown> = {};
        for (const key of ["month", "from", "to"]) {
          const value = q[key];
          if (value === undefined) continue;
          if (typeof value !== "string") throw new Refusal(400, "invalid_query");
          query[key] = value;
        }
        const result = await service.listCollectionUses(context, query);
        if (!result.ok) return missing(result, reply) ?? refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/collection-uses/counts",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const format = request.query.format;
        if (format !== undefined && format !== "csv" && format !== "json") {
          throw new Refusal(400, "invalid_format");
        }
        const result = await service.collectionUseCounts(context);
        if (!result.ok) return missing(result, reply) ?? refused(result, reply, log);
        if (format === "csv") {
          const lines = [COUNT_COLUMNS.map((c) => reportCsvCell(c)).join(",")];
          for (const row of result.value) {
            lines.push(
              [
                String(row.year),
                KIND_WORDS[row.kind] ?? row.kind,
                String(row.uses),
                String(row.visitors),
                String(row.objects),
              ]
                .map((c) => reportCsvCell(c))
                .join(","),
            );
          }
          const bytes = new TextEncoder().encode(`${lines.join("\r\n")}\r\n`);
          return fileReply({
            body: bytes,
            size: bytes.byteLength,
            mediaType: "text/csv",
            fileName: "use-of-collections.csv",
            disposition: "attachment",
          });
        }
        return { counts: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/collection-uses/from-request",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["submissionId", "date", "personId", "objectIds"], reply);
        if (extra) return extra;
        const result = await service.bookVisitFromRequest(context, { ...body });
        if (!result.ok) return missing(result, reply) ?? refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/collection-uses/from-request/:submissionId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.useOfRequest(context, request.params.submissionId ?? "");
        if (!result.ok) return missing(result, reply) ?? refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/collection-uses/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readCollectionUse(context, request.params.id ?? "");
        if (!result.ok) return missing(result, reply) ?? refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/collection-uses",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["use"], reply);
        if (extra) return extra;
        const result = await service.addCollectionUse(context, useBody(body));
        if (!result.ok) return missing(result, reply) ?? refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/collection-uses/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["use", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.changeCollectionUse(
          context,
          request.params.id ?? "",
          useBody(body),
          body.expectedVersion,
        );
        if (!result.ok) return missing(result, reply) ?? refused(result, reply, log);
        return result.value;
      }),
    },
  ];
}
