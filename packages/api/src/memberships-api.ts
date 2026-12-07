/**
 * Membership levels and memberships over HTTP (T-142b, D-338). The service
 * says who may do what (memberships.ts there): levels are read with
 * `donors.view` (their dues only with `finances.view`) and changed by system
 * managers; an agent's memberships are read with `donors.view` and saved
 * with `donors.edit`, where the agent is within the person's donor sites.
 * An agent or membership out of reach, another organization's and a missing
 * one all answer `404` when read or changed; making a membership for such an
 * agent answers `422` `unknown_agent`, the same for each.
 *
 * - `GET /api/membership-levels`: `{ levels }`, each `{ level, version, updatedAt }`.
 * - `POST /api/membership-levels` `{ key, level }`: a new level. `201`, `ETag: "v1"`.
 * - `PUT /api/membership-levels/:key` `{ level }` with `If-Match`: the whole
 *   level again. A stale version is `412`.
 * - `GET /api/records/:id/memberships`: `{ memberships }`, an agent's, newest
 *   joined first.
 * - `POST /api/memberships` `{ membership }`: a new one. `201`, `ETag: "v1"`,
 *   `Location`.
 * - `PUT /api/memberships/:id` `{ membership }` with `If-Match`: the whole
 *   membership again (its member never changes).
 * - `GET /api/memberships/:id/history`: `{ versions }`, oldest first.
 *
 * STAFF ONLY. Every value in a reply is data: nothing here is rendered as markup.
 */
import type { RecordService } from "@oculus/service";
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

export function membershipApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/membership-levels",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listMembershipLevels(context);
        return result.ok ? { levels: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/membership-levels",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["key", "level"], reply);
        if (extra) return extra;
        const result = await service.saveMembershipLevel(context, body.key, body.level, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/membership-levels/:key",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["level"], reply);
        if (extra) return extra;
        const result = await service.saveMembershipLevel(
          context,
          request.params.key ?? "",
          body.level,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/memberships",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listMemberships(context, idOf(request));
        return result.ok ? { memberships: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/memberships",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["membership"], reply);
        if (extra) return extra;
        const result = await service.saveMembership(context, null, body.membership, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/memberships/${result.value.membership.id}`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/memberships/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["membership"], reply);
        if (extra) return extra;
        const result = await service.saveMembership(context, idOf(request), body.membership, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/memberships/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.membershipHistory(context, idOf(request));
        return result.ok ? { versions: result.value } : refused(result, reply, log);
      }),
    },
  ];
}
