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
 * - `GET /api/next-number?field=&start=` (S-3090): `{ value }`, the number
 *   to fill in, `{ example }` when its start must be typed first, or `{}`.
 * - `GET /api/name-groups?template=&text=&link=&all=1&after=&limit=`
 *   (T-138e2, D-318): `{ groups, next, truncated, linkKinds }`, names
 *   typed in a text field grouped by likely match. Reads only: the admin
 *   links a group through the ordinary record routes.
 *
 * - `GET /api/collections?q=&after=&limit=&targets=1` (S-310, D-341):
 *   `{ collections, next }`, the working site's units filed in nothing with
 *   what is below each; with `targets=1`, every unit but items (the move
 *   picker), without counts.
 * - `GET /api/collections/:id/parts?after=&limit=` (S-310): `{ unit, path,
 *   parts, next }` (`unit` and `path` on the first page only). Another
 *   site's or organization's record, a non-unit and a missing one all
 *   answer `404`. Making a collection or a part and moving a unit go
 *   through the ordinary record routes, with every check they make.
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
    {
      // The first-time path's term suggestions (S-576): terms already used
      // in a field on the working site, and the built-in starter list.
      method: "GET",
      path: "/api/term-suggestions",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const field = queryText(request, "field");
        const vocabulary = queryText(request, "vocabulary");
        const words = queryText(request, "words");
        if (field === undefined) throw new Refusal(400, "bad_query");
        const result = await service.termSuggestions(context, {
          field,
          ...(vocabulary === undefined ? {} : { vocabulary }),
          ...(words === undefined ? {} : { words }),
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      // The next ID number for a plain text field, from those in use (S-3090).
      method: "GET",
      path: "/api/next-number",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const field = queryText(request, "field");
        const start = queryText(request, "start");
        if (field === undefined) throw new Refusal(400, "bad_query");
        const result = await service.nextNumber(context, {
          field,
          ...(start === undefined ? {} : { start }),
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/name-groups",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const templateKey = queryText(request, "template");
        const textField = queryText(request, "text");
        const linkField = queryText(request, "link");
        const all = queryText(request, "all");
        const after = queryText(request, "after");
        const limit = queryNumber(request, "limit", 100);
        const key = /^[a-z][a-z0-9_-]{0,63}$/;
        if (
          templateKey === undefined ||
          textField === undefined ||
          linkField === undefined ||
          !key.test(templateKey) ||
          !key.test(textField) ||
          !key.test(linkField) ||
          (all !== undefined && all !== "1") ||
          (after !== undefined && !AFTER.test(after))
        ) {
          throw new Refusal(400, "bad_query");
        }
        const result = await service.nameGroups(context, {
          templateKey,
          textField,
          linkField,
          onlyUnlinked: all !== "1",
          ...(after === undefined ? {} : { after }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) return refused(result, reply, log);
        return { ...result.value, next: result.value.next ?? null };
      }),
    },
    // The Collections screen (S-310, D-341): here, not a module of its own, to
    // keep one-request start-up within its budget (S-188b).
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
