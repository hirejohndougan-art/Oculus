/**
 * A site's news posts and events over the staff API (T-088j1, D-176),
 * for the site's managers (`site.settings` on that site; another site, or
 * another site's post or event, answers 404 like a missing one):
 *
 * - `GET /api/sites/:id/news`: `{ posts }`, newest date first, each
 *   `{ id, post: { title, slug, date, paragraphs, mediaId? }, state, version, … }`.
 * - `POST /api/sites/:id/news` `{ title, slug, date, paragraphs, mediaId?, state }`:
 *   a new post (201), checked whole by core; `mediaId` is one of the site's
 *   own pictures (S-2850); `state` is `draft` or
 *   `published`, and one dated ahead is public from that day on; an address another post of the site has is `slug_taken`.
 * - `PUT /api/sites/:id/news/:postId` (the same body, with
 *   `If-Match: "v<version>"`): its next version.
 * - `DELETE /api/sites/:id/news/:postId` (`If-Match`): deletes it.
 * - The same four for events under `/events`, the body
 *   `{ title, startsAt, endsAt, place?, paragraphs?, state }` (times as UTC
 *   instants); `{ events }`, soonest first, each with `importedFrom`.
 * - `GET /api/sites/:id/events/importable` (T-088j3, D-178, D-028): the
 *   published, not yet ended events of every other site on the install,
 *   `{ events: [{ sourceSiteId, eventId, site, organization, event }] }`,
 *   soonest first. The one read across organizations.
 * - `POST /api/sites/:id/events/import` `{ sourceSiteId, eventId }`: copies
 *   one as a new draft event of this site (201, `{ event }` with
 *   `importedFrom: { site, organization }`); one not offered is 404.
 *
 * Every value is data: nothing here is run or written into a page as
 * markup.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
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
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const POST_KEYS = ["title", "slug", "date", "paragraphs", "mediaId", "state"];
const EVENT_KEYS = ["title", "startsAt", "endsAt", "place", "paragraphs", "state"];

export function newsApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  return [
    {
      method: "GET",
      path: "/api/sites/:id/news",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listSiteNews(context, request.params.id ?? "");
        return result.ok ? { posts: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/news",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, POST_KEYS, reply);
        if (extra) return extra;
        const result = await service.saveNewsPost(context, request.params.id ?? "", null, body, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { post: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/news/:postId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, POST_KEYS, reply);
        if (extra) return extra;
        const result = await service.saveNewsPost(
          context,
          request.params.id ?? "",
          request.params.postId ?? "",
          body,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { post: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/news/:postId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const expectedVersion = ifMatchVersion(request);
        const result = await service.deleteNewsPost(
          context,
          request.params.id ?? "",
          request.params.postId ?? "",
          { expectedVersion },
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/events",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listSiteEvents(context, request.params.id ?? "");
        return result.ok ? { events: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/events",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, EVENT_KEYS, reply);
        if (extra) return extra;
        const result = await service.saveSiteEvent(context, request.params.id ?? "", null, body, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { event: result.value };
      }),
    },
    // Other sites' published events, and importing a copy (T-088j3, D-178, D-028).
    {
      method: "GET",
      path: "/api/sites/:id/events/importable",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listImportableEvents(context, request.params.id ?? "");
        return result.ok ? { events: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/events/import",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["sourceSiteId", "eventId"], reply);
        if (extra) return extra;
        const result = await service.importSiteEvent(context, request.params.id ?? "", body);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { event: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/events/:eventId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, EVENT_KEYS, reply);
        if (extra) return extra;
        const result = await service.saveSiteEvent(
          context,
          request.params.id ?? "",
          request.params.eventId ?? "",
          body,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { event: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/events/:eventId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const expectedVersion = ifMatchVersion(request);
        const result = await service.deleteSiteEvent(
          context,
          request.params.id ?? "",
          request.params.eventId ?? "",
          { expectedVersion },
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
