/**
 * Saved sets of records over HTTP (T-147a, D-353), as saved reports are
 * (saved-reports-api.ts): `GET /api/sets` (`{ sets }`: the person's own and
 * those shared with sites they see whole), `GET /api/sets/:id` (`{ set }`,
 * with the records the reader may see and how many are hidden),
 * `PUT /api/sets/:id` `{ name, shared, contents, expectedVersion }` (201 when
 * new), `DELETE /api/sets/:id?version=N` (the owner's own). A set the person
 * may not see answers 404. Loaded on first use (staff-api.ts `RECORD_SET_ROUTES`).
 *
 * Batch editing a set (T-147b, record-batch.ts): `POST /api/sets/:id/batch-edit/preview`
 * `{ edits, after? }` (a page of the set's records with what would change),
 * `POST /api/sets/:id/batch-edit/apply` `{ edits, records: [{ id, version }], reason? }`
 * (each saved through the ordinary save, or proposed where review holds it),
 * `POST /api/sets/:id/batch-edit/undo` `{ steps, reason?, confirmMadePublic? }`.
 * Batch publish or withdraw (T-147c1): `POST /api/sets/:id/batch-state/preview`
 * `{ action, after? }` and `POST /api/sets/:id/batch-state/apply`
 * `{ action, records: [{ id, version }], confirm: true, reason? }`.
 * Batch filing in or taking out of a collection (T-147c2a):
 * `POST /api/sets/:id/batch-file/preview` `{ action: "file" | "take", collectionId, after? }`
 * and `POST /api/sets/:id/batch-file/apply` `{ action, collectionId, records, reason? }`;
 * undone with `…/batch-edit/undo` (each step is an ordinary restore).
 * Batch moving into a box or out of one (T-147c2b):
 * `POST /api/sets/:id/batch-box/preview` `{ action: "into" | "out", containerId, after? }`
 * and `POST /api/sets/:id/batch-box/apply`
 * `{ action, containerId, to?, movedOn, position?, records: [id], reason? }`.
 * Batch adding to or taking from an exhibition (T-147c2c):
 * `POST /api/sets/:id/batch-exhibition/preview` `{ action: "add" | "take", exhibitionId, after? }`
 * (with the exhibition's `version`) and `POST /api/sets/:id/batch-exhibition/apply`
 * `{ action, exhibitionId, expectedVersion, records: [id] }` (one save of the exhibition).
 *
 * Records ticked in the Items list, with no set (S-3510, record-picks.ts):
 * `POST /api/picked-records` `{ action, recordIds, check?, confirm?, … }` and
 * `POST /api/picked-records/undo` `{ steps }`.
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import {
  batchLimitsFor,
  applyBatchBox,
  applyBatchEdit,
  applyBatchFile,
  applyBatchShow,
  applyBatchState,
  previewBatchBox,
  previewBatchEdit,
  previewBatchFile,
  previewBatchShow,
  previewBatchState,
  undoBatchEdit,
} from "./record-batch.js";
import { changePicked, undoPicked } from "./record-picks.js";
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
  /** How Oculus is served: how many records a batch call takes (S-424, D-410). */
  readonly servingMode?: string | undefined;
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

/** A batch step with this install's limits (S-424). */
type Step<T> = (
  service: RecordService,
  context: Parameters<typeof applyBatchEdit>[1],
  setId: string,
  input: unknown,
) => Promise<T>;

export function recordSetApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const limits = batchLimitsFor(shared.servingMode);
  const withLimits =
    <T>(
      work: (...args: [...Parameters<Step<T>>, ReturnType<typeof batchLimitsFor>]) => Promise<T>,
    ): Step<T> =>
    (service, context, setId, input) =>
      work(service, context, setId, input, limits);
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
    ...(
      [
        // A preview reads and dry-runs a page of records (the install's per-call limit, S-425): the write bucket, not "check".
        ["preview", "write", withLimits(previewBatchEdit)],
        ["apply", "write", withLimits(applyBatchEdit)],
        ["undo", "write", withLimits(undoBatchEdit)],
      ] as const
    ).map(([step, bucket, work]): OculusRoute => ({
      method: "POST",
      path: `/api/sets/:id/batch-edit/${step}`,
      handler: signedIn(bucket, true, async (request, reply, { context }) => {
        const result = await work(service, context, request.params.id ?? "", objectBody(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    })),
    ...(
      [
        // A preview reads the set and up to ten records: the write bucket, as batch edits.
        ["preview", "write", withLimits(previewBatchState)],
        ["apply", "write", withLimits(applyBatchState)],
      ] as const
    ).map(([step, bucket, work]): OculusRoute => ({
      method: "POST",
      path: `/api/sets/:id/batch-state/${step}`,
      handler: signedIn(bucket, true, async (request, reply, { context }) => {
        const result = await work(service, context, request.params.id ?? "", objectBody(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    })),
    ...(
      [
        // A preview reads the set, the collection and up to ten records, each dry-run saved.
        ["preview", "write", previewBatchFile],
        ["apply", "write", withLimits(applyBatchFile)],
      ] as const
    ).map(([step, bucket, work]): OculusRoute => ({
      method: "POST",
      path: `/api/sets/:id/batch-file/${step}`,
      handler: signedIn(bucket, true, async (request, reply, { context }) => {
        const result = await work(service, context, request.params.id ?? "", objectBody(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    })),
    ...(
      [
        // A preview reads the set, the storage and up to ten records' whereabouts.
        ["preview", "write", previewBatchBox],
        ["apply", "write", applyBatchBox],
      ] as const
    ).map(([step, bucket, work]): OculusRoute => ({
      method: "POST",
      path: `/api/sets/:id/batch-box/${step}`,
      handler: signedIn(bucket, true, async (request, reply, { context }) => {
        const result = await work(service, context, request.params.id ?? "", objectBody(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    })),
    ...(
      [
        ["preview", "write", previewBatchShow],
        ["apply", "write", applyBatchShow],
      ] as const
    ).map(([step, bucket, work]): OculusRoute => ({
      method: "POST",
      path: `/api/sets/:id/batch-exhibition/${step}`,
      handler: signedIn(bucket, true, async (request, reply, { context }) => {
        const result = await work(service, context, request.params.id ?? "", objectBody(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    })),
    ...(
      [
        ["/api/picked-records", changePicked],
        ["/api/picked-records/undo", undoPicked],
      ] as const
    ).map(([path, work]): OculusRoute => ({
      method: "POST",
      path,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await work(service, context, objectBody(request), limits);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    })),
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
