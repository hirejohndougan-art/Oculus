/**
 * Merging authorities over HTTP (T-138d1, D-315):
 *
 * - `POST /api/authorities/:id/merge` `{ mergedId, keptVersion, mergedVersion }`:
 *   merges `mergedId` into the authority `:id` (the kept one).
 * - `POST /api/authority-merges/:id/undo`: undoes a merge while nothing it
 *   changed has changed since.
 *
 * The service checks who may and everything else (D-074: what the person
 * can't see is never named). Counted as writes.
 */
import type { RecordService } from "@oculus/service";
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

export function authorityMergeApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "POST",
      path: "/api/authorities/:id/merge",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["mergedId", "keptVersion", "mergedVersion"], reply);
        if (extra) return extra;
        const result = await service.mergeAuthorities(context, {
          keptId: request.params.id ?? "",
          mergedId: body.mergedId,
          keptVersion: body.keptVersion,
          mergedVersion: body.mergedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/authority-merges/:id/undo",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        // No body needed; one sent must be empty.
        if (request.body !== undefined) {
          const extra = onlyKeys(objectBody(request), [], reply);
          if (extra) return extra;
        }
        const result = await service.undoAuthorityMerge(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
  ];
}
