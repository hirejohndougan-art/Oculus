/**
 * Loans and condition checks over HTTP (T-076a, D-191, on D-118), mounted
 * by `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). The service decides who
 * may do what (loans.ts there): a loan is read by people who may view every
 * record it names and changed by people who may edit them; another
 * organization's loan, one that names a record out of the person's sight
 * and a missing one all answer `404 not_found`, with nothing else.
 *
 * - `GET /api/loans`: the loan book the person may see, `{ loans }`, each
 *   `{ loan, version, state }`.
 * - `POST /api/loans` `{ loan }`: a new loan. `201`, `ETag: "v1"`,
 *   `Location`, and the loan as read.
 * - `GET /api/loans/overdue`: `{ loans }`, the state of each loan past its
 *   end with items not settled.
 * - `GET /api/loans/unexplained-moves`: `{ departures, loanOutMoves,
 *   arrivals }`, the moves no loan explains.
 * - `GET /api/record-titles?ids=<ID>,<ID>`: `{ titles }`, what 1 to 50
 *   records are called, by ID; one the person may not view is left out (S-1802).
 * - `GET /api/loans/:id`: one loan with its fit-to-move warnings,
 *   `ETag: "v<version>"`.
 * - `PUT /api/loans/:id` `{ loan }` with `If-Match: "v<version>"`: the
 *   whole loan again. A stale version is `412`.
 * - `GET /api/loans/:id/history`: `{ versions }`, oldest first.
 * - `POST /api/loans/:id/moves` `{ move }` with `If-Match`: the next move
 *   of one item and the loan's link to it, in one save. `201`, the loan's
 *   new `ETag`, and `{ move, loan, fitWarning }` (the warning never stops
 *   the move).
 * - `POST /api/loans/:id/renewals` `{ renewal }` with `If-Match`: renews it
 *   as a new loan that continues it (T-076b2b). `201`, the new loan as read,
 *   its `ETag` and `Location`. The loan in the address isn't edited.
 * - `POST /api/loans/:id/extensions` `{ extension }` with `If-Match`: a loan
 *   out's later end date, with another `loan_out` move for each item away
 *   (T-076b3). `201`, `{ loan, moves }` and the loan's new `ETag`.
 * - `GET /api/loans/:id/items/:recordId/accessions`: `{ accessions }`, the
 *   accessions naming that borrowed item, to mark it kept by one: for people
 *   with Donor relations who may change the loan.
 * - `GET /api/records/:id/condition-checks`: `{ checks, fitToday }`.
 * - `POST /api/records/:id/condition-checks` `{ check }`: a check of that
 *   record (the record comes from the address; a `recordId` in the body is
 *   refused). `201` and the check as stored. Checks are never changed.
 *
 * Every value in a reply is data: nothing here is rendered as markup.
 *
 * Storage, containers and moves (T-133b) live in this file too, below:
 * one module fewer loaded by every request in one-request mode (D-273's
 * start-up budget).
 */
import { issue, reportCsv } from "@oculus/core";
import { reportPdf, type RecordService } from "@oculus/service";
import { fileReply, vttReply } from "./file-replies.js";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
  queryText,
  recentSignIn,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  /** A site's public origin ("View public site"), or null; for QR codes on labels (T-166). */
  readonly publicOrigin?: (organizationId: string, siteId: string) => string | null;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const tag = (version: number): string => `"v${String(version)}"`;

