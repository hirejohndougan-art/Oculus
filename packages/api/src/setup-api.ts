/**
 * "Check my setup" over HTTP (T-189, D-407; service: system-setup.ts),
 * mounted by `staffApiRoutes` behind the same session, CSRF, origin, size,
 * type and per-session rules as every staff route (D-079), loaded on first
 * use (staff-api.ts `SETUP_ROUTES`). System managers only.
 *
 * - `GET /api/system/setup`: what only the server knows, as yes or no:
 *   whether the secret key and an old one are set, whether the public
 *   reader and mail are set up; and the number of active system managers.
 *   Never a value of a setting: server settings stay in the server's
 *   environment, and the browser is never asked to type one.
 * - `POST /api/system/setup/test-email`: a test message to the asking
 *   system manager's own address (fixed words), at most
 *   `SETUP_TESTS_PER_HOUR` an hour per person counted in the database, in
 *   the mail's bulk lane so it never takes a security notice's room; each
 *   one queued is in the change log, who asked and when, never the address
 *   (S-418). `202` when it is queued; `409 mail_not_set_up` without a real sender; `429`
 *   past the limit.
 * - `PUT /api/system/setup/organization` (T-189b, D-534): the
 *   organization's postal address and contact email (`contactAddress`,
 *   `contactEmail`; an empty one clears it). A System settings change, so
 *   it asks for a recent sign-in like the time zone's.
 * - `POST /api/system/setup/finish` (T-189b): marks the setup finished, so
 *   the admin stops offering it; finishing again keeps the first time.
 */
import { insertSystemEvent, type Queryable } from "@oculus/db";
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { MailContentError, type SetupTestMailInput } from "./mail-messages.js";
import { MailRefusedError } from "./mail-outbox.js";
import { databaseCounts, type RateBucket, type SharedCounts } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

/** What the server knows about its own settings, as yes or no (never a value). */
export interface SetupApiOptions {
  readonly secretKeySet?: boolean;
  readonly previousSecretKeySet?: boolean;
  readonly publicReaderSet?: boolean;
  /** A real mail sender (SMTP or an email service), not the development one. */
  readonly mailAvailable?: boolean;
  readonly deliverTest?: (message: SetupTestMailInput) => Promise<void>;
}

/** Test messages one person may ask for in an hour, counted in the database (one-request mode). */
export const SETUP_TESTS_PER_HOUR = 3;

interface Shared {
  readonly db: Queryable;
  /** Counts kept across requests; the database's by default. */
  readonly counts?: SharedCounts;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

export function setupApiRoutes(options: SetupApiOptions, shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const counts = shared.counts ?? databaseCounts(shared.db);
  const deliver = options.mailAvailable === true ? options.deliverTest : undefined;
  const mail = deliver !== undefined;
  return [
    {
      method: "GET",
      path: "/api/system/setup",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const facts = await service.systemSetupFacts(context);
        if (!facts.ok) return refused(facts, reply, log);
        return {
          secretKeySet: options.secretKeySet === true,
          previousSecretKeySet: options.previousSecretKeySet === true,
          publicReaderSet: options.publicReaderSet === true,
          mailAvailable: mail,
          systemManagers: facts.value.systemManagers,
          organizationName: facts.value.organizationName,
          contactAddress: facts.value.organization.contactAddress,
          contactEmail: facts.value.organization.contactEmail,
          setupFinishedAt: facts.value.organization.setupFinishedAt,
        };
      }),
    },
    {
      method: "PUT",
      path: "/api/system/setup/organization",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["contactAddress", "contactEmail"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const saved = await service.saveOrganizationContact(context, {
          contactAddress: body.contactAddress ?? null,
          contactEmail: body.contactEmail ?? null,
        });
        if (!saved.ok) return refused(saved, reply, log);
        return saved.value;
      }),
    },
    {
      method: "POST",
      path: "/api/system/setup/finish",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const done = await service.finishSystemSetup(context);
        if (!done.ok) return refused(done, reply, log);
        return done.value;
      }),
    },
    {
      method: "POST",
      path: "/api/system/setup/test-email",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const facts = await service.systemSetupFacts(context);
        if (!facts.ok) return refused(facts, reply, log);
        if (deliver === undefined) throw new Refusal(409, "mail_not_set_up");
        // Counted in the database, so one-request mode (a fresh process per
        // request) can't send without end from a shared host's mail allowance.
        if (!(await counts.take("setupTest", facts.value.email, SETUP_TESTS_PER_HOUR, 3_600_000))) {
          throw new Refusal(429, "rate_limited");
        }
        try {
          await deliver({ email: facts.value.email, at: new Date().toISOString() });
        } catch (error) {
          if (error instanceof MailRefusedError) throw new Refusal(429, "rate_limited");
          if (error instanceof MailContentError) throw new Refusal(503, "mail_refused");
          throw error;
        }
        // In the change log (S-418, D-563): who asked and when, never the address.
        try {
          await insertSystemEvent(shared.db, { actorId: session.userId, kind: "setup_test_mail" });
        } catch (error) {
          log({
            event: "service_error",
            operation: "setupTestMailLog",
            name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
          });
        }
        reply.status(202);
        return { queued: true };
      }),
    },
  ];
}
