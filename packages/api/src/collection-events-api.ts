/**
 * Collection management events over HTTP (T-159a, D-331), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). The service decides who
 * may do what (collection-events.ts there).
 *
 * - `GET /api/records/:id/events`: `{ events }`, each `{ event, recordedBy,
 *   recordedAt }`, the most recent first.
 * - `POST /api/records/:id/events` `{ event }`: adds one (the record comes
 *   from the address; a `recordId` in the body is refused). `201` and the
 *   event as stored. Events are never changed.
 *
 * Every value in a reply is data: nothing here is rendered as markup.
 */
import { issue } from "@oculus/core";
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

export function collectionEventApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/records/:id/events",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.collectionEvents(context, request.params.id ?? "");
        return result.ok ? { events: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/events",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["event"], reply);
        if (extra) return extra;
        const event = body.event;
        if (typeof event !== "object" || event === null || Array.isArray(event)) {
          throw new Refusal(400, "bad_body");
        }
        if (Object.hasOwn(event, "recordId")) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["event", "recordId"],
                "unknown_property",
                "The record is the one in the address; leave recordId out of the event.",
              ),
            ],
          };
        }
        const result = await service.addCollectionEvent(context, {
          ...(event as Record<string, unknown>),
          recordId: request.params.id ?? "",
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
  ];
}
