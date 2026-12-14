/**
 * Custom working stages over HTTP (T-193, D-470): `GET /api/stage-sets`
 * (`{ sets }`, each with how many records of the reader's sites wait in
 * each stage), `PUT /api/stage-sets/:id` `{ definition, expectedVersion }`
 * (201 when new; system managers only), `DELETE /api/stage-sets/:id?version=N`,
 * `GET /api/stage-sets/:id/queue?stages=a,b&mine=true&after=&limit=`
 * (`{ records, next? }`), `GET /api/records/:id/stage` (`{ stage }`: the
 * record's stage, the set it uses, the moves the person may make and its
 * last moves), `POST /api/records/:id/stage` `{ from, to, note? }`, and
 * `POST /api/sets/:id/batch-stage` `{ to, note?, after? }` (a saved set's
 * records, up to 100 a call). A record, stage set or saved set the person
 * may not see answers 404. Loaded on first use (staff-api.ts
 * `WORK_STAGE_ROUTES`).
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

const MISSING = new Set(["unknown_stage_set", "unknown_set"]);

/** A stage set or saved set the person may not see answers as a missing one: 404. */
function missing(result: {
  readonly ok: false;
  readonly issues: readonly { code: string }[];
}): void {
  if (result.issues.length > 0 && result.issues.every((i) => MISSING.has(i.code))) {
    throw new Refusal(404, "not_found");
  }
}

export function workStageApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/stage-sets",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listStageSets(context);
        if (!result.ok) return refused(result, reply, log);
        return { sets: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/stage-sets/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["definition", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveStageSet(context, request.params.id ?? "", body);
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
      path: "/api/stage-sets/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const version = queryNumber(request, "version", 2 ** 31 - 2);
        const result = await service.deleteStageSet(context, request.params.id ?? "", version);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(204);
        return undefined;
      }),
    },
    {
      method: "GET",
      path: "/api/stage-sets/:id/queue",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const stages = queryText(request, "stages");
        const mine = queryText(request, "mine");
        if (mine !== undefined && mine !== "true" && mine !== "false") {
          throw new Refusal(400, "bad_query");
        }
        const after = queryText(request, "after");
        const limit = queryNumber(request, "limit", 100);
        const result = await service.stageQueue(context, request.params.id ?? "", {
          ...(stages === undefined ? {} : { stages: stages === "" ? [] : stages.split(",") }),
          ...(mine === undefined ? {} : { mine: mine === "true" }),
          ...(after === undefined ? {} : { after }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/stage",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordStage(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return { stage: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/stage",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["from", "to", "note"], reply);
        if (extra) return extra;
        const result = await service.moveRecordStage(context, request.params.id ?? "", body);
        if (!result.ok) return refused(result, reply, log);
        return { stage: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sets/:id/batch-stage",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["to", "note", "after"], reply);
        if (extra) return extra;
        const result = await service.batchMoveStage(context, request.params.id ?? "", body);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
  ];
}
