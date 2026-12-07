/**
 * The Collections screen over HTTP (S-310, D-341), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). The service decides who
 * sees what (collections.ts there): the working site's archival units, and
 * counts and paths from units the person sees, only.
 *
 * - `GET /api/collections?q=&after=&limit=&targets=1`: `{ collections,
 *   next }`, the units filed under nothing with what is below each; with
 *   `targets=1`, every unit but items (the move picker), without counts.
 * - `GET /api/collections/:id/parts?after=&limit=`: `{ unit, path, parts,
 *   next }` (`unit` and `path` on the first page only). Another site's or
 *   organization's record, a record that isn't a unit and a missing one all
 *   answer `404`.
 *
 * Reads only; staff search's rate bucket. Making a collection or a part and
 * moving a unit go through the ordinary record routes (`POST /api/records`,
 * `PUT /api/records/:id`), with every check they make. Every value in a
 * reply is data: nothing here is rendered as markup.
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

export function collectionApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/collections",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const query = queryText(request, "q");
        const after = queryText(request, "after");
        const targets = queryText(request, "targets");
        const limit = queryNumber(request, "limit", 50);
        if (
          (after !== undefined && !AFTER.test(after)) ||
          (targets !== undefined && targets !== "1") ||
          query?.trim() === ""
        ) {
          throw new Refusal(400, "bad_query");
        }
        const result = await service.listCollections(context, {
          ...(query === undefined ? {} : { query }),
          ...(after === undefined ? {} : { after }),
          ...(limit === undefined ? {} : { limit }),
          ...(targets === "1" ? { targets: true } : {}),
        });
        if (!result.ok) return refused(result, reply, log);
        return { ...result.value, next: result.value.next ?? null };
      }),
    },
    {
      method: "GET",
      path: "/api/collections/:id/parts",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const after = queryText(request, "after");
        const limit = queryNumber(request, "limit", 50);
        if (after !== undefined && !AFTER.test(after)) throw new Refusal(400, "bad_query");
        const result = await service.collectionParts(context, request.params.id ?? "", {
          ...(after === undefined ? {} : { after }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) return refused(result, reply, log);
        return { ...result.value, next: result.value.next ?? null };
      }),
    },
  ];
}
