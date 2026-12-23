/**
 * The use of collections log over HTTP (S-616, D-649), loaded on first use
 * (one-request mode's start-up budget). Staff only, behind a signed-in
 * session; who may read or change a use is the service's check
 * (researchers.view and researchers.edit on the use's site). A use out of the
 * person's sites, another organization's and a missing one answer the same
 * `404 not_found`.
 *
 * - `GET /api/collection-uses[?siteId=…&kind=…&status=…&from=…&to=…&before=<day>~<id>]`:
 *   `{ uses, next }`, the latest day first; `next` (or null) goes back as
 *   `before`.
 * - `POST /api/collection-uses` `{ use }`: a new one. `201`, `ETag: "v1"`.
 * - `GET /api/collection-uses/:id`: `{ use, history, canChange }`, `ETag`.
 * - `PUT /api/collection-uses/:id` `{ use }` with `If-Match`: the whole use
 *   again. A stale version is `412`.
 * - `DELETE /api/collection-uses/:id`: one entered by mistake.
 * - `GET /api/collection-use-calendar?siteId=…&month=YYYY-MM`: `{ uses, more }`,
 *   the month's, cancelled ones left out.
 * - `GET /api/collection-use-years?from=YYYY&to=YYYY[&siteId=…]`: `{ years }`,
 *   finished uses counted by year and kind, for a grant report.
 * - `POST /api/sites/:id/submissions/:submissionId/visit` `{ visit: { date,
 *   startsAt?, researcherId? | addResearcher: true, objectIds? } }`: a
 *   visitor's research request becomes a booked visit. `201`.
 *
 * Every value is data, drawn as text by the admin. Private data about real
 * people: never cached (the server's staff replies are `no-store`).
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
  queryText,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const tag = (version: number): string => `"v${String(version)}"`;

/** `?before=<day>~<id>`: a page's place, as `next` gives it; checked by the service. */
function cursor(value: string | undefined): { date: string; id: string } | undefined {
  if (value === undefined) return undefined;
  const at = value.indexOf("~");
  if (at < 1 || at === value.length - 1) throw new Refusal(400, "bad_query");
  return { date: value.slice(0, at), id: value.slice(at + 1) };
}

function yearOf(request: OculusRequest, name: string): number {
  const value = queryText(request, name);
  if (value === undefined || !/^[1-9][0-9]{3}$/.test(value)) throw new Refusal(400, "bad_query");
  return Number(value);
}

export function collectionUseApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/collection-uses",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const filter: Record<string, unknown> = {};
        for (const key of ["siteId", "kind", "status", "from", "to"]) {
          const value = queryText(request, key);
          if (value !== undefined) filter[key] = value;
        }
        const before = cursor(queryText(request, "before"));
        const result = await service.collectionUses(context, {
          ...filter,
          ...(before === undefined ? {} : { before }),
        });
        if (!result.ok) return refused(result, reply, log);
        const { uses, next } = result.value;
        return { uses, next: next === null ? null : `${next.date}~${next.id}` };
      }),
    },
    {
      method: "POST",
      path: "/api/collection-uses",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["use"], reply);
        if (extra) return extra;
        const result = await service.addCollectionUse(context, body.use);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.use.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/collection-uses/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.collectionUse(context, idOf(request));
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.use.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/collection-uses/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["use"], reply);
        if (extra) return extra;
        const result = await service.updateCollectionUse(context, idOf(request), body.use, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.use.version));
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/collection-uses/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.deleteCollectionUse(context, idOf(request));
        return result.ok ? { deleted: true } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/collection-use-calendar",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.collectionUseMonth(context, {
          siteId: queryText(request, "siteId"),
          month: queryText(request, "month"),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/collection-use-years",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const siteId = queryText(request, "siteId");
        const result = await service.collectionUseYears(context, {
          ...(siteId === undefined ? {} : { siteId }),
          from: yearOf(request, "from"),
          to: yearOf(request, "to"),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/submissions/:submissionId/visit",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["visit"], reply);
        if (extra) return extra;
        const result = await service.bookVisitFromRequest(
          context,
          idOf(request),
          request.params.submissionId ?? "",
          body.visit,
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.use.version));
        return result.value;
      }),
    },
  ];
}
