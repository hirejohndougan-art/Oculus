/**
 * Inventory checks over HTTP (T-148a, D-501): `GET /api/inventories` (`{ inventories }`: those
 * of the sites the person sees whole), `POST /api/inventories` `{ siteId, name, scope }` (201, `{ inventory }`
 * with its entries), `GET /api/inventories/:id`, `POST /api/inventories/:id/marks`
 * `{ recordId, action: "found" | "missing" | "undo", locationId?, note? }`,
 * `POST /api/inventories/:id/finish` `{ expectedVersion, confirm: true, applyMoves? }`, and
 * `GET /api/missing-records` (`{ missing }`; `?details=1` adds each one's ID number and first
 * picture, S-3220; `?record=<id>` for one record adds `mayMark`): records flagged missing.
 * `POST /api/missing-records` `{ recordId, missing, note? }` marks one missing, or found again
 * (S-3210), and answers as `?record=` does. An inventory the person may not see answers 404.
 * Loaded on first use (staff-api.ts `INVENTORY_ROUTES`).
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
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

/** An inventory the person may not see answers as a missing one: 404. */
function missing(result: {
  readonly ok: false;
  readonly issues: readonly { code: string }[];
}): void {
  if (result.issues.some((i) => i.code === "unknown_inventory"))
    throw new Refusal(404, "not_found");
}

export function inventoryApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/inventories",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listInventories(context);
        if (!result.ok) return refused(result, reply, log);
        return { inventories: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/inventories",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["siteId", "name", "scope"], reply);
        if (extra) return extra;
        const result = await service.startInventory(context, body);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return { inventory: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/inventories/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readInventory(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { inventory: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/inventories/:id/marks",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["recordId", "action", "locationId", "note"], reply);
        if (extra) return extra;
        const result = await service.markInventoryRecord(context, request.params.id ?? "", body);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { inventory: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/inventories/:id/finish",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["expectedVersion", "confirm", "applyMoves"], reply);
        if (extra) return extra;
        const result = await service.finishInventory(context, request.params.id ?? "", body);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { inventory: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/missing-records",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const one = request.query.record;
        if (typeof one === "string" && one !== "") {
          const result = await service.recordMissing(context, one);
          return result.ok ? result.value : refused(result, reply, log);
        }
        const result =
          request.query.details === "1"
            ? await service.missingDetails(context)
            : await service.missingRecords(context);
        if (!result.ok) return refused(result, reply, log);
        return { missing: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/missing-records",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["recordId", "missing", "note"], reply);
        if (extra) return extra;
        const result = await service.markMissing(context, body);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
