/**
 * Staff routes for links that open the deed form for one donor (T-067d1,
 * D-160), on the admin's host, signed in:
 *
 * - `GET /api/deed-form-links`: the organization's links, newest first,
 *   never their secrets (`donors.view`).
 * - `POST /api/deed-form-links` `{ siteId, templateId, note?, days? }`: a new
 *   link (`donors.edit`); 201 with the link and, this once, its address on
 *   the site's host (`path`, `/deed-of-gift/link?t=<secret>`: in the query
 *   string, which the server never logs), which only the person who made
 *   it sees.
 * - `POST /api/deed-form-links/:id/revoke`: withdraws an open link
 *   (`donors.edit`); a used or withdrawn one is 409 `link_closed`.
 *
 * Another organization's link answers 404, like a missing one.
 */
import type { RecordService, ServiceRefusal } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** Where a link opens the form on the site's host. */
export function deedFormLinkPath(token: string): string {
  return `/deed-of-gift/link?t=${token}`;
}

export function deedFormLinkApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  function refusedHere(result: ServiceRefusal, reply: OculusReply): unknown {
    const codes = result.issues.map((i) => i.code);
    if (codes.includes("unknown_link")) throw new Refusal(404, "not_found");
    if (codes.includes("link_closed")) {
      reply.status(409);
      return { error: "link_closed", issues: result.issues };
    }
    return refused(result, reply, log);
  }

  return [
    {
      method: "GET",
      path: "/api/deed-form-links",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listDeedFormLinks(context);
        return result.ok ? { links: result.value } : refusedHere(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/deed-form-links",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.createDeedFormLink(context, objectBody(request));
        if (!result.ok) return refusedHere(result, reply);
        reply.status(201);
        return { link: result.value.link, path: deedFormLinkPath(result.value.token) };
      }),
    },
    {
      method: "POST",
      path: "/api/deed-form-links/:id/revoke",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) {
          const extra = onlyKeys(objectBody(request), [], reply);
          if (extra !== undefined) return extra;
        }
        const result = await service.revokeDeedFormLink(context, request.params.id ?? "");
        return result.ok ? { link: result.value } : refusedHere(result, reply);
      }),
    },
  ];
}
