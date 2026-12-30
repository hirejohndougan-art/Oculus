/**
 * The Sites screen over HTTP (S-3340, S-3350, D-1505, D-1506; service:
 * sites-managed.ts), mounted by `staffApiRoutes` behind the same rules as
 * every staff route (D-079), and loaded on first use. Every answer is the
 * screen again: `{ systemManager, mayCreate, trashDays, sites }`, with where
 * their addresses go (`base`, null when this install serves none at a path)
 * and those the server's settings file holds (`fixed`).
 *
 * - `GET /api/managed-sites`.
 * - `POST /api/managed-sites/:id/deletion` `{ name, reason }`: asks; a system
 *   manager's goes to the trash. `PUT` `{ approve }`: a system manager's
 *   answer. `DELETE`: takes the request back.
 * - `POST /api/managed-sites/:id/restore`: out of the trash.
 *
 * Every change needs a recent sign-in. A site out of reach answers 404, and
 * what keeps a site from being deleted `409 site_in_use` with each reason.
 */
import type { ManagedSites, RecordService, ServiceResult } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  /** Sites at a path on the admin's address (S-197). */
  readonly paths:
    | {
        readonly base: string;
        readonly fixed: readonly { readonly name: string; readonly siteId: string }[];
      }
    | undefined;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const IN_USE: ReadonlySet<string> = new Set([
  "last_site",
  "loans_open",
  "shared_elsewhere",
  "used_elsewhere",
  "gifts_elsewhere",
  "on_portal",
]);
const CONFLICTS: ReadonlySet<string> = new Set(["already_asked", "not_asked", "not_in_trash"]);

export function managedSiteApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, paths } = shared;
  function answer(result: ServiceResult<ManagedSites>, reply: OculusReply): unknown {
    if (result.ok) {
      const { sites, ...rest } = result.value;
      const fixed = (paths?.fixed ?? []).filter((f) => sites.some((s) => s.siteId === f.siteId));
      return { ...rest, sites, base: paths?.base ?? null, fixed };
    }
    const code = result.issues[0]?.code ?? "";
    if (code === "unknown_site") throw new Refusal(404, "not_found");
    if (IN_USE.has(code) || CONFLICTS.has(code)) {
      reply.status(409);
      return { error: IN_USE.has(code) ? "site_in_use" : code, issues: result.issues };
    }
    return refused(result, reply, log);
  }
  /** A change: only after the password and a code were entered lately, for whoever may see the screen. */
  const change = (
    act: (
      request: OculusRequest,
      reply: OculusReply,
      context: Parameters<Handler>[2]["context"],
    ) => Promise<unknown>,
  ) =>
    signedIn("write", true, async (request, reply, { session, context }) => {
      if (!session.recentlyAuthenticated) {
        const may = await service.managedSites(context);
        if (!may.ok) return answer(may, reply);
        throw new Refusal(403, "reauthentication_required");
      }
      return act(request, reply, context);
    });
  const siteId = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/managed-sites",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(await service.managedSites(context), reply),
      ),
    },
    {
      method: "POST",
      path: "/api/managed-sites/:id/deletion",
      handler: change(async (request, reply, context) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["name", "reason"], reply);
        if (extra) return extra;
        return answer(await service.askSiteDeletion(context, siteId(request), body), reply);
      }),
    },
    {
      method: "PUT",
      path: "/api/managed-sites/:id/deletion",
      handler: change(async (request, reply, context) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["approve"], reply);
        if (extra) return extra;
        return answer(
          await service.answerSiteDeletion(context, siteId(request), body.approve),
          reply,
        );
      }),
    },
    {
      method: "DELETE",
      path: "/api/managed-sites/:id/deletion",
      handler: change(async (request, reply, context) =>
        answer(await service.cancelSiteDeletion(context, siteId(request)), reply),
      ),
    },
    {
      method: "POST",
      path: "/api/managed-sites/:id/restore",
      handler: change(async (request, reply, context) =>
        answer(await service.restoreSite(context, siteId(request)), reply),
      ),
    },
  ];
}
