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
 * - `GET /api/loans/:id`: one loan with its fit-to-move warnings,
 *   `ETag: "v<version>"`.
 * - `PUT /api/loans/:id` `{ loan }` with `If-Match: "v<version>"`: the
 *   whole loan again. A stale version is `412`.
 * - `GET /api/loans/:id/history`: `{ versions }`, oldest first.
 * - `POST /api/loans/:id/moves` `{ move }` with `If-Match`: the next move
 *   of one item and the loan's link to it, in one save. `201`, the loan's
 *   new `ETag`, and `{ move, loan, fitWarning }` (the warning never stops
 *   the move).
 * - `GET /api/records/:id/condition-checks`: `{ checks, fitToday }`.
 * - `POST /api/records/:id/condition-checks` `{ check }`: a check of that
 *   record (the record comes from the address; a `recordId` in the body is
 *   refused). `201` and the check as stored. Checks are never changed.
 *
 * Every value in a reply is data: nothing here is rendered as markup.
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
