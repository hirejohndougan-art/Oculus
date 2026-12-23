/**
 * Community records over HTTP (T-174, D-661; service:
 * community-records.ts), mounted by `staffApiRoutes` behind the same
 * session, CSRF, origin, size, type and per-session rules as every staff
 * route (D-079), and loaded on first use (staff-api.ts
 * `COMMUNITY_RECORD_ROUTES`). The service decides who may do what.
 *
 * - `GET /api/records/:id/community-records`: `{ recordId,
 *   communityRecords, invitations, canEdit, canPublish }`. Someone who may
 *   not change them gets only those the public may read.
 * - `POST` there `{ voice, credit, author?, title, description, dates?,
 *   names?, language?, contactEmail?, staffNote? }`: writes one down, a
 *   draft (201, the same reply).
 * - `PUT /api/records/:id/community-records/:communityId`: the same fields
 *   and `version`, the one read (412 `version_conflict` when it moved on).
 * - `POST …/:communityId/move` `{ action, version, note? }`: `submit`,
 *   `publish` (409 `review_required` unless it is in review), `return` or
 *   `withdraw`.
 * - `PUT …/:communityId/protocol` `{ protocolId }`, or null to take it off.
 * - `DELETE …/:communityId`: removes one that isn't published.
 * - `GET /api/records/:id/community-records/history`: `{ changes }`.
 * - `GET /api/sites/:siteId/community-records/waiting`: `{ waiting }`, those
 *   waiting for review on the site.
 * - `POST /api/records/:id/community-invitations` `{ voice, invited,
 *   message?, days?, emailTo? }`: a one-time link (201): the invitation and,
 *   this once, its address on the site's host (`path`, and the whole `url`
 *   when the site's public address is known). The secret is in the query
 *   string, which the server never logs. With `emailTo` it is emailed too
 *   (409 `mail_not_set_up` without a mail sender, 409 `site_not_public` when
 *   the site has no public address here, 502 `mail_failed`: no link is left
 *   open).
 * - `DELETE /api/records/:id/community-invitations/:invitationId`:
 *   withdraws an open one.
 *
 * STAFF ONLY. Every value in a reply is data: nothing here is rendered as
 * markup.
 */
import { normalizeEmail } from "@oculus/core";
import { sql, type Queryable } from "@oculus/db";
import type { RecordService, ServiceRefusal } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { CommunityInvitationMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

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
  /** A site's public origin, when it is one of this server's public sites. */
  readonly siteOrigin?: (siteId: string) => string | undefined;
  /** Sends an invitation (the mailer's, D-085); without it, none can be emailed. */
  readonly deliver?: (message: CommunityInvitationMailInput) => Promise<void>;
}

/** Where an invitation opens the form on the site's host. */
export function communityInvitationPath(token: string): string {
  return `/site/community-record?t=${token}`;
}

const MISSING = new Set([
  "unknown_community_record",
  "unknown_invitation",
  "unknown_site",
  "unknown_record",
]);

export function communityRecordApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const id = (request: OculusRequest) => request.params.id ?? "";
  const communityId = (request: OculusRequest) => request.params.communityId ?? "";

  function no(result: ServiceRefusal, reply: OculusReply): unknown {
    if (result.issues.length > 0 && result.issues.every((i) => MISSING.has(i.code))) {
      throw new Refusal(404, "not_found");
    }
    return refused(result, reply, log);
  }
  const noBody = (request: OculusRequest): void => {
    if (request.body !== undefined) throw new Refusal(400, "bad_body");
  };

  return [
    {
      method: "GET",
      path: "/api/records/:id/community-records",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.communityRecords(context, id(request));
        return result.ok ? result.value : no(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/community-records",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.saveCommunityRecord(
          context,
          id(request),
          null,
          objectBody(request),
        );
        if (!result.ok) return no(result, reply);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/community-records/:communityId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const { version, ...words } = objectBody(request);
        const result = await service.saveCommunityRecord(
          context,
          id(request),
          communityId(request),
          words,
          version,
        );
        return result.ok ? result.value : no(result, reply);
      }),
    },
    {
      method: "DELETE",
      path: "/api/records/:id/community-records/:communityId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        noBody(request);
        const result = await service.removeCommunityRecord(
          context,
          id(request),
          communityId(request),
        );
        return result.ok ? result.value : no(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/community-records/:communityId/move",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.moveCommunityRecord(
          context,
          id(request),
          communityId(request),
          objectBody(request),
        );
        return result.ok ? result.value : no(result, reply);
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/community-records/:communityId/protocol",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.setCommunityRecordProtocol(
          context,
          id(request),
          communityId(request),
          objectBody(request),
        );
        return result.ok ? result.value : no(result, reply);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/community-records/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.communityRecordHistory(context, id(request));
        return result.ok ? { changes: result.value } : no(result, reply);
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/community-records/waiting",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.waitingCommunityRecords(context, request.params.siteId ?? "");
        return result.ok ? { waiting: result.value } : no(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/community-invitations",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const { emailTo, ...input } = objectBody(request);
        const email = typeof emailTo === "string" ? normalizeEmail(emailTo.trim()) : undefined;
        if (emailTo !== undefined) {
          if (email === undefined) {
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
          if (shared.deliver === undefined) throw new Refusal(409, "mail_not_set_up");
        }
        const result = await service.inviteCommunityRecord(context, id(request), input);
        if (!result.ok) return no(result, reply);
        const { invitation, token } = result.value;
        const origin = shared.siteOrigin?.(invitation.siteId);
        let emailed = false;
        if (email !== undefined && shared.deliver !== undefined) {
          // Not sent: the link is withdrawn, so no unsent secret stays open.
          const undo = async (status: 409 | 502, code: string): Promise<never> => {
            await service.withdrawCommunityInvitation(context, id(request), invitation.id);
            throw new Refusal(status, code);
          };
          if (origin === undefined) return undo(409, "site_not_public");
          const [site] =
            shared.db === undefined
              ? []
              : await shared.db.rows<{ organizationName: string; siteName: string }>(sql`
                  SELECT o.name AS "organizationName", s.name AS "siteName"
                  FROM public.sites s JOIN public.organizations o ON o.id = s.organization_id
                  WHERE s.organization_id = ${context.organizationId}::uuid
                    AND s.id = ${invitation.siteId}::uuid`);
          try {
            await shared.deliver({
              email,
              token,
              siteOrigin: origin,
              organizationName: site?.organizationName ?? "Your historical society",
              siteName: site?.siteName ?? "its website",
              expiresAt: invitation.expiresAt,
            });
            emailed = true;
          } catch {
            return undo(502, "mail_failed");
          }
        }
        const path = communityInvitationPath(token);
        reply.status(201);
        return {
          invitation,
          path,
          ...(origin === undefined ? {} : { url: `${origin}${path}` }),
          emailed,
        };
      }),
    },
    {
      method: "DELETE",
      path: "/api/records/:id/community-invitations/:invitationId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        noBody(request);
        const result = await service.withdrawCommunityInvitation(
          context,
          id(request),
          request.params.invitationId ?? "",
        );
        return result.ok ? result.value : no(result, reply);
      }),
    },
  ];
}
