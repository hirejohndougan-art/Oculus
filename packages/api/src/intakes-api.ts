/**
 * Intake, or object entry, over HTTP (T-168a, D-351), loaded on first use
 * (one-request mode's start-up budget). The service decides who may do
 * what (Donor relations and managers of the intake's site); another site's
 * or organization's intake and a missing one answer `404 not_found`.
 *
 * - `GET /api/intakes`: `{ intakes }`, newest first, each with `overdue`.
 * - `POST /api/intakes` `{ intake }`: a new one. `201`, `ETag: "v1"`.
 * - `GET /api/intakes/:id`: one, `ETag: "v<version>"`.
 * - `PUT /api/intakes/:id` `{ intake }` with `If-Match`: the whole intake
 *   again. A stale version is `412`.
 * - `GET /api/intakes/:id/history`: `{ versions }`, oldest first.
 * - `GET /api/records/:id/intakes`: `{ intakes }` naming the record.
 * - `POST /api/intakes/:id/accession` `{ accession, intakeVersion }`:
 *   "Accession this" (T-168d): a new accession from an open intake, and
 *   the intake marked accessioned, in one step. `201`, the accession.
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

const tag = (version: number): string => `"v${String(version)}"`;

/** An intake the person may not see answers as a missing one: 404. */
function missing(result: { readonly issues: readonly { code: string }[] }): void {
  if (result.issues.some((i) => i.code === "unknown_intake")) throw new Refusal(404, "not_found");
}

export function intakeApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/intakes",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listIntakes(context);
        return result.ok ? { intakes: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/intakes",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["intake"], reply);
        if (extra) return extra;
        const result = await service.saveIntake(context, null, body.intake, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/intakes/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readIntake(context, idOf(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/intakes/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["intake"], reply);
        if (extra) return extra;
        const result = await service.saveIntake(context, idOf(request), body.intake, {
          expectedVersion,
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/intakes/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.intakeHistory(context, idOf(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { versions: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/intakes/:id/accession",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["accession", "intakeVersion"], reply);
        if (extra) return extra;
        const result = await service.accessionIntake(context, idOf(request), body.accession ?? {}, {
          intakeVersion: body.intakeVersion,
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/intakes",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordIntakes(context, idOf(request));
        return result.ok ? { intakes: result.value } : refused(result, reply, log);
      }),
    },
  ];
}
