/**
 * Storage locations, containers and moves over HTTP (T-133b, D-290, on
 * T-018d's service, D-040 and D-115), mounted by `staffApiRoutes` behind the
 * same session, CSRF, origin, size, type and per-session rules as every
 * staff route (D-079). The service decides who may do what (storage.ts
 * there); another organization's location, profile, barcode or record
 * answers `404 not_found` like a missing one. STAFF ONLY: nothing here is
 * served by a public site, and nothing in a reply is rendered as markup.
 *
 * - `GET /api/storage`: `{ levels, levelsVersion, locations, profiles }`,
 *   each location and profile with its version.
 * - `PUT /api/storage/levels` `{ levels }`: `If-None-Match: *` the first
 *   time (while core's defaults apply), then `If-Match: "v<version>"`.
 *   System managers only.
 * - `POST /api/storage/locations` `{ location }`: a new location or
 *   container. `201` and `ETag`. A container's type, indicator,
 *   barcode and profile are fields of the location.
 * - `PUT /api/storage/locations/:id` `{ location }` with `If-Match`: the
 *   whole location again (send every field read, or it is cleared).
 *   Moving a box to another shelf is a change of its `parentId`.
 * - `POST /api/storage/location-changes` `{ changes }`: many locations
 *   changed in one save (T-133f1), each `{ locationId, expectedVersion,
 *   location }`, all or none: `{ locations }` with their new versions.
 * - `POST /api/storage/text-links` `{ link: { placeId, recordId, movedOn,
 *   apply } }`: box and folder text into containers (T-133e3): `{ applied,
 *   made, placed, unplaced }`; `apply: false` only says what it would do.
 * - `POST /api/storage/merges` `{ merge: { from, into, movedOn, note? } }`:
 *   empty one container into another (T-133f1): `{ moved, rehoused }`.
 * - `GET /api/storage/locations/:id/contents[?within=true]`: what is in it
 *   ("what's in this box?"): `{ location, label, profile, inside, records }`.
 * - `GET /api/storage/barcodes/:barcode`: the container with that barcode,
 *   `{ location, version, label }`, compared ignoring case.
 * - `POST /api/storage/profiles` `{ profile }`, `PUT
 *   /api/storage/profiles/:id` `{ profile }` with `If-Match`: container
 *   profiles.
 * - `POST /api/storage/moves` `{ move }`: one record to one location, with
 *   an optional `position` in it. `201` and the move as written down.
 * - `GET /api/storage/overdue`: `{ records }`, the whereabouts of what is
 *   past its expected return.
 * - `GET /api/records/:id/storage`: `{ whereabouts, history }`.
 * - `GET /api/records/:id/extent`: calculate extent (T-133f3): `{ containers,
 *   withoutProfile, cubicFeet, notInContainers, draft }` for the record and
 *   everything filed under it.
 */
import { issue } from "@oculus/core";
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

/** `If-None-Match: *` for the first save (version 0), else `If-Match`. */
function firstOrMatch(request: OculusRequest): number {
  const none = request.headers["if-none-match"];
  const match = request.headers["if-match"];
  if (none !== undefined) {
    if (match !== undefined || none !== "*") throw new Refusal(400, "bad_if_match");
    return 0;
  }
  return ifMatchVersion(request);
}

/**
 * A container profile named in a location's body that isn't there is a
 * problem with the location (422), where one in the address is 404.
 */
function locationRefused(
  result: Parameters<typeof refused>[0],
  reply: OculusReply,
  log: (record: ApiLogRecord) => void,
): unknown {
  if (result.issues.some((i) => i.code === "unknown_profile")) {
    reply.status(422);
    return {
      error: "invalid",
      issues: result.issues.map((i) =>
        i.code === "unknown_profile" ? issue(["location", ...i.path], i.code, i.message) : i,
      ),
    };
  }
  return refused(result, reply, log);
}

export function storageApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const id = (request: OculusRequest): string => request.params.id ?? "";

  return [
    {
      method: "GET",
      path: "/api/storage",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.readStorage(context);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/storage/levels",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = firstOrMatch(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["levels"], reply);
        if (extra) return extra;
        const result = await service.saveStorageLevels(
          context,
          { levels: body.levels },
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/storage/locations",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["location"], reply);
        if (extra) return extra;
        const result = await service.saveStorageLocation(context, null, body.location, {
          expectedVersion: 0,
        });
        if (!result.ok) return locationRefused(result, reply, log);
        // No Location header: a location is read in GET /api/storage or through its contents.
        reply.status(201).header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/storage/locations/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["location"], reply);
        if (extra) return extra;
        const result = await service.saveStorageLocation(context, id(request), body.location, {
          expectedVersion,
        });
        if (!result.ok) return locationRefused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/storage/location-changes",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["changes"], reply);
        if (extra) return extra;
        const result = await service.saveStorageLocations(context, body.changes);
        if (!result.ok) return locationRefused(result, reply, log);
        return { locations: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/storage/text-links",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["link"], reply);
        if (extra) return extra;
        const result = await service.linkContainerText(context, body.link);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/storage/merges",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["merge"], reply);
        if (extra) return extra;
        const result = await service.mergeContainers(context, body.merge);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/storage/locations/:id/contents",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const within = request.query.within;
        if (within !== undefined && within !== "true" && within !== "false") {
          throw new Refusal(400, "bad_query");
        }
        const result = await service.containerContents(context, id(request), {
          within: within === "true",
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/storage/barcodes/:barcode",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.findByBarcode(context, request.params.barcode ?? "");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/storage/profiles",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["profile"], reply);
        if (extra) return extra;
        const result = await service.saveContainerProfile(context, null, body.profile, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/storage/profiles/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["profile"], reply);
        if (extra) return extra;
        const result = await service.saveContainerProfile(context, id(request), body.profile, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/storage/moves",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["move"], reply);
        if (extra) return extra;
        const result = await service.recordMove(context, body.move);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/storage/overdue",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.overdueReturns(context);
        return result.ok ? { records: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/extent",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.calculateExtent(context, id(request));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/storage",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordStorage(context, id(request));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
