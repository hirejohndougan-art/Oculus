/**
 * Visitor groups and cultural protocols over HTTP (T-172d, D-507; service:
 * cultural-protocols.ts, D-502), mounted by `staffApiRoutes` behind the same
 * session, CSRF, origin, size, type and per-session rules as every staff
 * route (D-079), and loaded on first use (staff-api.ts `PROTOCOL_ROUTES`).
 * The service decides who may do what: a site the person can't manage (or
 * another organization's, or none) answers 404, as a missing group or
 * protocol does.
 *
 * - `GET /api/sites/:id/visitor-groups`: `{ groups }`.
 * - `POST` there `{ name, kind, description? }`: makes one; `PUT
 *   /api/sites/:id/visitor-groups/:groupId` the same body changes one;
 *   both answer `{ groups }`. `DELETE` that address removes one no
 *   protocol names (`group_in_use` otherwise).
 * - `GET /api/sites/:id/cultural-protocols`: `{ protocols }` (also for the
 *   site's records' editors and publishers, to choose from).
 * - `POST` there `{ name, access, groupIds?, season?, description? }`, `PUT
 *   /api/sites/:id/cultural-protocols/:protocolId`, `DELETE` that address:
 *   as groups (`protocol_in_use` while a record is under it).
 * - `GET /api/records/:id/cultural-protocol`: the record's protocol, when it
 *   was put under it, and `canSet` and `canChange`.
 * - `PUT` there `{ protocolId }` (`null` takes it off): the same reply.
 *
 * Visitors (T-172c, D-658; service: visitor-members.ts), the site's managers
 * only, as its groups:
 * - `GET /api/sites/:id/visitor-sign-in`: `{ on, email }`: whether the
 *   public may sign in on the site, and whether this server can email the
 *   codes it takes. `PUT` there `{ on }`: the same reply.
 * - `GET /api/sites/:id/visitor-groups/:groupId/members`: `{ members }`.
 *   `POST` there `{ email }` adds one; `PUT …/members/:visitorId`
 *   `{ steward }` makes them a steward of the group or ends it; `DELETE`
 *   that address takes them out. Each answers `{ members }`.
 * - `GET /api/sites/:id/visitor-providers` (S-655, D-801): `{ providers,
 *   canEdit }`: Google and Microsoft, whether the organization's details for
 *   each are entered (`ready`), whether the site offers it (`on`), and the
 *   `callback` address to register with it. `PUT …/:provider` `{ on }`: the
 *   same reply.
 * - `PUT /api/system/visitor-providers/:provider` `{ clientId,
 *   clientSecret?, version }` enters or changes the details, `DELETE` removes
 *   them: system managers, after a recent sign-in; 204.
 *
 * STAFF ONLY: a visitor's own sign-in opens none of these. Every value in a reply is data: nothing here is rendered as
 * markup.
 */
import type { SecretKeyring } from "@oculus/db";
import type { RecordService, VisitorProvidersView } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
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
  /** Whether visitors' codes can be emailed from this server (T-172c). */
  readonly visitorMail?: boolean;
  /** The keyring visitors' provider details are sealed with (S-655). */
  readonly keyring?: SecretKeyring;
  /** A site's own address as visitors reach it. */
  readonly visitorAddress?: (organizationId: string, siteId: string) => string | undefined;
}

/**
 * A refusal whose every issue is one of `missing` (the site, or the group or
 * protocol the address names, not there for this person) is 404 with
 * nothing else; any other is answered as every staff route answers it.
 */
function notThere(
  result: { readonly ok: false; readonly issues: readonly { readonly code: string }[] },
  missing: readonly string[],
): void {
  if (result.issues.length > 0 && result.issues.every((i) => missing.includes(i.code))) {
    throw new Refusal(404, "not_found");
  }
}

const SITE = ["unknown_site"] as const;
const GROUP = ["unknown_site", "unknown_group"] as const;
const MEMBER = ["unknown_site", "unknown_group", "unknown_member"] as const;
const PROVIDER = ["unknown_site", "unknown_provider"] as const;
const PROTOCOL = ["unknown_site", "unknown_protocol"] as const;

function noBody(request: OculusRequest): void {
  if (request.body !== undefined) throw new Refusal(400, "bad_body");
}