export function loanApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const loanId = (request: OculusRequest): string => request.params.id ?? "";

  return [
    {
      method: "GET",
      path: "/api/loans",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listLoans(context);
        return result.ok ? { loans: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/loans",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["loan"], reply);
        if (extra) return extra;
        const result = await service.saveLoan(context, null, body.loan, { expectedVersion: 0 });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/loans/${result.value.loan.id}`);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/loans/overdue",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.overdueLoans(context);
        return result.ok ? { loans: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/loans/unexplained-moves",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.unexplainedLoanMoves(context);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      // Asked for a whole screen at once, not a request for each record (S-1802).
      method: "GET",
      path: "/api/record-titles",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const ids = (queryText(request, "ids") ?? "").split(",");
        const result = await service.titlesOfRecords(context, ids);
        return result.ok ? { titles: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/loans/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readLoan(context, loanId(request));
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/loans/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["loan"], reply);
        if (extra) return extra;
        const result = await service.saveLoan(context, loanId(request), body.loan, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/loans/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.loanHistory(context, loanId(request));
        return result.ok ? { versions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/loans/:id/moves",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["move"], reply);
        if (extra) return extra;
        const result = await service.recordLoanMove(context, loanId(request), body.move, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.loan.version));
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/loans/:id/renewals",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["renewal"], reply);
        if (extra) return extra;
        const result = await service.renewLoan(context, loanId(request), body.renewal, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/loans/${result.value.loan.id}`);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/loans/:id/extensions",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["extension"], reply);
        if (extra) return extra;
        const result = await service.extendLoan(context, loanId(request), body.extension, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.loan.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/loans/:id/items/:recordId/accessions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.loanKeepChoices(
          context,
          loanId(request),
          request.params.recordId ?? "",
        );
        return result.ok ? { accessions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/condition-checks",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.conditionHistory(context, request.params.id ?? "");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/condition-checks",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["check"], reply);
        if (extra) return extra;
        const check = body.check;
        if (typeof check !== "object" || check === null || Array.isArray(check)) {
          throw new Refusal(400, "bad_body");
        }
        // The record is the one in the address, never another named in the body.
        if (Object.hasOwn(check, "recordId")) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["check", "recordId"],
                "unknown_property",
                "The record is the one in the address; leave recordId out of the check.",
              ),
            ],
          };
        }
        const result = await service.recordConditionCheck(context, {
          ...(check as Record<string, unknown>),
          recordId: request.params.id ?? "",
        });
        if (!result.ok) {
          // A loan named in the body that isn't there (or isn't the
          // person's to see, or doesn't list this record) is a problem with
          // the check, not a missing address: 422, where a loan in an
          // address is 404.
          if (result.issues.some((i) => i.code === "unknown_loan")) {
            reply.status(422);
            return { error: "invalid", issues: result.issues };
          }
          return refused(result, reply, log);
        }
        reply.status(201);
        return result.value;
      }),
    },
  ];
}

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
 *   ("what's in this box?"): `{ location, label, profile, inside, records }`,
 *   each record with its place, title and home site.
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
      // Label sheets (T-133d, D-383): `{ labels: { stock, start, locationIds,
      // recordIds } }` → a PDF to print. POST for the lists; it changes
      // nothing, but drawing up to 600 labels is an export's work, so it
      // takes the export bucket's rate.
      method: "POST",
      path: "/api/storage/labels",
      handler: signedIn("ead", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["labels"], reply);
        if (extra) return extra;
        const result = await service.storageLabels(
          context,
          body.labels,
          shared.publicOrigin === undefined ? {} : { publicOrigin: shared.publicOrigin },
        );
        if (!result.ok) return refused(result, reply, log);
        return fileReply({
          body: result.value.pdf,
          size: result.value.pdf.byteLength,
          mediaType: "application/pdf",
          fileName: "labels.pdf",
          disposition: "attachment",
        });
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

/**
 * Physical exhibitions over HTTP (here beside loans, whose rules they
 * follow, so one-request start-up loads one module for both, S-188) (T-154b, D-316), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). The service decides who
 * may do what (exhibitions.ts there): an exhibition is read by people who
 * may view every record it names and changed by people who may edit them;
 * another organization's exhibition, one naming a record out of the
 * person's sight and a missing one all answer `404 not_found`.
 *
 * - `GET /api/exhibitions`: `{ exhibitions }`, each `{ exhibition, version,
 *   updatedAt, overlaps }`, newest first.
 * - `POST /api/exhibitions` `{ exhibition }`: a new one. `201`, `ETag:
 *   "v1"`, `Location`, and the exhibition as read.
 * - `GET /api/exhibitions/:id`: one, `ETag: "v<version>"`.
 * - `PUT /api/exhibitions/:id` `{ exhibition }` with `If-Match`: the whole
 *   exhibition again. A stale version is `412`.
 * - `GET /api/exhibitions/:id/history`: `{ versions }`, oldest first.
 * - `POST /api/exhibitions/:id/install` and `/close` with `If-Match`
 *   (T-154c): each object's move to the exhibition's place, or back to its
 *   normal location, and the new status: `{ view, moved, left }`, the
 *   exhibition's new `ETag`.
 * - `GET /api/records/:id/exhibitions`: `{ exhibitions }`, a record's
 *   exhibition history.
 *
 * Every value in a reply is data: nothing here is rendered as markup.
 */
