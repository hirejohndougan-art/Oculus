/**
 * The Authorities screen over HTTP (T-138a, D-293), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). The service decides who
 * sees what (authorities.ts there): the working site's authorities, and
 * links from records the person sees, only.
 *
 * - `GET /api/authorities?kind=&attention=&q=&after=&limit=`: `{ kind,
 *   counts, attentionCounts, authorities, next, truncated }`.
 * - `GET /api/authorities/:id/uses?after=&limit=`: `{ authority, records,
 *   next }`, the records linking to one. Another site's or organization's
 *   record, an item record and a missing one all answer `404`.
 * - `GET /api/data-cleaning?report=terms|labels&after=&limit=` (T-138e1,
 *   D-298): `{ report, entries, total, next }`, LC terms with no URI or
 *   link labels that differ, on the working site.
 *
 * Reads only; staff search's rate bucket. Every value in a reply is data:
 * nothing here is rendered as markup.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { queryNumber, queryText, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const AFTER = /^(0|[1-9][0-9]{0,5})$/;

export function authorityApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/authorities",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const kind = queryText(request, "kind");
        const attention = queryText(request, "attention");
        const query = queryText(request, "q");
        const after = queryText(request, "after");
        const limit = queryNumber(request, "limit", 100);
        if (
          (kind !== undefined && !/^[a-z]{1,20}$/.test(kind)) ||
          (attention !== undefined && !/^[a-z_]{1,20}$/.test(attention)) ||
          (after !== undefined && !AFTER.test(after)) ||
          query?.trim() === ""
        ) {
          throw new Refusal(400, "bad_query");
        }
        const result = await service.listAuthorities(context, {
          ...(kind === undefined ? {} : { kind }),
          ...(attention === undefined ? {} : { attention }),
          ...(query === undefined ? {} : { query }),
          ...(after === undefined ? {} : { after }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) return refused(result, reply, log);
        return { ...result.value, next: result.value.next ?? null };
      }),
    },
    {
      method: "GET",
      path: "/api/authorities/:id/uses",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const after = queryText(request, "after");
        const limit = queryNumber(request, "limit", 100);
        if (after !== undefined && !AFTER.test(after)) throw new Refusal(400, "bad_query");
        const result = await service.authorityUses(context, request.params.id ?? "", {
          ...(after === undefined ? {} : { after }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) return refused(result, reply, log);
        return { ...result.value, next: result.value.next ?? null };
      }),
    },
    {
      method: "GET",
      path: "/api/data-cleaning",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const report = queryText(request, "report");
        const after = queryText(request, "after");
        const limit = queryNumber(request, "limit", 100);
        if (
          (report !== undefined && report !== "terms" && report !== "labels") ||
          (after !== undefined && !AFTER.test(after))
        ) {
          throw new Refusal(400, "bad_query");
        }
        const result = await service.dataCleaning(context, {
          ...(report === undefined ? {} : { report }),
          ...(after === undefined ? {} : { after }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) return refused(result, reply, log);
        const { next, ...rest } = result.value;
        return { ...rest, next: next === undefined ? null : String(next) };
      }),
    },
  ];
}
