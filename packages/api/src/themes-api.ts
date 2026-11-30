/**
 * Themes and each site's theme settings over HTTP (T-079b, D-135, on
 * D-132), mounted by `staffApiRoutes` behind the same session, CSRF,
 * origin, size, type and per-session rules as every staff route (D-079).
 * The service decides who may do what (themes.ts there): installing is
 * for system managers, a site's settings for that site's managers, and a
 * site out of reach answers `404 not_found` like a missing one.
 *
 * - `GET /api/themes`: the installed themes, each `{ theme, revision,
 *   installedAt }`.
 * - `POST /api/themes` `{ theme }`: installs a new theme (the parsed JSON
 *   of its file). `201`, `ETag: "v<revision>"`, and `{ theme, revision,
 *   warnings }`. Needs a recent sign-in (D-072, as other System changes).
 * - `PUT /api/themes/:key` `{ theme }` with `If-Match: "v<revision>"`:
 *   installs a new version of the theme `key` (the file's own key must be
 *   the same). Refused (`422`, `sites_would_fail`) while a site using it
 *   would fail the contrast check with its own adjustments. Recent sign-in.
 * - `GET /api/sites/:id/theme`: the site's settings (`{ settings: null }`
 *   before it has chosen a theme), with `ETag: "v<version>"`.
 * - `PUT /api/sites/:id/theme` `{ themeKey, adjustments }`, with
 *   `If-None-Match: *` the first time or `If-Match: "v<version>"`: saves
 *   them. Colours too low in contrast are `422` (`low_contrast`, naming the
 *   pair and the ratio); ones close to the line are saved and listed in
 *   `warnings`.
 *
 * A theme is data only (D-132): nothing in a request or a reply here is
 * ever run, fetched or written into a page as markup.
 */
import { issue } from "@oculus/core";
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  newOrMatch,
  objectBody,
  onlyKeys,
  recentSignIn,
  refused,
  VERSION_TAG,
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

export function themeApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  return [
    {
      method: "GET",
      path: "/api/themes",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listThemes(context);
        return result.ok ? { themes: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/themes",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["theme"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.installTheme(context, body.theme, { expectedRevision: 0 });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.revision)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/themes/:key",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const revision = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["theme"], reply);
        if (extra) return extra;
        const key = request.params.key ?? "";
        // Who and how recently first, as every other write: someone who may
        // not install (only system managers may, the service's
        // `system.plugins`) learns nothing about the file's checks.
        recentSignIn(session);
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        // The file must be a version of the theme named in the path.
        const fileKey =
          typeof body.theme === "object" && body.theme !== null
            ? (body.theme as { key?: unknown }).key
            : undefined;
        if (fileKey !== key) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["theme", "key"],
                "key_mismatch",
                "This theme file is for another theme than the one being updated.",
              ),
            ],
          };
        }
        const result = await service.installTheme(context, body.theme, {
          expectedRevision: revision,
        });
        if (!result.ok) {
          // A theme that isn't installed: the unknown path's 404.
          if (result.issues.some((i) => i.code === "unknown_theme")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        reply.header("etag", `"v${String(result.value.revision)}"`);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/theme",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteTheme(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        if (result.value === null) return { settings: null };
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { settings: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/theme",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["themeKey", "adjustments"], reply);
        if (extra) return extra;
        const result = await service.saveSiteTheme(context, request.params.id ?? "", body, {
          expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { settings: result.value };
      }),
    },
  ];
}