export function exhibitionApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/exhibitions",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listExhibitions(context);
        return result.ok ? { exhibitions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/exhibitions",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["exhibition"], reply);
        if (extra) return extra;
        const result = await service.saveExhibition(context, null, body.exhibition, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/exhibitions/${result.value.exhibition.id}`);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/exhibitions/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readExhibition(context, idOf(request));
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/exhibitions/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["exhibition"], reply);
        if (extra) return extra;
        const result = await service.saveExhibition(context, idOf(request), body.exhibition, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/exhibitions/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.exhibitionHistory(context, idOf(request));
        return result.ok ? { versions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/exhibitions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordExhibitions(context, idOf(request));
        return result.ok ? { exhibitions: result.value } : refused(result, reply, log);
      }),
    },
    ...(["install", "close"] as const).map((action): OculusRoute => ({
      method: "POST",
      path: `/api/exhibitions/:id/${action}`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const result =
          action === "install"
            ? await service.installExhibition(context, idOf(request), { expectedVersion })
            : await service.closeExhibition(context, idOf(request), { expectedVersion });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.view.version));
        return result.value;
      }),
    })),
  ];
}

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

// ---------------------------------------------------------------------------
/**
 * A recording's captions, subtitles, descriptions and chapters over HTTP
 * (T-141c, D-363; service: recording-tracks.ts), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). The service decides who
 * may do what: reading needs the record's view, changing its edit; a record
 * out of sight, a missing one and a file it doesn't have answer alike.
 *
 * - `GET /api/records/:id/files/:fileId/tracks`: `{ tracks }`, without text.
 * - `POST /api/records/:id/files/:fileId/tracks` `{ track: { kind,
 *   language, label, vtt } }`: a new track (`vtt` is WebVTT or SubRip,
 *   checked and written out again). `201` and the track.
 * - `PUT /api/records/:id/files/:fileId/tracks/:trackId` `{ track }`: that
 *   track replaced.
 * - `DELETE /api/records/:id/files/:fileId/tracks/:trackId`: removed (`204`).
 * - `GET /api/records/:id/files/:fileId/tracks/:trackId/vtt`: the track as
 *   `text/vtt`, for a `<track>` (`vttReply`).
 *
 * On a public recording while the approval step is on (S-523), a change is
 * held instead: `202` and `{ held }`. `GET /api/track-holds` (`?after=`,
 * `?file=`) lists the waiting ones the person may see, `GET
 * /api/track-holds/:holdId/vtt` gives one's proposed text, and `POST
 * /api/track-holds/:holdId/approve`, `/reject` (the publish permission) and
 * `/withdraw` (whoever asked) decide it.
 */
export function recordingTrackApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const ids = (request: OculusRequest) =>
    [request.params.id ?? "", request.params.fileId ?? ""] as const;
  const trackBody = (request: OculusRequest, reply: OculusReply): unknown => {
    const body = objectBody(request);
    const extra = onlyKeys(body, ["track"], reply);
    if (extra) return { refused: extra };
    const track = body.track;
    if (typeof track !== "object" || track === null || Array.isArray(track)) {
      throw new Refusal(400, "bad_body");
    }
    return { track };
  };
  const base = "/api/records/:id/files/:fileId/tracks";
  const held = <T>(reply: OculusReply, value: T): T => {
    reply.status(202);
    return value;
  };
  const queried = (request: OculusRequest, name: string): string | undefined => {
    const value = request.query[name];
    if (value !== undefined && typeof value !== "string") throw new Refusal(400, "bad_query");
    return value;
  };
  return [
    {
      method: "GET",
      path: "/api/track-holds",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const after = queried(request, "after");
        const fileId = queried(request, "file");
        const result = await service.listTrackHolds(context, {
          ...(after === undefined ? {} : { after }),
          ...(fileId === undefined ? {} : { fileId }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/track-holds/:holdId/vtt",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.trackHoldText(context, request.params.holdId ?? "");
        return result.ok ? vttReply(result.value.vtt) : refused(result, reply, log);
      }),
    },
    ...(["approve", "reject", "withdraw"] as const).map((move): OculusRoute => ({
      method: "POST",
      path: `/api/track-holds/:holdId/${move}`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const id = request.params.holdId ?? "";
        const result =
          move === "approve"
            ? await service.approveTrackHold(context, id)
            : move === "reject"
              ? await service.rejectTrackHold(context, id)
              : await service.withdrawTrackHold(context, id);
        return result.ok ? { hold: result.value } : refused(result, reply, log);
      }),
    })),
    {
      method: "GET",
      path: base,
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordingTracks(context, ...ids(request));
        return result.ok ? { tracks: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: base,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const got = trackBody(request, reply) as { refused?: unknown; track?: unknown };
        if (got.refused !== undefined) return got.refused;
        const result = await service.saveRecordingTrack(
          context,
          ...ids(request),
          undefined,
          got.track,
        );
        if (!result.ok) return refused(result, reply, log);
        if ("held" in result.value) return held(reply, result.value);
        reply.status(201);
        return { track: result.value };
      }),
    },
    {
      method: "PUT",
      path: `${base}/:trackId`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const got = trackBody(request, reply) as { refused?: unknown; track?: unknown };
        if (got.refused !== undefined) return got.refused;
        const result = await service.saveRecordingTrack(
          context,
          ...ids(request),
          request.params.trackId ?? "",
          got.track,
        );
        if (!result.ok) return refused(result, reply, log);
        return "held" in result.value ? held(reply, result.value) : { track: result.value };
      }),
    },
    {
      method: "DELETE",
      path: `${base}/:trackId`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.removeRecordingTrack(
          context,
          ...ids(request),
          request.params.trackId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        if ("held" in result.value) return held(reply, result.value);
        reply.status(204);
        return undefined;
      }),
    },
    {
      method: "GET",
      path: `${base}/:trackId/vtt`,
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordingTrack(
          context,
          ...ids(request),
          request.params.trackId ?? "",
        );
        return result.ok ? vttReply(result.value.vtt) : refused(result, reply, log);
      }),
    },
  ];
}

type PaceEnv = Readonly<Record<string, string | undefined>>;

/**
 * The text on a file's pages over HTTP (T-117a, D-384; service:
 * file-texts.ts). Staff only, behind a signed-in session; who may read,
 * correct or publish a page's text is the service's check. A file out of
 * sight, another organization's, a missing one and a page with no text
 * answer the same 404 (`refused`).
 *
 * - `GET /api/records/:id/files/:fileId/text`: `{ pages, reading }`, each
 *   page that has text, without it; and whether the file waits to be read
 *   by machine (`reading`: null, or `{ requestedAt, languages, attempts,
 *   problem }`, T-117b).
 * - `POST …/text/read` `{ read: { languages? } }`: "Read the text" (202,
 *   `{ reading }`): the background job reads it by machine (T-117b).
 * - `GET` and `PUT /api/sites/:siteId/ocr-languages` `{ languages }`: a
 *   site's OCR languages ("eng+spa"; T-117b, D-401).
 * - `GET …/text/:page`: `{ page }` with its text, `ETag: "v<version>"`.
 * - `PUT …/text/:page` `{ text: { text, languages, public? } }` with
 *   `If-None-Match: *` for a page with no text yet or `If-Match` with the
 *   version read: saved as a person's text, `{ page }` and its new ETag.
 * - `GET /api/records/:id/text`: the Text tab's list (S-624), `{ files }`:
 *   each file that takes text, `{ fileId, pages, checked, reading }`.
 * - `POST /api/records/:id/text/read` `{}`: "Read the text of every file
 *   here" (S-624, D-625; 202, `{ queued, left }`): the unread files, at
 *   most 50 a press, noted for the background job.
 * - `GET /api/system/page-text?site=` and `POST /api/system/page-text/read`
 *   `{ siteId?, stopped? }` (S-619, D-721; system managers): how the text of
 *   every file stands (`read`, `waiting`, `unread`, `stopped`, `notClean`,
 *   `stoppedFiles`), with `pace`, how many files the background job reads
 *   and how often in minutes, and `serverOff: true` when `OCULUS_OCR=off`
 *   turned reading off on the server (S-1002); and "Read the text of every file not read
 *   yet" (202, the same and `queued`).
 */
export function fileTextApiRoutes(
  shared: Shared & { readonly servingMode?: string | undefined; readonly env?: PaceEnv },
): OculusRoute[] {
  const { service, log, signedIn } = shared;
  /** The background job's usual pace: a pass each minute on a port, else each cron run. */
  async function pace(): Promise<{ readonly files: number; readonly minutes: number }> {
    const [{ OCR_PER_PASS }, { cronEveryMinutes }] = await Promise.all([
      import("./ocr-pass.js"),
      import("./host-check.js"),
    ]);
    const cron = shared.servingMode === "one-request";
    const minutes = cron ? cronEveryMinutes(shared.env ?? {}) : 1;
    return { files: OCR_PER_PASS, minutes };
  }
  const ids = (request: OculusRequest) =>
    [request.params.id ?? "", request.params.fileId ?? ""] as const;
  // A page in the address is a whole number from 1; anything else is no page (404).
  const pageOf = (request: OculusRequest): number => {
    const raw = request.params.page ?? "";
    return /^[1-9][0-9]{0,4}$/.test(raw) ? Number(raw) : 0;
  };
  const base = "/api/records/:id/files/:fileId/text";
  return [
    {
      method: "GET",
      path: "/api/records/:id/text",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordTextStates(context, request.params.id ?? "");
        return result.ok ? { files: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/text/read",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const result = await service.readRecordTexts(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        reply.status(202);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: base,
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.fileTexts(context, ...ids(request));
        if (!result.ok) return refused(result, reply, log);
        // Whether it waits to be read by machine, and why not when it can't be (T-117b).
        const reading = await service.fileTextReading(context, ...ids(request));
        if (!reading.ok) return refused(reading, reply, log);
        return { pages: result.value, reading: reading.value };
      }),
    },
    {
      method: "POST",
      path: `${base}/read`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["read"], reply);
        if (extra) return extra;
        const result = await service.readFileTextAgain(context, ...ids(request), body.read);
        if (!result.ok) return refused(result, reply, log);
        reply.status(202);
        return { reading: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/system/page-text",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.textBacklog(context, queryText(request, "site"));
        if (!result.ok) return refused(result, reply, log);
        // Off on the server itself: the switch in System settings can't turn it on (S-1002).
        const off = shared.env?.OCULUS_OCR?.trim().toLowerCase() === "off";
        return { ...result.value, pace: await pace(), ...(off ? { serverOff: true } : {}) };
      }),
    },
    {
      method: "POST",
      path: "/api/system/page-text/read",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.readEveryText(context, objectBody(request));
        if (!result.ok) return refused(result, reply, log);
        reply.status(202);
        return { ...result.value, pace: await pace() };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/ocr-languages",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.siteOcrLanguages(context, request.params.siteId ?? "");
        return result.ok ? { languages: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:siteId/ocr-languages",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["languages"], reply);
        if (extra) return extra;
        const result = await service.setSiteOcrLanguages(
          context,
          request.params.siteId ?? "",
          body.languages,
        );
        return result.ok ? { languages: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: `${base}/:page`,
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.fileText(context, ...ids(request), pageOf(request));
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return { page: result.value };
      }),
    },
    {
      method: "PUT",
      path: `${base}/:page`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = firstOrMatch(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["text"], reply);
        if (extra) return extra;
        const result = await service.saveFileText(
          context,
          ...ids(request),
          pageOf(request),
          body.text,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return { page: result.value };
      }),
    },
  ];
}

// ---------------------------------------------------------------------------
/**
 * The reading room's researcher register over HTTP (T-198a, D-344; service:
 * researchers.ts). Staff only, behind a signed-in session; who may read or
 * change a researcher is the service's check (researchers.view and
 * researchers.edit on the researcher's site). A researcher out of the
 * person's sites, another organization's and a missing one answer the same
 * 404 (`refused`).
 *
 * - `GET /api/researchers[?siteId=…]`: the list, by name.
 * - `POST /api/researchers` `{ researcher }`: register one (201, ETag).
 * - `GET /api/researchers/:id`: one, with their visits (ETag).
 * - `PUT /api/researchers/:id` `{ researcher }` with `If-Match`: change one.
 * - `DELETE /api/researchers/:id`: delete one and their visits, on request.
 * - `POST /api/researchers/:id/visits` `{ visit }`: record a visit (201).
 * - `DELETE /api/researchers/:id/visits/:visitId`: remove a visit.
 * - `GET /api/researchers/:id/history`: the change log (no names).
 *
 * Requests and checkouts (T-198b, D-352):
 * - `GET /api/checkouts[?siteId=…&status=…&researcherId=…]`: the newest
 *   first (`status=out` is what hasn't come back: the closing-time list).
 * - `POST /api/researchers/:id/requests` `{ request: { recordId, note? } }`:
 *   a researcher asks for a box, folder or item (201).
 * - `POST /api/checkouts/:id/out`, `/in`, `/cancel`: check it out, back in,
 *   or cancel a request that hasn't gone out.
 * - `GET /api/records/:id/reading-room`: whether a record is out in a
 *   reading room now (the researcher's name only for those who may see
 *   that reading room's researchers).
 *
 * Copies made (T-198c, D-362):
 * - `GET /api/copies[?researcherId=…&recordId=…]`: the newest first.
 * - `POST /api/researchers/:id/copies` `{ copy: { recordId, method, madeBy,
 *   count, madeOn?, use?, feeAmount?, feeCurrency?, note? } }` (201).
 * How long names stay, and statistics without names (T-198d, D-364):
 * - `GET /api/reading-room/retention`: `{ years }`.
 * - `PUT /api/reading-room/retention` `{ years }`: system managers only.
 * - `GET /api/reading-room/statistics?siteId=…&from=YYYY-MM&to=YYYY-MM`:
 *   visits and items out by month, the records used most, the topics.
 *
 * Every value in a reply is data: nothing here is rendered as markup.
 * Private data about real people: never cached (the server's staff replies
 * are `no-store`).
 */
// In this module rather than its own, so one-request start-up loads no
// module more (D-273's budget).

function plainObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Refusal(400, "bad_body");
  }
  return value as Record<string, unknown>;
}

export function researcherApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const id = (request: OculusRequest): string => request.params.id ?? "";

  return [
    {
      method: "GET",
      path: "/api/researchers",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const siteId = request.query.siteId;
        const result = await service.researchers(context, {
          ...(siteId === undefined ? {} : { siteId }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/researchers",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["researcher"], reply);
        if (extra) return extra;
        const result = await service.addResearcher(context, plainObject(body.researcher));
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/researchers/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.researcher(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.researcher.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/researchers/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["researcher"], reply);
        if (extra) return extra;
        const result = await service.updateResearcher(
          context,
          id(request),
          plainObject(body.researcher),
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/researchers/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.deleteResearcher(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return { deleted: true };
      }),
    },
    {
      method: "POST",
      path: "/api/researchers/:id/visits",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["visit"], reply);
        if (extra) return extra;
        const result = await service.addResearcherVisit(
          context,
          id(request),
          plainObject(body.visit),
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/researchers/:id/visits/:visitId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.removeResearcherVisit(
          context,
          id(request),
          request.params.visitId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return { removed: true };
      }),
    },
    {
      method: "GET",
      path: "/api/reading-room/retention",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.readingRoomRetention(context);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/reading-room/retention",
      handler: signedIn("write", true, async (request, reply, { context, session }) => {
        // It may forget history at once: a recent sign-in, as other
        // system settings that can't be undone (T-198d's review).
        recentSignIn(session);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["years"], reply);
        if (extra) return extra;
        const result = await service.setReadingRoomRetention(context, body.years);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/reading-room/statistics",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { siteId, from, to } = request.query;
        const result = await service.readingRoomStatistics(context, { siteId, from, to });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/checkouts",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { siteId, status, researcherId } = request.query;
        const result = await service.checkouts(context, {
          ...(siteId === undefined ? {} : { siteId }),
          ...(status === undefined ? {} : { status }),
          ...(researcherId === undefined ? {} : { researcherId }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/researchers/:id/requests",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["request"], reply);
        if (extra) return extra;
        const result = await service.requestItem(context, id(request), plainObject(body.request));
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    ...(
      [
        ["out", "checkOut"],
        ["in", "checkIn"],
        ["cancel", "cancelRequest"],
      ] as const
    ).map(([verb, operation]): OculusRoute => ({
      method: "POST",
      path: `/api/checkouts/:id/${verb}`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const result = await service[operation](context, id(request));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    })),
    {
      method: "GET",
      path: "/api/copies",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { researcherId, recordId } = request.query;
        const result = await service.copies(context, {
          ...(researcherId === undefined ? {} : { researcherId }),
          ...(recordId === undefined ? {} : { recordId }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/researchers/:id/copies",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["copy"], reply);
        if (extra) return extra;
        const result = await service.recordCopy(context, id(request), plainObject(body.copy));
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/reading-room",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordInReadingRoom(context, id(request));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/researchers/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.researcherHistory(context, id(request));
        return result.ok ? { events: result.value } : refused(result, reply, log);
      }),
    },
  ];
}

/**
 * Deaccessions over HTTP (T-146b, D-339), in this module so one-request
 * mode loads no module more (D-273). The service decides who may take
 * each step; another organization's deaccession, one naming a record out
 * of sight and a missing one all answer `404 not_found`.
 *
 * - `GET /api/deaccessions`: `{ deaccessions }`, newest first.
 * - `POST /api/deaccessions` `{ deaccession }`: a new proposal. `201`,
 *   `ETag: "v1"`, `Location`.
 * - `GET /api/deaccessions/:id`: one, with its checks and titles when the
 *   person may edit its records; `ETag: "v<version>"`.
 * - `PUT /api/deaccessions/:id` `{ deaccession }` with `If-Match`: the whole
 *   deaccession again, one step on (approve, reject, record the disposal,
 *   complete, cancel). A stale version is `412`.
 * - `GET /api/deaccessions/:id/history`: `{ versions }`, oldest first.
 * - `GET /api/records/:id/deaccessions`: `{ deaccessions }` naming it.
 */
export function deaccessionApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/deaccessions",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listDeaccessions(context);
        return result.ok ? { deaccessions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/deaccessions",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["deaccession"], reply);
        if (extra) return extra;
        const result = await service.saveDeaccession(context, null, body.deaccession, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/deaccessions/${result.value.deaccession.id}`);
        return result.value;
      }),
    },
    {
      // The deaccessions completed in a year (T-146c): JSON, or a CSV or a
      // printable PDF download (D-327's writer).
      method: "GET",
      path: "/api/deaccessions/report",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const raw = request.query.year;
        const format = request.query.format;
        if (typeof raw !== "string" || !/^\d{4}$/.test(raw)) throw new Refusal(400, "invalid_year");
        if (format !== undefined && format !== "csv" && format !== "pdf" && format !== "json") {
          throw new Refusal(400, "invalid_format");
        }
        const result = await service.deaccessionReport(context, Number(raw));
        if (!result.ok) return refused(result, reply, log);
        if (format === "csv") {
          const bytes = new TextEncoder().encode(reportCsv(result.value));
          return fileReply({
            body: bytes,
            size: bytes.byteLength,
            mediaType: "text/csv",
            fileName: `deaccessions-${raw}.csv`,
            disposition: "attachment",
          });
        }
        if (format === "pdf") {
          const made = await reportPdf({
            result: result.value,
            title: `Deaccessions completed in ${raw}`,
            madeAt: new Date(),
          });
          return fileReply({
            body: made.pdf,
            size: made.pdf.byteLength,
            mediaType: "application/pdf",
            fileName: `deaccessions-${raw}.pdf`,
            disposition: "attachment",
          });
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/deaccessions/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readDeaccession(context, idOf(request));
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/deaccessions/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["deaccession"], reply);
        if (extra) return extra;
        const result = await service.saveDeaccession(context, idOf(request), body.deaccession, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/deaccessions/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.deaccessionHistory(context, idOf(request));
        return result.ok ? { versions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/deaccessions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordDeaccessions(context, idOf(request));
        return result.ok ? { deaccessions: result.value } : refused(result, reply, log);
      }),
    },
  ];
}
