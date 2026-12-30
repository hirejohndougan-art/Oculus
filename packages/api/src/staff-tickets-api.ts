/**
 * Tickets over HTTP (S-3310, D-1502; service: staff-tickets.ts), mounted by
 * `staffApiRoutes` behind the same rules as every staff route (D-079), and
 * loaded on first use.
 *
 * - `GET /api/staff-tickets?view=everyone|mine|ideas`: `{ tickets, manager }`;
 *   `POST /api/staff-tickets` `{ kind, title, body, weight?, place?, technical?, records?, files? }`: `{ number }`.
 * - `GET /api/similar-tickets?words=`: `{ tickets }`.
 * - `GET /api/staff-tickets/:number`; `PUT` `{ state?, handler?, passed? }`;
 *   `POST /api/staff-tickets/:number/posts` `{ body, records?, files?, note? }`;
 *   `PUT /api/staff-tickets/:number/joined` `{ joined }`: each the ticket, whole.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  refused as refusedBy,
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

/** One that isn't there and one that isn't this person's to read are one 404. */
const refused: typeof refusedBy = (result, reply, log) => {
  if (result.issues.some((i) => i.code === "unknown_ticket")) throw new Refusal(404, "not_found");
  return refusedBy(result, reply, log);
};

const one = (value: string | readonly string[] | undefined): string | undefined =>
  typeof value === "string" ? value : value?.[0];
const numberOf = (request: OculusRequest): number =>
  /^\d{1,9}$/.test(request.params.number ?? "") ? Number(request.params.number) : 0;

/** The version running, for a ticket's technical details. */
async function version(): Promise<string> {
  const [{ RUNNING_ROOT }, { runningVersionOf }] = await Promise.all([
    import("./update-manager.js"),
    import("./update-github.js"),
  ]);
  return (await runningVersionOf(RUNNING_ROOT).catch(() => null)) ?? "development";
}

export function staffTicketsApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/staff-tickets",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.staffTickets(context, one(request.query.view) ?? "mine");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/staff-tickets",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const technical =
          typeof body.technical === "string" && body.technical !== ""
            ? `${body.technical}; Oculus ${await version()}`
            : undefined;
        const result = await service.sendTicket(context, {
          ...body,
          ...(technical === undefined ? {} : { technical }),
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/similar-tickets",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.similarTickets(context, one(request.query.words) ?? "");
        return result.ok ? { tickets: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/staff-tickets/:number",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.staffTicket(context, numberOf(request));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/staff-tickets/:number",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.changeTicketOf(
          context,
          numberOf(request),
          objectBody(request),
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/staff-tickets/:number/posts",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.answerTicket(context, numberOf(request), objectBody(request));
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/staff-tickets/:number/joined",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["joined"], reply);
        if (extra) return extra;
        const result = await service.joinTicket(context, numberOf(request), body.joined);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
