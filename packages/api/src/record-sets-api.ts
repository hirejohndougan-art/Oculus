/**
 * Saved sets of records over HTTP (T-147a, D-353), as saved reports are
 * (saved-reports-api.ts): `GET /api/sets` (`{ sets }`: the person's own and
 * those shared with sites they see whole), `GET /api/sets/:id` (`{ set }`,
 * with the records the reader may see and how many are hidden),
 * `PUT /api/sets/:id` `{ name, shared, contents, expectedVersion }` (201 when
 * new), `DELETE /api/sets/:id?version=N` (the owner's own). A set the person
 * may not see answers 404. Loaded on first use (staff-api.ts `RECORD_SET_ROUTES`).
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  queryNumber,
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

/** A set the person may not see answers as a missing one: 404. */
function missing(result: {
  readonly ok: false;
  readonly issues: readonly { code: string }[];
}): void {
  if (result.issues.some((i) => i.code === "unknown_set")) throw new Refusal(404, "not_found");
}

export function recordSetApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/sets",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listRecordSets(context);
        if (!result.ok) return refused(result, reply, log);
        return { sets: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/sets/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readRecordSet(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { set: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sets/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["name", "shared", "contents", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveRecordSet(context, request.params.id ?? "", body);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        if (result.value.version === 1) reply.status(201);
        return { set: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sets/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const version = queryNumber(request, "version", 2 ** 31 - 2);
        const result = await service.deleteRecordSet(context, request.params.id ?? "", version);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(204);
        return undefined;
      }),
    },
  ];
}
