/**
 * Relationship types over HTTP (T-155b1, D-318), mounted by
 * `staffApiRoutes` behind the staff routes' session, CSRF and origin rules.
 *
 * - `GET /api/relationship-types`: `{ types }`, each `{ type, version }`.
 * - `PUT /api/relationship-types/:key` `{ type }`: `If-None-Match: *` for a
 *   new one, `If-Match: "v<version>"` to change one. `catalog.definitions`
 *   only (system managers). A type is never deleted.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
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

export function relationshipTypeApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/relationship-types",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listRelationshipTypes(context);
        return result.ok ? { types: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/relationship-types/:key",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const none = request.headers["if-none-match"];
        let expectedVersion: number;
        if (none !== undefined) {
          if (none !== "*" || request.headers["if-match"] !== undefined) {
            throw new Refusal(400, "bad_if_match");
          }
          expectedVersion = 0;
        } else {
          expectedVersion = ifMatchVersion(request);
        }
        const body = objectBody(request);
        const extra = onlyKeys(body, ["type"], reply);
        if (extra) return extra;
        const result = await service.saveRelationshipType(
          context,
          request.params.key ?? "",
          body.type,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        if (expectedVersion === 0) reply.status(201);
        return result.value;
      }),
    },
  ];
}