export function protocolApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const email = shared.visitorMail === true;
  const site = (request: OculusRequest) => request.params.id ?? "";
  const group = (request: OculusRequest) => request.params.groupId ?? "";
  const visitor = (request: OculusRequest) => request.params.visitorId ?? "";
  /** With the address to register with each provider: null where the site has none here. */
  const providersOf = (
    context: { readonly organizationId: string },
    request: OculusRequest,
    value: VisitorProvidersView,
  ) => {
    const address = shared.visitorAddress?.(context.organizationId, site(request));
    return {
      canEdit: value.canEdit,
      providers: value.providers.map((p) => ({
        ...p,
        callback:
          address === undefined ? null : `${address}/site/account/provider/${p.provider}/callback`,
      })),
    };
  };
  return [
    {
      method: "GET",
      path: "/api/sites/:id/visitor-groups",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listVisitorGroups(context, site(request));
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        return { groups: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/visitor-groups",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const result = await service.saveVisitorGroup(context, site(request), null, body);
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        reply.status(201);
        return { groups: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/visitor-groups/:groupId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const result = await service.saveVisitorGroup(
          context,
          site(request),
          request.params.groupId ?? "",
          body,
        );
        if (!result.ok) {
          notThere(result, GROUP);
          return refused(result, reply, log);
        }
        return { groups: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/visitor-groups/:groupId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        noBody(request);
        const result = await service.removeVisitorGroup(
          context,
          site(request),
          request.params.groupId ?? "",
        );
        if (!result.ok) {
          notThere(result, GROUP);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/cultural-protocols",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listCulturalProtocols(context, site(request));
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        return { protocols: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/cultural-protocols",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const result = await service.saveCulturalProtocol(context, site(request), null, body);
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        reply.status(201);
        return { protocols: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/cultural-protocols/:protocolId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const result = await service.saveCulturalProtocol(
          context,
          site(request),
          request.params.protocolId ?? "",
          body,
        );
        if (!result.ok) {
          notThere(result, PROTOCOL);
          return refused(result, reply, log);
        }
        return { protocols: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/cultural-protocols/:protocolId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        noBody(request);
        const result = await service.removeCulturalProtocol(
          context,
          site(request),
          request.params.protocolId ?? "",
        );
        if (!result.ok) {
          notThere(result, PROTOCOL);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/cultural-protocol",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordProtocol(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/cultural-protocol",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["protocolId"], reply);
        if (extra) return extra;
        const result = await service.setRecordProtocol(context, request.params.id ?? "", {
          protocolId: body.protocolId,
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/visitor-sign-in",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.visitorSignIn(context, site(request));
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        return { on: result.value.on, email };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/visitor-sign-in",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["on"], reply);
        if (extra) return extra;
        const result = await service.setVisitorSignIn(context, site(request), { on: body.on });
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        return { on: result.value.on, email };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/visitor-providers",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.visitorProviders(context, site(request));
        if (!result.ok) {
          notThere(result, SITE);
          return refused(result, reply, log);
        }
        return providersOf(context, request, result.value);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/visitor-providers/:provider",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["on"], reply);
        if (extra) return extra;
        const result = await service.setSiteVisitorProvider(
          context,
          site(request),
          request.params.provider ?? "",
          { on: body.on },
        );
        if (!result.ok) {
          notThere(result, PROVIDER);
          return refused(result, reply, log);
        }
        return providersOf(context, request, result.value);
      }),
    },
    {
      method: "PUT",
      path: "/api/system/visitor-providers/:provider",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["clientId", "clientSecret", "version"], reply);
        if (extra) return extra;
        recentSignIn(session);
        if (shared.keyring === undefined) throw new Refusal(503, "sign_in_providers_unavailable");
        const result = await service.saveVisitorProvider(
          context,
          request.params.provider ?? "",
          body,
          shared.keyring,
        );
        if (!result.ok) {
          notThere(result, PROVIDER);
          return refused(result, reply, log);
        }
        reply.status(204);
        return undefined;
      }),
    },
    {
      method: "DELETE",
      path: "/api/system/visitor-providers/:provider",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        noBody(request);
        recentSignIn(session);
        const result = await service.removeVisitorProvider(context, request.params.provider ?? "");
        if (!result.ok) {
          notThere(result, PROVIDER);
          return refused(result, reply, log);
        }
        reply.status(204);
        return undefined;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/visitor-groups/:groupId/members",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listVisitorGroupMembers(
          context,
          site(request),
          group(request),
        );
        if (!result.ok) {
          notThere(result, GROUP);
          return refused(result, reply, log);
        }
        return { members: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/visitor-groups/:groupId/members",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["email"], reply);
        if (extra) return extra;
        const result = await service.addVisitorGroupMember(context, site(request), group(request), {
          email: body.email,
        });
        if (!result.ok) {
          notThere(result, GROUP);
          return refused(result, reply, log);
        }
        reply.status(201);
        return { members: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/visitor-groups/:groupId/members/:visitorId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["steward"], reply);
        if (extra) return extra;
        const result = await service.changeVisitorGroupMember(
          context,
          site(request),
          group(request),
          visitor(request),
          { steward: body.steward },
        );
        if (!result.ok) {
          notThere(result, MEMBER);
          return refused(result, reply, log);
        }
        return { members: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/visitor-groups/:groupId/members/:visitorId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        noBody(request);
        const result = await service.removeVisitorGroupMember(
          context,
          site(request),
          group(request),
          visitor(request),
        );
        if (!result.ok) {
          notThere(result, MEMBER);
          return refused(result, reply, log);
        }
        return { members: result.value };
      }),
    },
  ];
}
