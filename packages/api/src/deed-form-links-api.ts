/**
 * Staff routes for links that open the deed form for one donor (T-067d1,
 * D-160), on the admin's host, signed in:
 *
 * - `GET /api/deed-form-links`: the organization's links, newest first,
 *   never their secrets (`donors.view`); `?accessionId=` only those made for
 *   one accession (S-617). Each says when it was first opened.
 * - `POST /api/deed-form-links` `{ siteId, templateId, note?, days?,
 *   accessionId? }`: a new
 *   link (`donors.edit`); 201 with the link and, this once, its address on
 *   the site's host (`path`, `/deed-of-gift/link?t=<secret>`: in the query
 *   string, which the server never logs), which only the person who made
 *   it sees.
 *   With `emailTo` (T-067d2) the link is also emailed to the donor, from the
 *   site's own address (409 `mail_not_set_up` without a mail sender, 409
 *   `site_not_public` when the site has no public address here; nothing is
 *   made either way). When the site's public address is known the reply
 *   also has the whole `url`, for staff to copy or open on a tablet.
 * - `POST /api/deed-form-links/:id/revoke`: withdraws an open link
 *   (`donors.edit`); a used or withdrawn one is 409 `link_closed`.
 *
 * Another organization's link answers 404, like a missing one.
 */
import type { RecordService, ServiceRefusal } from "@oculus/service";
import { normalizeEmail } from "@oculus/core";
import { sql, type Queryable } from "@oculus/db";
import { Refusal } from "./errors.js";
import type { DeedFormLinkMailInput } from "./mail-messages.js";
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
  /** The staff connection, for the organization's and site's names in an emailed link. */
  readonly db?: Queryable;
  /** A site's public origin, when it is one of this server's public sites (T-067d2). */
  readonly siteOrigin?: (siteId: string) => string | undefined;
  /** Sends a link to a donor (the mailer's, D-085); without it, links can't be emailed. */
  readonly deliver?: (message: DeedFormLinkMailInput) => Promise<void>;
}

/** Where a link opens the form on the site's host. */
export function deedFormLinkPath(token: string): string {
  return `/deed-of-gift/link?t=${token}`;
}

export function deedFormLinkApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const originOf = (siteId: unknown): string | undefined =>
    typeof siteId === "string" ? shared.siteOrigin?.(siteId) : undefined;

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
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listDeedFormLinks(context, request.query.accessionId);
        return result.ok ? { links: result.value } : refusedHere(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/deed-form-links",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const { emailTo, ...input } = objectBody(request);
        const origin = originOf(input.siteId);
        if (emailTo !== undefined) {
          if (typeof emailTo !== "string" || normalizeEmail(emailTo) === undefined) {
            reply.status(422);
            return {
              error: "invalid",
              issues: [
                {
                  path: ["emailTo"],
                  code: "invalid_email",
                  message: "This is an email address, like name@example.org.",
                },
              ],
            };
          }
          // Refused before anything is made: an emailed link needs mail and the site's address.
          if (shared.deliver === undefined) throw new Refusal(409, "mail_not_set_up");
          if (origin === undefined) throw new Refusal(409, "site_not_public");
        }
        const result = await service.createDeedFormLink(context, input);
        if (!result.ok) return refusedHere(result, reply);
        const path = deedFormLinkPath(result.value.token);
        let emailed = false;
        if (typeof emailTo === "string" && origin !== undefined && shared.deliver !== undefined) {
          const [site] =
            shared.db === undefined
              ? []
              : await shared.db.rows<{ organizationName: string; siteName: string }>(sql`
                  SELECT o.name AS "organizationName", s.name AS "siteName"
                  FROM public.sites s JOIN public.organizations o ON o.id = s.organization_id
                  WHERE s.organization_id = ${context.organizationId}::uuid
                    AND s.id = ${result.value.link.siteId}::uuid`);
          try {
            await shared.deliver({
              email: normalizeEmail(emailTo) ?? emailTo,
              token: result.value.token,
              siteOrigin: origin,
              organizationName: site?.organizationName ?? "Your historical society",
              siteName: site?.siteName ?? "its website",
              expiresAt: result.value.link.expiresAt,
            });
            emailed = true;
          } catch {
            // Not sent: the link is withdrawn, so no unsent secret stays open.
            await service.revokeDeedFormLink(context, result.value.link.id);
            throw new Refusal(502, "mail_failed");
          }
        }
        reply.status(201);
        return {
          link: result.value.link,
          path,
          ...(origin === undefined ? {} : { url: `${origin}${path}` }),
          emailed,
        };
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
