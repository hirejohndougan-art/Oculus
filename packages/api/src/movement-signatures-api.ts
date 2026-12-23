/**
 * Terms and signatures at entry and exit, and what is due back, over HTTP
 * (S-631, D-712; service: movement-signatures.ts), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079), and loaded on first use
 * (staff-api.ts `MOVEMENT_SIGNATURE_ROUTES`). The service decides who may do
 * what.
 *
 * - `GET /api/entry-terms?siteId=`: `{ text, version, starter?, mayEdit }`;
 *   `PUT` with `{ siteId, text, expectedVersion }` saves the next version.
 * - `GET /api/intakes/:id/signatures` and `GET /api/exits/:id/signatures`:
 *   `{ signatures, version, terms, maySign }`, the newest first; `POST` with
 *   `{ signerName, signature, termsVersion }` and `If-Match` keeps one.
 *   `201`, the intake's or exit's version in `ETag`.
 * - `GET /api/returns-due`: `{ due }`, intakes and exits due back within two
 *   weeks or late, the soonest first.
 * - `POST /api/return-reminders` `{ itemIds, note? }`: emails everyone who
 *   may change them (send-reminders.ts).
 *
 * A missing or unseen intake, exit or site is `404`. STAFF ONLY. Every value
 * in a reply is data: a signature is numbers or a name, never markup.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { DateReminderMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { sendReminders } from "./send-reminders.js";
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
  /** Queues a reminder; absent when Oculus has no mail set up. */
  readonly remind?: ((message: DateReminderMailInput) => Promise<void>) | undefined;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

function missing(result: { readonly issues: readonly { readonly code: string }[] }): void {
  if (result.issues.some((i) => i.code === "unknown_intake" || i.code === "unknown_exit")) {
    throw new Refusal(404, "not_found");
  }
}

export function movementSignatureApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, remind } = shared;
  const signatures = (
    kind: "intake" | "exit",
    path: "/api/intakes/:id/signatures" | "/api/exits/:id/signatures",
  ): OculusRoute[] => [
    {
      method: "GET",
      path,
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.movementSignatures(context, kind, request.params.id ?? "");
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["signerName", "signature", "termsVersion"], reply);
        if (extra) return extra;
        const result = await service.signMovement(
          context,
          kind,
          request.params.id ?? "",
          { ...body },
          expectedVersion,
        );
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(201).header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
  ];
  return [
    {
      method: "GET",
      path: "/api/entry-terms",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.entryTerms(context, request.query.siteId);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/entry-terms",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["siteId", "text", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveEntryTerms(
          context,
          body.siteId,
          body.text,
          body.expectedVersion,
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    ...signatures("intake", "/api/intakes/:id/signatures"),
    ...signatures("exit", "/api/exits/:id/signatures"),
    {
      method: "GET",
      path: "/api/returns-due",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.returnsDue(context);
        return result.ok ? { due: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/return-reminders",
      handler: signedIn("write", true, (request, reply, { context }) =>
        sendReminders(request, reply, log, {
          deliver:
            remind === undefined ? undefined : (mail) => remind({ ...mail, about: "returns" }),
          plan: (ids) => service.returnReminderPlan(context, ids),
          record: (ids, people) => service.recordReturnReminders(context, ids, people),
        }),
      ),
    },
  ];
}
