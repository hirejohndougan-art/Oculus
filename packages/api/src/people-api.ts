/**
 * People, roles and the audit trail over HTTP (T-048, D-084), mounted by
 * `staffApiRoutes` when it is given `people`, behind the same session,
 * CSRF, origin, size, type and per-session rules (D-079). Each route calls
 * the service (`packages/service/src/people.ts`), which decides every
 * permission and is the only writer (D-067); the account functions it calls
 * check theirs again (D-068, D-069, D-077, D-078).
 *
 * - `GET /api/people`: the members the person may see, with the roles they
 *   may see, and what they may do (`rights`).
 * - `GET /api/people/:id`: one member; for system managers also their live
 *   sessions (never a token or an address) and two-step status.
 * - `GET /api/roles`: the built-in roles and the organization's custom roles
 *   (T-041a), with their permissions.
 * - `GET /api/invitations`: `{ invitations }`, not answered yet, those the
 *   viewer could have sent; `DELETE /api/invitations/:id` withdraws one
 *   (S-3330, D-1504).
 * - `POST /api/invitations` `{ email, expiresInDays?, grant? }`: 201
 *   `{ invitationId, email, expiresAt, grant? }`; `grant` `{ role, siteId,
 *   scope }` is the role they get on joining (S-473), as
 *   `POST /api/people/:id/roles` takes it. The token goes only to the
 *   invitee's mailbox (D-068's rule): never in a reply or a log.
 * - `POST /api/people/:id/disable`, `/enable`.
 * - `POST /api/people/:id/roles` `{ role, siteId, scope }` (201) and
 *   `DELETE /api/role-assignments/:id`.
 * - `POST /api/people/:id/reset-two-step` `{ code | recoveryCode }`: the
 *   system manager's own code now (D-077); `{}` from one who signs in with
 *   the password alone (S-309, D-342).
 * - `POST /api/people/:id/password-reset` `{ confirmMailboxOnly? }`: 409
 *   `confirmation_required` with `confirm_mailbox_only` when the person
 *   has no second factor in use (D-078).
 * - `POST /api/people/:id/end-sessions`.
 * - `GET /api/people/:id/sign-in-accounts` (S-444, D-742): `{ accounts }`,
 *   the sign-in providers' accounts tied to the person (provider, when),
 *   for system managers; `POST …/:providerId/untie` unties one with a
 *   recent sign-in and ends the sessions begun with it (`{ ended }`).
 * - `POST /api/people/:id/system-manager-removal` `{ action: "demote" |
 *   "disable", confirm: true }`: asks for a system manager to be removed
 *   (T-150b, D-330); `GET /api/system-manager-removals` lists the open
 *   requests; `POST /api/system-manager-removals/:id/confirm` `{ code |
 *   recoveryCode }` (another system manager, their own code now) makes the
 *   change; `POST /api/system-manager-removals/:id/cancel`.
 * - `GET /api/audit?person=&record=&from=&to=&after=&limit=`: the change
 *   log, newest first.
 *
 * Changes to a person need the password and second step entered in the
 * last 10 minutes (`403 reauthentication_required`; `POST
 * /api/reauthenticate` in sign-in-api.ts). A member out of view, another
 * organization's and an unknown or malformed ID are the same `404
 * not_found`, byte for byte; so are an assignment the person can't manage
 * and one that doesn't exist. People have no versions, so no `If-Match`.
 */
