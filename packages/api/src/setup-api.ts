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
 *   system manager's own address (fixed words; the mail lane's
 *   per-recipient hourly limit). `202` when it is queued; `409
 *   mail_not_set_up` without a real sender.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { SetupTestMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

/** What the server knows about its own settings, as yes or no (never a value). */
export interface SetupApiOptions {
  readonly secretKeySet?: boolean;
  readonly previousSecretKeySet?: boolean;
  readonly publicReaderSet?: boolean;
  /** A real mail sender (SMTP or an email service), not the development one. */
  readonly mailAvailable?: boolean;
  readonly deliverTest?: (message: SetupTestMailInput) => Promise<void>;
}

interface Shared {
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
  const mail = options.mailAvailable === true && options.deliverTest !== undefined;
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
        };
      }),
    },
    {
      method: "POST",
      path: "/api/system/setup/test-email",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const facts = await service.systemSetupFacts(context);
        if (!facts.ok) return refused(facts, reply, log);
        if (!mail || options.deliverTest === undefined) {
          throw new Refusal(409, "mail_not_set_up");
        }
        await options.deliverTest({ email: facts.value.email, at: new Date().toISOString() });
        reply.status(202);
        return { queued: true };
      }),
    },
  ];
}