import { isIP } from "node:net";
import type {
  EnrolmentDelivery,
  InvitationDelivery,
  PasswordResetDelivery,
  SecretKeyring,
} from "@oculus/db";
import type {
  PeopleContext,
  RecordService,
  ServiceContext,
  ServiceRefusal,
  ServiceResult,
} from "@oculus/service";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { MailRefusedError } from "./mail-outbox.js";
import type { RateBucket, SharedCounts } from "./rate-limit.js";
import {
  objectBody,
  onlyKeys,
  queryNumber,
  queryText,
  recentSignIn,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

export interface PeopleApiOptions {
  /** From `loadSecretKeyring` at startup (D-077): resetting two-step sign-in needs it. */
  readonly keys: SecretKeyring;
  /** Sends an invitation (T-040 makes the email). Without it, inviting answers 503. */
  readonly deliverInvitation?: InvitationDelivery;
  /** Sends the set-up token after a reset of two-step sign-in (T-040). Without it, 503. */
  readonly deliverEnrolment?: EnrolmentDelivery;
  /** Sends a password reset link (D-078). Without it, 503. */
  readonly deliverReset?: PasswordResetDelivery;
  /**
   * Tells every active system manager (S-290, D-388) when one is made, or
   * asked to be made, demoted or disabled. Never awaited; what it rejects
   * with is dropped. Without it, nothing is sent.
   */
  readonly notifySystemManagers?: (notice: SystemManagerNotice) => Promise<void>;
}

/** What `notifySystemManagers` is told: IDs only; the server reads names and addresses. */
export interface SystemManagerNotice {
  readonly what: "grant_asked" | "made" | "removal_asked";
  readonly subjectId: string;
  readonly byId: string;
  readonly action?: "demote" | "disable";
}

/**
 * Links staff can send again and again (invitations, set-up links after a
 * reset, password reset links) one person may be sent in an hour, counted in
 * the database (S-418, D-563): the outbox's own limit (10 an hour) lives in
 * memory, and in one-request mode every request starts it empty.
 */
export const STAFF_LINKS_PER_HOUR = 10;

interface Shared {
  /** Counts kept across requests (the database's); without them, the outbox's limit only. */
  readonly counts?: SharedCounts;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** Fixed answers for the people codes; the rest go to the staff API's mapping. */
const FIXED: Readonly<Record<string, readonly [number, string]>> = {
  unknown_person: [404, "not_found"],
  unknown_assignment: [404, "not_found"],
  // S-444 (D-742): not a provider, or not one they are tied to.
  unknown_provider: [404, "not_found"],
  // T-150b (D-330): a request out of reach or gone is the same 404.
  unknown_removal: [404, "not_found"],
  // S-3330 (D-1504): an invitation out of reach, answered or withdrawn.
  unknown_invitation: [404, "not_found"],
  no_session: [401, "unauthenticated"],
  reauthentication_required: [403, "reauthentication_required"],
  too_many_attempts: [401, "too_many_attempts"],
  invalid_code: [422, "invalid_code"],
  second_step_unavailable: [409, "use_recovery_code"],
  database_unavailable: [503, "unavailable"],
  busy: [503, "busy"],
};

/** Refusals that say what happened, with their issues (fixed messages, no token or address). */
const WITH_ISSUES: Readonly<Record<string, number>> = {
  confirm_mailbox_only: 409,
  last_system_manager: 409,
  // T-150a (D-301).
  already_system_manager: 409,
  cannot_make_system_manager: 409,
  // T-150b (D-330).
  already_asked: 409,
  cannot_remove: 409,
  removal_closed: 409,
  second_manager_required: 409,
  // S-290 (D-388).
  ask_another_system_manager: 409,
  no_second_system_manager: 409,
  already_member: 409,
  already_invited: 409,
  already_granted: 409,
  whole_catalog_only: 422,
  account_disabled: 409,
  cannot_sign_in: 409,
  account_changed: 409,
  superseded: 409,
  revoked: 409,
  delivery_failed: 502,
  delivery_failed_may_be_pending: 502,
};

function peopleRefused(
  result: ServiceRefusal,
  reply: OculusReply,
  log: (record: ApiLogRecord) => void,
): unknown {
  for (const i of result.issues) {
    // A malformed person ID is answered as a missing person, as on every
    // other people route (review).
    if (i.code === "invalid_id" && i.path.length === 1 && i.path[0] === "userId") {
      throw new Refusal(404, "not_found");
    }
    const fixed = FIXED[i.code];
    if (fixed !== undefined) throw new Refusal(...fixed);
    if (i.code === "throttled") {
      reply.status(429).header("retry-after", "60");
      return { error: "throttled" };
    }
  }
  for (const i of result.issues) {
    const status = WITH_ISSUES[i.code];
    if (status !== undefined) {
      reply.status(status);
      return {
        error: i.code === "confirm_mailbox_only" ? "confirmation_required" : i.code,
        issues: result.issues,
      };
    }
  }
  return refused(result, reply, log);
}

/** The client address for the second step's throttles (D-068); unreadable refuses. */
function sourceOf(request: OculusRequest, log: (record: ApiLogRecord) => void): string {
  const ip = request.ip;
  if (typeof ip !== "string" || isIP(ip) === 0) {
    log({ event: "client_address_warning", code: "unreadable" });
    throw new Refusal(503, "client_address_unknown");
  }
  return ip;
}

export function peopleApiRoutes(options: PeopleApiOptions, shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  /**
   * A delivery counted per recipient in the database first (S-418): past the
   * limit it refuses as the outbox does (`MailRefusedError`), so the service
   * treats the link as not sent. Only links really handed over count.
   */
  function counted<M extends { readonly email: string }, R extends unknown[]>(
    deliver: ((message: M, ...rest: R) => Promise<void>) | undefined,
  ): ((message: M, ...rest: R) => Promise<void>) | undefined {
    const counts = shared.counts;
    if (deliver === undefined || counts === undefined) return deliver;
    return async (message, ...rest) => {
      if (
        !(await counts.take(
          "staffLink",
          message.email.toLowerCase(),
          STAFF_LINKS_PER_HOUR,
          3_600_000,
        ))
      ) {
        throw new MailRefusedError("recipient_limit");
      }
      await deliver(message, ...rest);
    };
  }
  const deliverInvitation = counted(options.deliverInvitation);
  const deliverEnrolment = counted(options.deliverEnrolment);
  const deliverReset = counted(options.deliverReset);

  function answer<T>(
    result: ServiceResult<T>,
    reply: OculusReply,
    ok: (value: T) => unknown,
  ): unknown {
    return result.ok ? ok(result.value) : peopleRefused(result, reply, log);
  }

  /**
   * S-290: tells every active system manager. Awaited before the answer, so
   * the messages are queued before one-request mode closes the mailer (the
   * review); a failure is dropped and never stops the change it tells of.
   */
  async function notify(notice: SystemManagerNotice): Promise<void> {
    const send = options.notifySystemManagers;
    if (send === undefined || !notice.byId.startsWith("user:")) return;
    try {
      await send({ ...notice, byId: notice.byId.slice("user:".length) });
    } catch {
      log({ event: "system_manager_notice_failed", operation: notice.what });
    }
  }

  /** The context of a change: the session's token too, for the re-entry checks. */
  function changeContext(request: OculusRequest, context: ServiceContext): PeopleContext {
    const token = request.cookies[OCULUS_COOKIES.session];
    if (token === undefined) throw new Refusal(401, "unauthenticated");
    return { ...context, sessionToken: token };
  }

  /** An optional JSON body with only `allowed` keys (else 422 as the staff API). */
  function bodyOf(
    request: OculusRequest,
    reply: OculusReply,
    allowed: readonly string[],
  ): { readonly body: Readonly<Record<string, unknown>> } | { readonly refusal: unknown } {
    if (request.body === undefined) return { body: {} };
    const body = objectBody(request);
    const extra = onlyKeys(body, allowed, reply);
    return extra === undefined ? { body } : { refusal: extra };
  }

  const userId = (request: OculusRequest): string => request.params.id ?? "";

  function accountRoute(
    path: string,
    act: (request: OculusRequest, context: PeopleContext) => Promise<ServiceResult<unknown>>,
  ): OculusRoute {
    return {
      method: "POST",
      path,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const read = bodyOf(request, reply, []);
        if ("refusal" in read) return read.refusal;
        const result = await act(request, changeContext(request, context));
        return answer(result, reply, (value) => value);
      }),
    };
  }

  return [
    {
      method: "GET",
      path: "/api/people",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(await service.listPeople(context), reply, (value) => value),
      ),
    },
    {
      method: "GET",
      path: "/api/people/:id",
      handler: signedIn("read", false, async (request, reply, { context }) =>
        answer(await service.readPerson(context, userId(request)), reply, (value) => value),
      ),
    },
    {
      method: "GET",
      path: "/api/roles",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(await service.roleCatalog(context), reply, (roles) => ({ roles })),
      ),
    },
    {
      method: "POST",
      path: "/api/invitations",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["email", "expiresInDays", "grant"], reply);
        if (extra) return extra;
        if (typeof body.email !== "string") throw new Refusal(400, "bad_body");
        const deliver = deliverInvitation;
        if (deliver === undefined) throw new Refusal(503, "delivery_unavailable");
        const result = await service.invitePerson(changeContext(request, context), body, deliver);
        return answer(result, reply, (value) => {
          reply.status(201);
          return value;
        });
      }),
    },
    {
      method: "GET",
      path: "/api/invitations",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(await service.listInvitations(context), reply, (invitations) => ({ invitations })),
      ),
    },
    {
      method: "DELETE",
      path: "/api/invitations/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const read = bodyOf(request, reply, []);
        if ("refusal" in read) return read.refusal;
        const result = await service.withdrawInvitation(
          changeContext(request, context),
          request.params.id ?? "",
        );
        return answer(result, reply, (value) => value);
      }),
    },
    accountRoute("/api/people/:id/disable", (request, context) =>
      service.setPersonDisabled(context, userId(request), true),
    ),
    accountRoute("/api/people/:id/enable", (request, context) =>
      service.setPersonDisabled(context, userId(request), false),
    ),
    {
      // Makes the person a system manager (T-150a, D-301): `{ "confirm":
      // true, "code" | "recoveryCode" }`, system managers only, with a
      // recent sign-in and a code from their authenticator app or a
      // recovery code.
      method: "POST",
      path: "/api/people/:id/system-manager",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm", "code", "recoveryCode"], reply);
        if (extra) return extra;
        const code = body.code;
        const recoveryCode = body.recoveryCode;
        if (
          (code !== undefined && (typeof code !== "string" || code.length > 64)) ||
          (recoveryCode !== undefined &&
            (typeof recoveryCode !== "string" || recoveryCode.length > 64)) ||
          (code !== undefined && recoveryCode !== undefined)
        ) {
          throw new Refusal(400, "bad_body");
        }
        const result = await service.makeSystemManager(
          changeContext(request, context),
          userId(request),
          {
            confirm: body.confirm,
            ...(code === undefined ? {} : { code }),
            ...(recoveryCode === undefined ? {} : { recoveryCode }),
            source: sourceOf(request, log),
          },
          options.keys,
        );
        if (result.ok)
          await notify({ what: "made", subjectId: result.value.userId, byId: context.actor });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // Asks for the person to be made a system manager (S-290, D-388):
      // `{ "confirm": true }`, while another system manager exists; a
      // different one confirms it by making them one (above).
      method: "POST",
      path: "/api/people/:id/system-manager-request",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm"], reply);
        if (extra) return extra;
        const subjectId = userId(request);
        const result = await service.askSystemManagerGrant(
          changeContext(request, context),
          subjectId,
          { confirm: body.confirm },
        );
        if (result.ok && typeof subjectId === "string") {
          await notify({ what: "grant_asked", subjectId, byId: context.actor });
        }
        return answer(result, reply, (value) => {
          reply.status(201);
          return value;
        });
      }),
    },
    {
      method: "GET",
      path: "/api/system-manager-requests",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(await service.listSystemManagerGrants(context), reply, (value) => value),
      ),
    },
    accountRoute("/api/system-manager-requests/:id/cancel", (request, context) =>
      service.cancelSystemManagerGrant(context, request.params.id ?? ""),
    ),
    {
      // Asks for a system manager to be demoted or disabled (T-150b, D-330).
      method: "POST",
      path: "/api/people/:id/system-manager-removal",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["action", "confirm"], reply);
        if (extra) return extra;
        const subjectId = userId(request);
        const result = await service.askSystemManagerRemoval(
          changeContext(request, context),
          subjectId,
          { action: body.action, confirm: body.confirm },
        );
        if (
          result.ok &&
          typeof subjectId === "string" &&
          (body.action === "demote" || body.action === "disable")
        ) {
          await notify({
            what: "removal_asked",
            subjectId,
            byId: context.actor,
            action: body.action,
          });
        }
        return answer(result, reply, (value) => {
          reply.status(201);
          return value;
        });
      }),
    },
    {
      method: "GET",
      path: "/api/system-manager-removals",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(await service.listSystemManagerRemovals(context), reply, (removals) => ({
          removals,
        })),
      ),
    },
    {
      // Confirms another system manager's request (T-150b, D-330):
      // `{ "code" | "recoveryCode" }` from the confirmer's own authenticator.
      method: "POST",
      path: "/api/system-manager-removals/:id/confirm",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["code", "recoveryCode"], reply);
        if (extra) return extra;
        const code = body.code;
        const recoveryCode = body.recoveryCode;
        if (
          (code !== undefined && (typeof code !== "string" || code.length > 64)) ||
          (recoveryCode !== undefined &&
            (typeof recoveryCode !== "string" || recoveryCode.length > 64)) ||
          (code !== undefined && recoveryCode !== undefined)
        ) {
          throw new Refusal(400, "bad_body");
        }
        const result = await service.confirmSystemManagerRemoval(
          changeContext(request, context),
          request.params.id ?? "",
          {
            ...(code === undefined ? {} : { code }),
            ...(recoveryCode === undefined ? {} : { recoveryCode }),
            source: sourceOf(request, log),
          },
          options.keys,
        );
        return answer(result, reply, (value) => value);
      }),
    },
    accountRoute("/api/system-manager-removals/:id/cancel", (request, context) =>
      service.cancelSystemManagerRemoval(context, request.params.id ?? ""),
    ),
    accountRoute("/api/people/:id/end-sessions", (request, context) =>
      service.endPersonSessions(context, userId(request)),
    ),
    {
      method: "GET",
      path: "/api/people/:id/sign-in-accounts",
      handler: signedIn("read", false, async (request, reply, { context }) =>
        answer(
          await service.listPersonProviderAccounts(context, userId(request)),
          reply,
          (value) => value,
        ),
      ),
    },
    {
      method: "POST",
      path: "/api/people/:id/sign-in-accounts/:providerId/untie",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const read = bodyOf(request, reply, []);
        if ("refusal" in read) return read.refusal;
        recentSignIn(session);
        const result = await service.untiePersonProviderAccount(
          context,
          userId(request),
          request.params.providerId ?? "",
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/people/:id/roles",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["role", "siteId", "scope"], reply);
        if (extra) return extra;
        const result = await service.grantPersonRole(changeContext(request, context), {
          ...body,
          userId: userId(request),
        });
        return answer(result, reply, (value) => {
          reply.status(201);
          return value;
        });
      }),
    },
    // Who may edit one exhibit and nothing else of its site (T-207f, D-1061).
    {
      method: "GET",
      path: "/api/sites/:id/exhibits/:exhibitId/editors",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { id, exhibitId } = request.params;
        const result = await service.listExhibitEditors(context, id, exhibitId);
        return answer(result, reply, (editors) => ({ editors }));
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/exhibits/:exhibitId/editors",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["userId"], reply);
        if (extra) return extra;
        const { id, exhibitId } = request.params;
        const people = changeContext(request, context);
        const result = await service.changeExhibitEditor(people, id, exhibitId, body.userId, true);
        return answer(result, reply, (editors) => ({ editors }));
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/exhibits/:exhibitId/editors/:userId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const read = bodyOf(request, reply, []);
        if ("refusal" in read) return read.refusal;
        const { id, exhibitId, userId: person } = request.params;
        const people = changeContext(request, context);
        const result = await service.changeExhibitEditor(people, id, exhibitId, person, false);
        return answer(result, reply, (editors) => ({ editors }));
      }),
    },
    {
      method: "DELETE",
      path: "/api/role-assignments/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const read = bodyOf(request, reply, []);
        if ("refusal" in read) return read.refusal;
        const result = await service.revokePersonRole(
          changeContext(request, context),
          request.params.id ?? "",
        );
        return answer(result, reply, (value) => ({ revoked: value.id }));
      }),
    },
    {
      method: "POST",
      path: "/api/people/:id/reset-two-step",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["code", "recoveryCode"], reply);
        if (extra) return extra;
        const code = body.code;
        const recoveryCode = body.recoveryCode;
        // Neither: a system manager with no set-up, on a desktop install
        // or while the sign-in rule allows the password alone (S-309,
        // D-342); the database asks for a code otherwise (`code_required`, 422 as making a system manager without one).
        if (
          (code !== undefined && recoveryCode !== undefined) ||
          (code !== undefined && (typeof code !== "string" || code.length > 64)) ||
          (recoveryCode !== undefined &&
            (typeof recoveryCode !== "string" || recoveryCode.length > 64))
        ) {
          throw new Refusal(400, "bad_body");
        }
        const deliver = deliverEnrolment;
        if (deliver === undefined) throw new Refusal(503, "delivery_unavailable");
        const source = sourceOf(request, log);
        const result = await service.resetPersonSecondStep(
          changeContext(request, context),
          userId(request),
          {
            ...(code === undefined ? {} : { code: code }),
            ...(recoveryCode === undefined ? {} : { recoveryCode: recoveryCode }),
            source,
          },
          options.keys,
          deliver,
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/people/:id/password-reset",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const read = bodyOf(request, reply, ["confirmMailboxOnly"]);
        if ("refusal" in read) return read.refusal;
        const deliver = deliverReset;
        if (deliver === undefined) throw new Refusal(503, "delivery_unavailable");
        const result = await service.sendPersonPasswordReset(
          changeContext(request, context),
          userId(request),
          read.body,
          deliver,
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "GET",
      path: "/api/audit",
      // One query over two large tables: the search bucket (review).
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const filter: Record<string, unknown> = {};
        for (const key of ["person", "record", "from", "to", "after"]) {
          const value = queryText(request, key);
          if (value !== undefined && value !== "") filter[key] = value;
        }
        const limit = queryNumber(request, "limit", 100);
        if (limit !== undefined) filter.limit = limit;
        const result = await service.auditTrail(context, filter);
        return answer(result, reply, (value) => value);
      }),
    },
  ];
}
