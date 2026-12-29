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
 * - `GET /api/packs`: the installed widget and section packs (T-123b, D-283),
 *   each `{ pack, sha256, revision, installedAt }` (or `{ key, unreadable }`
 *   for one core no longer accepts). System managers.
 * - `POST /api/packs` `{ file }` (the pack file's text): installs a new pack,
 *   checked whole by core first. `201`, `ETag: "v<revision>"`, `{ pack,
 *   sha256, revision, warnings }`. System managers with a recent sign-in.
 * - `PUT /api/packs/:key` `{ file }` with `If-Match: "v<revision>"`: installs
 *   a new version of the pack `key` (the file's own key must be the same).
 * - `DELETE /api/packs/:key` with `If-Match: "v<revision>"` (S-519): removes
 *   an installed pack. System managers with a recent sign-in. No page
 *   changes: presets are copied into pages.
 * - `GET /api/sites/:id/packs` (S-520): `{ packs }`, the installed packs as
 *   the site's managers see them, each with `offered` and, when it is, its
 *   `presets`; `PUT` with `{ offered: [keys] }` chooses which the site's page
 *   builder offers.
 * - `GET /api/sites/:id/theme`: the site's settings (`{ settings: null }`
 *   before it has chosen a theme), with `ETag: "v<version>"`.
 * - The live settings are never saved directly (S-399, D-400: the old
 *   `PUT /api/sites/:id/theme` skipped the draft, the publish confirmation
 *   and the accessibility check): they change by publishing the design
 *   draft (`PUT /api/sites/:id/design/theme`, below).
 *
 * - `GET /api/themes/:key/preview.svg`: a theme's preview picture (an
 *   installed theme's, else a starter's), for its card on the Themes tab.
 * - `GET /api/themes/starters`: the designed themes that come with Oculus
 *   (T-081c, T-110c, D-217: all twenty but Reading Room, which is always
 *   installed) not installed yet, for those who may list themes, each with
 *   its `notes` for the Themes tab. `POST /api/themes/starters/:key` `{}`:
 *   installs one, as `POST /api/themes` installs a file (system managers
 *   with a recent sign-in; the same checks).
 * - `POST /api/themes/starters` `{}` ("Install all", T-110c): installs every
 *   one not installed yet, each through `installTheme` as above, after the
 *   same recent sign-in and system-manager checks, made before anything is
 *   installed. `{ installed: [keys] }`; a theme installed meanwhile by
 *   someone else is skipped, not an error.
 * - `GET /api/sites/:id/design`: the site's design drafts (T-084b, D-149):
 *   `{ draft: { theme, …, tag } }`, `theme` null without a draft; the ETag
 *   is `"<tag>"`, the drafts' version (S-413, D-423), which publish and
 *   discard take as `If-Match` (428 without; `412 version_conflict` when a
 *   draft changed since).
 * - `PUT /api/sites/:id/design/theme` `{ themeKey, adjustments }` (with
 *   `If-None-Match: *` for a new draft, else `If-Match: "v<draft version>"`):
 *   saves the theme settings as a draft, checked as the live ones are.
 * - `GET /api/sites/:id/exhibits/:exhibitId` (T-207b, D-1051): one exhibit
 *   with how its own draft stands and its `tag`; `POST …/publish`
 *   `{ confirm? }` and `POST …/unpublish` `{}` make it live or take it down,
 *   and `DELETE …/draft` throws its draft away, each with `If-Match` its
 *   `tag`; none touches the site's own draft or another exhibit's.
 * - `POST /api/sites/:id/design/publish` `{}` or `{ confirm }`: publishes
 *   every draft (or with `only: ["theme"]` just those parts', as the Themes
 *   tab's Apply button does) (`409`-style refusals: `published_changed` when the live
 *   settings changed since the draft started, `nothing_to_publish`). The
 *   accessibility check (T-083, D-162) runs first on the whole design as it
 *   would be live: serious findings are `422 invalid` with their own codes;
 *   warnings are `409 confirmation_required`, one `needs_confirmation`
 *   issue each with path `["confirm", code, key]`, until `confirm` lists
 *   exactly those `{ code, key }` pairs.
 * - `DELETE /api/sites/:id/design/draft`: throws the drafts away; with
 *   `?undo=` a part's name, `page_list` (which built-in pages show, and the
 *   order) or a page's or global block's ID, only that change (S-2800).
 * - `GET /api/sites/:id/menus`: the site's live menus (T-084c, D-159),
 *   `{ menus: { main, footer }, version }` (version 0 before any).
 * - `PUT /api/sites/:id/design/menus` `{ main, footer, more? }` (with
 *   `If-None-Match: *` for a new draft, else `If-Match: "v<draft version>"`):
 *   saves the menus as a draft, checked whole by core; a link to a record
 *   that isn't the organization's is `unknown_record`, as a missing one.
 * - `POST /api/sites/:id/exhibits/:exhibitId/past`, `…/trash` and
 *   `…/put-back` `{ confirm? }`, and `DELETE /api/sites/:id/exhibits/:exhibitId`
 *   (S-2940, D-1410): moved off the site to Past exhibits or the Trash, put
 *   back (a past one is published), or erased from the Trash for good; each
 *   with `If-Match`, the exhibit's `tag`.
 * - `POST /api/sites/:id/exhibit-trash/erase` `{ exhibitIds }` (S-3230):
 *   erases those in the Trash for good, at most 100: `{ erased, kept }`,
 *   `kept` those something still leads to, each with its `issues`.
 * - `GET /api/sites/:id/pages?kind=&find=&words=&state=&exhibit=&sort=&offset=&limit=`:
 *   some of the site's pages, global blocks and exhibits (T-208c, D-1032),
 *   as they would be with everything published, by name and address, never
 *   what they hold: `{ parts, total, offset }`, 50 at a time, at most 100.
 *   `ids` and `addresses` (separated by commas) ask for those by name;
 *   `words` finds every word typed, in any order, ignoring accents;
 *   `exhibit=none` for pages in no exhibit; `added=1` leaves out the
 *   standard pages.
 * - `GET /api/sites/:id/pages/:pageId`: one of them whole, `{ page }`, with
 *   its version (`404 unknown_page`).
 * - `GET /api/sites/:id/page-summary`: how many there are, the standard
 *   pages the site has and hides, and with `features=1` what its pages use.
 * - `PUT /api/sites/:id/design/pages` `{ pages?, globals?, exhibits?,
 *   remove?, hide?, show?, versions }`: saves those in the draft and nothing
 *   else (T-208a, D-1030), each whole; `versions` says which version each
 *   was read at (0 for a new one), and one changed since is `412`.
 * - `GET /api/sites/:id/header-footer`: the site's live header and footer
 *   (T-084f1, D-161), `{ headerFooter: { header, footer }, version }`.
 * - `PUT /api/sites/:id/design/header-footer` `{ header, footer, notice? }` (with
 *   `If-None-Match: *` for a new draft, else `If-Match: "v<draft version>"`):
 *   saves them as a draft, checked whole by core.
 * - `GET /api/sites/:id/field-display`: the fields the site's public pages
 *   leave out (T-082c, D-164), live: `{ display: { hidden }, version,
 *   templates }`, `templates` being the organization's templates with
 *   their public fields only (`hideable` false for `rights`).
 * - `PUT /api/sites/:id/design/field-display` `{ hidden }` (with
 *   `If-None-Match: *` for a new draft, else `If-Match: "v<draft version>"`):
 *   saves them as a draft (the `page_templates` part), checked whole by
 *   core against the organization's templates: a staff field
 *   (`staff_field`), `rights` (`rights_always_shown`), and a template or
 *   field it doesn't have (`unknown_template`, `unknown_field`) are `422`.
 *
 * - `POST /api/sites/:id/editor-pass` `{ path?, theme? }` (T-087a, D-166): for
 *   those who may change the site's design or edit its records (S-907b;
 *   anyone else gets `404`), a single-use link `{ url }` that opens the site's public
 *   host with the edit bar, at `path` (a plain path on the site, `/` when
 *   not given), and says which of the two they may do. `409 no_public_host`
 *   when no public host shows the site.
 * - `GET /api/records/:id/public-page` (S-907c): whether the record can be
 *   seen on its site's public pages now, asked through the public reader as
 *   any visitor would be: `{ url }` (with `pendingChange: true` for its
 *   editors while a change of it waits for approval), or `{ reason }`:
 *   `draft`, `ready_for_review`, `withdrawn`, `no_site`,
 *   `no_public_address`, `no_mapping` (its template has no Dublin Core
 *   mapping) or `not_shown` (published, but its access settings, rights or
 *   donation papers keep it off). To those who may view the record only.
 * - `GET /api/sites/:id/redirects` (`?after=<old path>`): the site's
 *   redirects from old links (T-088a, D-167), 200 a page by old path,
 *   `{ redirects: [{ from, to, changedBy, changedAt }], total, next }`.
 * - `POST /api/sites/:id/redirects` `{ from, to }`: adds one (201);
 *   `redirect_exists` when the old path already has one.
 * - `PUT /api/sites/:id/redirects` `{ from, to }`: changes where the
 *   redirect from `from` goes (404 when there is none).
 * - `DELETE /api/sites/:id/redirects?from=<old path>`: removes it (404
 *   when there is none). Redirects are live at once, not drafted.
 * - `GET /api/sites/:id/search`: the site's search and sharing settings
 *   (T-088c1, D-169), `{ settings: { indexing, description }, version }`
 *   (the defaults and version 0 before any), with `ETag: "v<version>"`.
 * - `PUT /api/sites/:id/search` `{ indexing, description, categoryIcons?, favicon?,
 *   exhibitionHistory?, embedOrigins?, shareImage? }` (with
 *   `If-None-Match: *` the first time, else `If-Match: "v<version>"`):
 *   saves them, live at once (not part of the design draft).
 *
 * A theme is data only (D-132): nothing in a request or a reply here is
 * ever run, fetched or written into a page as markup.
 */
import {
  issue,
  type Exhibit,
  isSiteId,
  STARTER_THEMES,
  starterTheme,
  starterThemeNotes,
  type RecordId,
} from "@oculus/core";
import type { DraftSaveOptions, RecordService } from "@oculus/service";
import { landingPath, type EditorPasses } from "./editor-bar.js";
import { fileReply } from "./file-replies.js";
import { themePreviewSvg } from "./theme-preview.js";
import { Refusal } from "./errors.js";
import type { DirectoryKind, DirectoryReader } from "./directory.js";
import { UpdateRefusal } from "./update-manager.js";

/**
 * The design drafts' tag in `If-Match` (S-413, D-423): `"d"`, then
 * `-<part>.<version>` per draft (service `designDraftTag`).
 */
export const DRAFT_TAG = /^"(d(?:-[a-z_]{1,20}\.\d{1,15}){0,10})"$/;

/**
 * What a part's draft is saved from: the draft's own version (`If-Match`),
 * or none (`If-None-Match: *`) and, as `X-Oculus-Live-Version`, the live
 * version the change was made from (0: none yet), so one published since
 * isn't undone unseen (S-1459a).
 */
function draftStart(request: OculusRequest): DraftSaveOptions {
  const precondition = newOrMatch(request, VERSION_TAG);
  const live = request.headers["x-oculus-live-version"];
  if (live !== undefined && (typeof live !== "string" || !/^(0|[1-9][0-9]{0,9})$/.test(live))) {
    throw new Refusal(400, "bad_live_version");
  }
  return {
    expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
    ...(live === undefined ? {} : { startedFrom: Number(live) }),
  };
}

/** The drafts' tag a publish or discard was given; 428 without, 400 malformed. */
function draftMatch(request: OculusRequest): string {
  const value = request.headers["if-match"];
  if (value === undefined) throw new Refusal(428, "precondition_required");
  const found = typeof value === "string" ? DRAFT_TAG.exec(value) : null;
  if (found?.[1] === undefined) throw new Refusal(400, "bad_if_match");
  return found[1];
}
import type { PublicSiteHost } from "./public-sites.js";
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

import type { BuilderElsewhere, BuilderPreview, publicPages } from "./public-pages.js";

/** What the public reader says of a record on a site (S-907c). */
export type PublicShowing = "shown" | "no_mapping" | "not_shown";

/** What the editor pass route needs (T-087a, D-166). */
export interface EditorPassOptions {
  readonly passes: EditorPasses;
  /** The public hosts; a site's first one is where its pass leads. */
  readonly sites: readonly PublicSiteHost[];
  /** Whether the public reader shows a record on a site to anyone (S-907c). */
  readonly shown?: (siteId: string, recordId: string) => Promise<PublicShowing>;
  /** Draws the page builder's own widgets as the public page would (T-199e). */
  readonly preview?: BuilderPreview;
  /** What of the catalog visitors see already, for an exhibit's editor (T-207f). */
  readonly shownRecords?: ReturnType<typeof publicPages>["shownRecords"];
  readonly shownSource?: ReturnType<typeof publicPages>["shownSource"];
  readonly shownPicture?: ReturnType<typeof publicPages>["shownPicture"];
  /** The site's own pictures and logo, as visitors have them (S-1311). */
  readonly shownImage?: ReturnType<typeof publicPages>["shownImage"];
  /** Public items of the organization's other sites (T-207j); left out where public pages aren't served. */
  readonly elsewhere?: BuilderElsewhere;
}

interface Shared {
  readonly editor?: EditorPassOptions;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** What a list of pages is asked for with, from the address: numbers as numbers, lists by commas. */
function pageListOf(query: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const asked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value !== "string") asked[key] = value;
    else if (key === "offset" || key === "limit") {
      asked[key] = /^\d{1,9}$/.test(value) ? Number(value) : value;
    } else if (key === "ids" || key === "addresses") {
      asked[key] = value === "" ? [] : value.split(",");
    } else if (key === "added") asked[key] = value === "1" ? true : value;
    else if (key === "exhibit") asked[key] = value === "none" ? null : value;
    else asked[key] = value;
  }
  return asked;
}

export function themeApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, editor } = shared;

  /** The site, for someone who works on its pages or an exhibit of it; not found for anyone else. */
  async function designs(
    context: Parameters<RecordService["siteAbilities"]>[0],
    siteId: string,
  ): Promise<string> {
    if (!isSiteId(siteId)) throw new Refusal(404, "not_found");
    const may = await service.siteAbilities({ ...context, siteId });
    if (!may.ok || (!may.value.design && !may.value.exhibits)) throw new Refusal(404, "not_found");
    return siteId;
  }

  /** The exhibit a page is in, with its own colours and fonts as drafted (T-207h). */
  async function exhibitOf(context: unknown, siteId: string, pageId: string) {
    const page = await service.listSitePages(context, siteId, { kind: "page", ids: [pageId] });
    const exhibit = page.ok ? page.value.parts[0]?.exhibit : undefined;
    if (exhibit === undefined) return undefined;
    const read = await service.readSitePage(context, siteId, exhibit.id);
    const { look, header, menu, more } = read.ok
      ? (read.value.document as Partial<Exhibit>)
      : ({} as Partial<Exhibit>);
    return {
      ...exhibit,
      ...(look === undefined ? {} : { look }),
      // The menus are the exhibit's own once it has a header of its own (T-207c).
      ...(header === undefined
        ? {}
        : { menus: { main: menu ?? [], footer: [], ...(more === undefined ? {} : { more }) } }),
    };
  }

  /** The exhibit whose main page this is, with its pages as drafted (T-207e); undefined for any other page. */
  async function exhibitLed(
    context: unknown,
    siteId: string,
    exhibit: { readonly id: string; readonly name: string; readonly at: number },
  ) {
    if (exhibit.at !== 0) return undefined;
    const { id, name } = exhibit;
    const all = await service.listSitePages(context, siteId, {
      kind: "page",
      exhibit: id,
      limit: 100,
    });
    if (!all.ok) return undefined;
    const pages = all.value.parts.map((p) => ({
      id: p.id,
      title: p.name,
      address: p.address ?? "",
    }));
    // Its menu, which the list is grouped by (S-2300); it is only checked with its header.
    const read = await service.readSitePage(context, siteId, id);
    const { header, menu } = read.ok ? (read.value.document as Exhibit) : {};
    return {
      id,
      title: name,
      pages,
      ...(header === undefined || menu === undefined ? {} : { parts: { header, menu } }),
    };
  }

  return [
    {
      method: "GET",
      path: "/api/themes",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listThemes(context);
        return result.ok ? { themes: result.value } : refused(result, reply, log);
      }),
    },
    // The starter themes (T-081c): the ones not installed yet, and installing one.
    {
      method: "GET",
      path: "/api/themes/starters",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listThemes(context);
        if (!result.ok) return refused(result, reply, log);
        const installed = new Set(result.value.map((t) => t.theme.key));
        return {
          starters: STARTER_THEMES.filter((t) => !installed.has(t.key)).map((t) => ({
            ...t,
            notes: starterThemeNotes(t.key) ?? "",
          })),
        };
      }),
    },
    // A theme's preview picture for its card (John, 2026-12-07): an installed
    // theme's, else a starter's; drawn from the checked theme file.
    {
      method: "GET",
      path: "/api/themes/:key/preview.svg",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const key = request.params.key ?? "";
        const result = await service.listThemes(context);
        if (!result.ok) return refused(result, reply, log);
        const theme = result.value.find((t) => t.theme.key === key)?.theme ?? starterTheme(key);
        if (theme === undefined) throw new Refusal(404, "not_found");
        // Oculus's own drawing, sent as the artifact icons are (S-1000): a
        // handler may not set an SVG type itself, so this always failed.
        const body = Buffer.from(themePreviewSvg(theme), "utf8");
        return fileReply({
          body,
          size: body.byteLength,
          mediaType: "image/svg+xml",
          fileName: `${key}.svg`,
          disposition: "inline",
          ownAsset: true,
        });
      }),
    },
    // "Install all" (T-110c, D-217): every designed theme not installed yet.
    {
      method: "POST",
      path: "/api/themes/starters",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        // Who and how recently first, before the body or anything else is read.
        recentSignIn(session);
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const listed = await service.listThemes(context);
        if (!listed.ok) return refused(listed, reply, log);
        const already = new Set(listed.value.map((t) => t.theme.key));
        const installed: string[] = [];
        for (const theme of STARTER_THEMES) {
          if (already.has(theme.key)) continue;
          // The same check and permission as one starter or any theme file.
          const result = await service.installTheme(context, theme, { expectedRevision: 0 });
          if (result.ok) {
            installed.push(theme.key);
            continue;
          }
          // Installed meanwhile by someone else: nothing to do for it.
          if (result.issues.some((i) => i.code === "version_conflict")) continue;
          return refused(result, reply, log);
        }
        return { installed };
      }),
    },
    {
      method: "POST",
      path: "/api/themes/starters/:key",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const theme = starterTheme(request.params.key ?? "");
        if (theme === undefined) throw new Refusal(404, "not_found");
        recentSignIn(session);
        // The same check and permission as any theme file (D-132, D-135).
        const result = await service.installTheme(context, theme, { expectedRevision: 0 });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.revision)}"`);
        return result.value;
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
    // Widget and section packs (T-123b, D-283, D-518): installed from the
    // file's text by system managers, with a recent sign-in, checked whole
    // by core before anything is written.
    {
      method: "GET",
      path: "/api/packs",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listPacks(context);
        return result.ok ? { packs: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/packs",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        recentSignIn(session);
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const body = objectBody(request);
        const extra = onlyKeys(body, ["file"], reply);
        if (extra) return extra;
        const result = await service.installPack(context, body.file, { expectedRevision: 0 });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.revision)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/packs/:key",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const revision = ifMatchVersion(request);
        recentSignIn(session);
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const body = objectBody(request);
        const extra = onlyKeys(body, ["file"], reply);
        if (extra) return extra;
        const key = request.params.key ?? "";
        // The file must be a version of the pack named in the path.
        let fileKey: unknown;
        try {
          const parsed: unknown = typeof body.file === "string" ? JSON.parse(body.file) : undefined;
          fileKey =
            typeof parsed === "object" && parsed !== null
              ? (parsed as { key?: unknown }).key
              : undefined;
        } catch {
          fileKey = undefined;
        }
        if (fileKey !== undefined && fileKey !== key) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["file", "key"],
                "key_mismatch",
                "This pack file is for another pack than the one being updated.",
              ),
            ],
          };
        }
        const result = await service.installPack(context, body.file, {
          expectedRevision: revision,
        });
        if (!result.ok) {
          if (result.issues.some((i) => i.code === "unknown_pack")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        reply.header("etag", `"v${String(result.value.revision)}"`);
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/packs/:key",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const revision = ifMatchVersion(request);
        recentSignIn(session);
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const result = await service.removePack(context, request.params.key ?? "", {
          expectedRevision: revision,
        });
        if (!result.ok) {
          if (result.issues.some((i) => i.code === "unknown_pack")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/packs",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.sitePacks(context, request.params.id ?? "");
        return result.ok ? { packs: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/packs",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["offered"], reply);
        if (extra) return extra;
        const result = await service.offerSitePacks(context, request.params.id ?? "", body.offered);
        return result.ok ? { packs: result.value } : refused(result, reply, log);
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
    // No PUT here (S-399, D-400): the live theme changes only by publishing
    // the design draft (`PUT /api/sites/:id/design/theme`, then publish),
    // with its confirmation and accessibility check.
    // A site's design kept as a draft until published (T-084b, D-149).
    {
      method: "GET",
      path: "/api/sites/:id/design",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteDesign(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"${result.value.tag}"`);
        return { draft: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/design/theme",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const start = draftStart(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["themeKey", "adjustments"], reply);
        if (extra) return extra;
        const result = await service.saveSiteThemeDraft(
          context,
          request.params.id ?? "",
          body,
          start,
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.settings.version)}"`);
        return { theme: result.value };
      }),
    },
    // The edit bar's way in (T-087a, D-166).
    // The whole site moved to the page builder's format, looking the same
    // (T-199g, D-634): live and draft, all or none; what couldn't move is named.
    {
      method: "POST",
      path: "/api/sites/:id/design/to-blueprint",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const result = await service.moveSiteToBlueprint(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    // Oculus's own widgets in the page builder (T-199e, D-634): drawn as the
    // site's public page would draw them now, in the look being drafted.
    {
      method: "POST",
      path: "/api/sites/:id/builder-preview",
      handler: signedIn("read", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["part", "elements", "globals", "exhibit", "page", "inExhibit", "around"],
          reply,
        );
        if (extra) return extra;
        const siteId = request.params.id ?? "";
        const { part, elements, globals = [], exhibit, page, inExhibit, around } = body;
        if (
          (part !== "page" && part !== "header" && part !== "footer") ||
          !Array.isArray(elements) ||
          !Array.isArray(globals) ||
          (exhibit !== undefined && (typeof exhibit !== "string" || part !== "header")) ||
          (page !== undefined && (typeof page !== "string" || part !== "page")) ||
          (inExhibit !== undefined && typeof inExhibit !== "boolean") ||
          (around !== undefined && around !== true)
        ) {
          throw new Refusal(400, "bad_body");
        }
        // An exhibit's own header (T-207d): with its name, menus and link back.
        const own =
          exhibit === undefined
            ? undefined
            : await service.readSiteExhibit(context, siteId, exhibit);
        if (own?.ok === false) return refused(own, reply, log);
        // Its own pages' addresses, published or not: its menu mostly leads to them.
        const pages =
          own === undefined
            ? undefined
            : await service.listSitePages(context, siteId, {
                kind: "page",
                exhibit: own.value.id,
                limit: 100,
              });
        if (pages?.ok === false) return refused(pages, reply, log);
        // Those who may change the site's design see it with its drafts. Someone
        // who may only edit an exhibit (T-207f) sees its own things with what
        // visitors see now, and never the site's drafts.
        const design = await service.readSiteDesign(context, siteId);
        if (!design.ok) {
          const theirs =
            own?.ok === true ||
            (page !== undefined && (await service.readSitePage(context, siteId, page)).ok);
          if (!theirs) return refused(design, reply, log);
        }
        const { theme = null, menus = null } = design.ok ? design.value : {};
        const listed = page !== undefined && JSON.stringify(elements).includes('"exhibit-pages"');
        const holds = page === undefined ? undefined : await exhibitOf(context, siteId, page);
        const mainPageOf =
          listed && holds !== undefined ? await exhibitLed(context, siteId, holds) : undefined;
        const drawn = await editor?.preview?.(siteId, {
          part,
          elements,
          globals,
          ...(mainPageOf === undefined ? {} : { mainPageOf }),
          ...(holds?.look === undefined ? {} : { exhibitLook: holds.look }),
          ...(inExhibit === true ? { inExhibit } : {}),
          ...(around === true ? { around } : {}),
          ...(theme == null ? {} : { look: theme.settings.effective }),
          // An exhibit's page has the exhibit's own menus, as visitors see it (S-2230).
          ...(holds?.menus !== undefined
            ? { menus: holds.menus }
            : menus == null
              ? {}
              : { menus: menus.menus }),
          ...(own === undefined
            ? {}
            : {
                exhibit: {
                  exhibit: own.value.exhibit,
                  address: own.value.address,
                  pages: Object.fromEntries(
                    (pages?.value.parts ?? []).map((p) => [p.id, p.address ?? ""]),
                  ),
                },
              }),
        });
        // A site with no public address has no public page to draw.
        if (drawn === undefined) return { html: null, css: "" };
        if (drawn === "refused") throw new Refusal(422, "invalid");
        return drawn;
      }),
    },
    // An exhibit's items from the organization's other sites (T-207j): only
    // what is public there now, for those who may change this site's design or
    // were given an exhibit of it (S-1090): the service says who (`siteAbilities`).
    {
      method: "GET",
      path: "/api/sites/:id/other-sites",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const siteId = await designs(context, request.params.id ?? "");
        const { q } = request.query;
        if (typeof q !== "string" || q.length > 200) throw new Refusal(400, "bad_query");
        return { items: (await editor?.elsewhere?.find(siteId, q)) ?? [] };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/other-sites/:recordId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const siteId = await designs(context, request.params.id ?? "");
        const { recordId = "" } = request.params;
        const item = await editor?.elsewhere?.one(siteId, recordId);
        if (item === undefined) throw new Refusal(404, "not_found");
        return { item };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/other-sites/:recordId/picture",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const siteId = await designs(context, request.params.id ?? "");
        const { recordId = "" } = request.params;
        const picture = await editor?.elsewhere?.picture(siteId, recordId);
        if (picture === undefined) throw new Refusal(404, "not_found");
        return picture;
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/editor-pass",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["path", "theme"], reply);
        if (extra) return extra;
        const siteId = request.params.id ?? "";
        // Those who may change the site's design or edit its records (S-907b).
        if (!isSiteId(siteId)) throw new Refusal(404, "not_found");
        const result = await service.siteAbilities({ ...context, siteId });
        if (!result.ok) {
          // Out of reach, locked, or not there: the unknown path's answer.
          if (result.issues.every((i) => i.code === "unknown_site")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        const may = { design: result.value.design, records: result.value.edit };
        if (!may.design && !may.records) throw new Refusal(404, "not_found");
        const landing = body.path === undefined ? "/" : landingPath(body.path);
        if (landing === undefined) throw new Refusal(400, "invalid_path");
        const host = editor?.sites.find((s) => s.siteId === siteId);
        if (editor === undefined || host === undefined) throw new Refusal(409, "no_public_host");
        // A theme to see the site in, for this browser alone (S-2830): nothing is saved.
        let look = "";
        if (body.theme !== undefined) {
          if (!may.design) throw new Refusal(404, "not_found");
          const themes = await service.listThemes(context);
          if (!themes.ok) return refused(themes, reply, log);
          const theme = themes.value.find((t) => t.theme.key === body.theme)?.theme;
          if (theme === undefined) throw new Refusal(404, "not_found");
          look = `&look=${editor.passes.lookCookie(siteId, theme.key)}`;
        }
        const pass = editor.passes.issuePass(siteId, may);
        return {
          url: `${host.origin}/site/editor?pass=${pass}&to=${encodeURIComponent(landing)}${look}`,
        };
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/public-page",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const id = (request.params.id ?? "") as RecordId;
        const result = await service.recordPublicState(context, id);
        if (!result.ok) return refused(result, reply, log);
        const { siteId, state, pendingChange } = result.value;
        if (state !== "published") return { reason: state };
        if (siteId === undefined) return { reason: "no_site" };
        const host = editor?.sites.find((s) => s.siteId === siteId);
        if (editor?.shown === undefined || host === undefined) {
          return { reason: "no_public_address" };
        }
        const shown = await editor.shown(siteId, id);
        if (shown !== "shown") return { reason: shown };
        return {
          url: `${host.origin}/records/${id}`,
          ...(pendingChange ? { pendingChange: true } : {}),
        };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/redirects",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const after = request.query.after;
        if (after !== undefined && typeof after !== "string") {
          throw new Refusal(400, "invalid_request");
        }
        const result = await service.listSiteRedirects(
          context,
          request.params.id ?? "",
          after === undefined ? {} : { after },
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/redirects",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["from", "to"], reply);
        if (extra) return extra;
        const result = await service.saveSiteRedirect(context, request.params.id ?? "", body, {
          mode: "create",
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return { redirect: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/redirects",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["from", "to"], reply);
        if (extra) return extra;
        const result = await service.saveSiteRedirect(context, request.params.id ?? "", body, {
          mode: "replace",
        });
        if (!result.ok) return refused(result, reply, log);
        return { redirect: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/redirects",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const from = request.query.from;
        if (typeof from !== "string") throw new Refusal(400, "invalid_request");
        const result = await service.removeSiteRedirect(context, request.params.id ?? "", from);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/menus",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteMenus(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/design/menus",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const start = draftStart(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["main", "footer", "more"], reply);
        if (extra) return extra;
        const result = await service.saveSiteMenusDraft(
          context,
          request.params.id ?? "",
          body,
          start,
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { menus: result.value };
      }),
    },
    // The site's pages, global blocks and exhibits, a screenful at a time (T-208c, D-1032).
    {
      method: "GET",
      path: "/api/sites/:id/pages",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const asked = pageListOf(request.query);
        const result = await service.listSitePages(context, request.params.id ?? "", asked);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/page-summary",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.summarizeSitePages(context, request.params.id ?? "", {
          features: request.query.features === "1",
        });
        if (!result.ok) return refused(result, reply, log);
        return { summary: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/pages/:pageId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { id = "", pageId = "" } = request.params;
        const result = await service.readSitePage(context, id, pageId);
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { page: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/design/pages",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const keys = ["pages", "globals", "exhibits", "remove", "hide", "show", "versions"];
        const extra = onlyKeys(body, keys, reply);
        if (extra) return extra;
        const result = await service.saveSitePageChanges(context, request.params.id ?? "", body);
        if (!result.ok) return refused(result, reply, log);
        return { saved: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/header-footer",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteHeaderFooter(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/design/header-footer",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const start = draftStart(request);
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["header", "footer", "notice", "itemTabs", "pageParts"],
          reply,
        );
        if (extra) return extra;
        const result = await service.saveSiteHeaderFooterDraft(
          context,
          request.params.id ?? "",
          body,
          start,
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { headerFooter: result.value };
      }),
    },
    // The show/hide toggles for each template's public fields (T-082c, D-164, D-026).
    {
      method: "GET",
      path: "/api/sites/:id/field-display",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteFieldDisplay(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/design/field-display",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const start = draftStart(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["hidden"], reply);
        if (extra) return extra;
        const result = await service.saveSiteFieldDisplayDraft(
          context,
          request.params.id ?? "",
          body,
          start,
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return { fieldDisplay: result.value };
      }),
    },
    // A site's search and sharing settings (T-088c1, D-169): live when saved.
    {
      method: "GET",
      path: "/api/sites/:id/search",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteSearch(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/search",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          [
            "indexing",
            "description",
            "categoryIcons",
            "favicon",
            "exhibitionHistory",
            "embedOrigins",
            "shareImage",
          ],
          reply,
        );
        if (extra) return extra;
        const result = await service.saveSiteSearch(context, request.params.id ?? "", body, {
          expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    // "Powered by Oculus" in a site's footer (T-108, D-218): live when saved, logged.
    {
      method: "GET",
      path: "/api/sites/:id/footer-credit",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readFooterCredit(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/footer-credit",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["shown"], reply);
        if (extra) return extra;
        const result = await service.saveFooterCredit(
          context,
          request.params.id ?? "",
          body.shown,
          { expectedVersion: precondition === "new" ? 0 : Number(precondition.tag) },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    // A public site's languages (T-139a4b, D-611): offered and default, live when saved, logged.
    {
      method: "GET",
      path: "/api/sites/:id/languages",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteLanguages(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/languages",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["offered", "default"], reply);
        if (extra) return extra;
        const result = await service.saveSiteLanguages(context, request.params.id ?? "", body, {
          expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    // Versions of a header and its menus (T-209b, D-1093): the site's, or with `exhibit` an
    // exhibit's own. Listed, and one brought back into the draft (never live).
    {
      method: "GET",
      path: "/api/sites/:id/header-versions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { exhibit, before } = request.query;
        const result = await service.listSiteHeaderVersions(context, request.params.id ?? "", {
          ...(exhibit === undefined ? {} : { exhibitId: exhibit }),
          ...(before === undefined ? {} : { before: Number(before) }),
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/header-versions/:version/restore",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedDraft = draftMatch(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["exhibitId"], reply);
        if (extra) return extra;
        const { id = "", version = "" } = request.params;
        const result = await service.restoreSiteHeaderVersion(context, id, Number(version), {
          expectedDraft,
          ...(body.exhibitId === undefined ? {} : { exhibitId: body.exhibitId }),
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    // Revisions of a builder page (T-131c2, D-247): listed, read with what
    // changed since, and restored into the pages' draft (never live), logged.
    {
      method: "GET",
      path: "/api/sites/:id/pages/:pageId/revisions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listPageRevisions(
          context,
          request.params.id ?? "",
          request.params.pageId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return { revisions: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/pages/:pageId/revisions/:revision",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readPageRevision(
          context,
          request.params.id ?? "",
          request.params.pageId ?? "",
          request.params.revision ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/pages/:pageId/revisions/:revision/restore",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const result = await service.restorePageRevision(
          context,
          request.params.id ?? "",
          request.params.pageId ?? "",
          request.params.revision ?? "",
          { expectedVersion: precondition === "new" ? 0 : Number(precondition.tag) },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    // The page builder's library (T-131l, D-511): a site's saved sections and
    // pages, listed, saved and deleted by its managers; staff only.
    {
      method: "GET",
      path: "/api/sites/:id/builder-templates",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listBuilderTemplates(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return { templates: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/builder-templates",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.saveBuilderTemplate(
          context,
          request.params.id ?? "",
          objectBody(request),
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/builder-templates/:templateId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.deleteBuilderTemplate(
          context,
          request.params.id ?? "",
          request.params.templateId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    // A site's Advanced design for the page builder (T-131f, D-247): read by
    // the site's managers, changed by system managers only; live when saved, logged.
    {
      method: "GET",
      path: "/api/sites/:id/advanced-design",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readAdvancedDesign(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/advanced-design",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["enabled", "confirm"], reply);
        if (extra) return extra;
        const result = await service.saveAdvancedDesign(
          context,
          request.params.id ?? "",
          body.enabled,
          {
            expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
            ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
          },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    // The rights a site offers in the record editor (T-112, D-223): read by
    // anyone with a grant on the site, changed by its managers; live when saved, logged.
    {
      method: "GET",
      path: "/api/sites/:id/rights-choices",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readRightsChoices(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/rights-choices",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["hidden"], reply);
        if (extra) return extra;
        const result = await service.saveRightsChoices(
          context,
          request.params.id ?? "",
          body.hidden,
          { expectedVersion: precondition === "new" ? 0 : Number(precondition.tag) },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/design/publish",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedDraft = draftMatch(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm", "only"], reply);
        if (extra) return extra;
        const result = await service.publishSiteDesign(context, request.params.id ?? "", {
          ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
          ...(body.only === undefined ? {} : { only: body.only }),
          expectedDraft,
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    // A page or a whole exhibit copied, as a draft (T-207n).
    {
      method: "POST",
      path: "/api/sites/:id/pages/:pageId/copy",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["title"], reply);
        if (extra) return extra;
        const { id = "", pageId = "" } = request.params;
        const result = await service.copySitePage(context, id, pageId, body);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return { copy: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/exhibits/:exhibitId/copy",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["title"], reply);
        if (extra) return extra;
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.copySiteExhibit(context, id, exhibitId, body);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return { copy: result.value };
      }),
    },
    // One exhibit by itself (T-207b, D-1051): its draft, publish and take down are its own.
    {
      method: "GET",
      path: "/api/sites/:id/exhibits/:exhibitId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.readSiteExhibit(context, id, exhibitId);
        if (!result.ok) return refused(result, reply, log);
        return { exhibit: result.value };
      }),
    },
    // The records an exhibit's editor may put in it, found and drawn as visitors have them (T-207f).
    {
      method: "GET",
      path: "/api/sites/:id/shown-records",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const siteId = await designs(context, request.params.id ?? "");
        const { q = "" } = request.query;
        if (typeof q !== "string" || q.length > 200) throw new Refusal(400, "bad_query");
        const found =
          q.trim() === "" ? [] : await editor?.shownRecords?.(siteId, q.normalize("NFC").trim());
        // A site with no public address has nothing visitors see.
        return { records: found ?? [] };
      }),
    },
    // What one says of itself where it is put on a page (S-2750): public words only.
    {
      method: "GET",
      path: "/api/sites/:id/shown-records/:recordId/source",
      handler: signedIn("read", false, async (request, _reply, { context }) => {
        const siteId = await designs(context, request.params.id ?? "");
        const source = await editor?.shownSource?.(siteId, request.params.recordId ?? "");
        if (source === undefined) throw new Refusal(404, "not_found");
        return { source };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/shown-records/:recordId/picture",
      handler: signedIn("read", false, async (request, _reply, { context }) => {
        const siteId = await designs(context, request.params.id ?? "");
        const sent = await editor?.shownPicture?.(siteId, request.params.recordId ?? "", request);
        if (sent === undefined) throw new Refusal(404, "not_found");
        return sent;
      }),
    },
    // The site's own pictures (`logo` for its logo) for the same editor, who may not manage the site (S-1311).
    {
      method: "GET",
      path: "/api/sites/:id/shown-images/:image",
      handler: signedIn("read", false, async (request, _reply, { context }) => {
        const siteId = await designs(context, request.params.id ?? "");
        const sent = await editor?.shownImage?.(siteId, request.params.image ?? "", request);
        if (sent === undefined) throw new Refusal(404, "not_found");
        return sent;
      }),
    },
    // Sent to a site manager to be published, or back to its editors with a note (T-207f, D-1061).
    ...(["review", "return"] as const).map((step): OculusRoute => ({
      method: "POST",
      path: `/api/sites/:id/exhibits/:exhibitId/${step}`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["note"], reply);
        if (extra) return extra;
        const { id = "", exhibitId = "" } = request.params;
        const options = {
          ...(body.note === undefined ? {} : { note: body.note }),
          expectedDraft: draftMatch(request),
        };
        const result =
          step === "review"
            ? await service.sendSiteExhibitForReview(context, id, exhibitId, options)
            : await service.returnSiteExhibit(context, id, exhibitId, options);
        if (!result.ok) return refused(result, reply, log);
        return { exhibit: result.value };
      }),
    })),
    {
      // Its items visitors no longer see (T-207i).
      method: "GET",
      path: "/api/sites/:id/exhibits/:exhibitId/gone-items",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.exhibitGoneItems(context, id, exhibitId);
        if (!result.ok) return refused(result, reply, log);
        return { items: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/exhibits/:exhibitId/publish",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedDraft = draftMatch(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm"], reply);
        if (extra) return extra;
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.publishSiteExhibit(context, id, exhibitId, {
          ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
          expectedDraft,
        });
        if (!result.ok) return refused(result, reply, log);
        return { exhibit: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/exhibits/:exhibitId/unpublish",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedDraft = draftMatch(request);
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.unpublishSiteExhibit(context, id, exhibitId, {
          expectedDraft,
        });
        if (!result.ok) return refused(result, reply, log);
        return { exhibit: result.value };
      }),
    },
    // Off the site and kept: Past exhibits, and the Trash (S-2940, D-1410).
    ...(["past", "trash"] as const).map((place): OculusRoute => ({
      method: "POST",
      path: `/api/sites/:id/exhibits/:exhibitId/${place}`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedDraft = draftMatch(request);
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.putSiteExhibitAway(context, id, exhibitId, place, {
          expectedDraft,
        });
        if (!result.ok) return refused(result, reply, log);
        return { exhibit: result.value };
      }),
    })),
    {
      method: "POST",
      path: "/api/sites/:id/exhibits/:exhibitId/put-back",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedDraft = draftMatch(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm"], reply);
        if (extra) return extra;
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.putSiteExhibitBack(context, id, exhibitId, {
          ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
          expectedDraft,
        });
        if (!result.ok) return refused(result, reply, log);
        return { exhibit: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/exhibits/:exhibitId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const expectedDraft = draftMatch(request);
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.eraseSiteExhibit(context, id, exhibitId, { expectedDraft });
        if (!result.ok) return refused(result, reply, log);
        return { exhibit: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/exhibit-trash/erase",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["exhibitIds"], reply);
        if (extra) return extra;
        const result = await service.eraseSiteExhibits(context, request.params.id, body.exhibitIds);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    // When it, or the site's own design, is published by itself (T-207m, D-1081).
    ...(
      ["/api/sites/:id/exhibits/:exhibitId/publish-date", "/api/sites/:id/publish-date"] as const
    ).flatMap((path): OculusRoute[] => [
      {
        method: "GET",
        path,
        handler: signedIn("read", false, async (request, reply, { context }) => {
          const { id = "", exhibitId } = request.params;
          const result = await service.readSitePublishDate(context, id, exhibitId);
          if (!result.ok) return refused(result, reply, log);
          return result.value;
        }),
      },
      {
        method: "PUT",
        path,
        handler: signedIn("write", true, async (request, reply, { context }) => {
          const expectedDraft = draftMatch(request);
          const body = objectBody(request);
          const extra = onlyKeys(body, ["at", "confirm"], reply);
          if (extra) return extra;
          const { id = "", exhibitId } = request.params;
          const result = await service.setSitePublishDate(context, id, exhibitId, {
            at: body.at,
            ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
            expectedDraft,
          });
          if (!result.ok) return refused(result, reply, log);
          return result.value;
        }),
      },
      {
        method: "DELETE",
        path,
        handler: signedIn("write", true, async (request, reply, { context }) => {
          if (request.body !== undefined) throw new Refusal(400, "bad_body");
          const { id = "", exhibitId } = request.params;
          const result = await service.dropSitePublishDate(context, id, exhibitId);
          if (!result.ok) return refused(result, reply, log);
          return result.value;
        }),
      },
    ]),
    // Its preview link (T-207l, D-1080): the secret is given once, as the link is made.
    {
      method: "GET",
      path: "/api/sites/:id/exhibits/:exhibitId/preview",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.readSiteExhibitPreview(context, id, exhibitId);
        if (!result.ok) return refused(result, reply, log);
        return { preview: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/exhibits/:exhibitId/preview",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["days"], reply);
        if (extra) return extra;
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.makeSiteExhibitPreview(context, id, exhibitId, body.days);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return { preview: result.value.preview, path: `/preview/${result.value.secret}` };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/exhibits/:exhibitId/preview",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.endSiteExhibitPreview(context, id, exhibitId);
        if (!result.ok) return refused(result, reply, log);
        return { preview: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/exhibits/:exhibitId/draft",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const expectedDraft = draftMatch(request);
        const { id = "", exhibitId = "" } = request.params;
        const result = await service.discardSiteExhibitDraft(context, id, exhibitId, {
          expectedDraft,
        });
        if (!result.ok) return refused(result, reply, log);
        return { exhibit: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/design/draft",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const expectedDraft = draftMatch(request);
        const { undo } = request.query;
        const result = await service.discardSiteDesignDraft(context, request.params.id ?? "", {
          expectedDraft,
          ...(undo === undefined ? {} : { undo }),
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
  ];
}

/**
 * The add-on directory over HTTP (T-123c, D-283, D-519), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). System managers only:
 * opening the directory makes the server's outbound requests, so nobody
 * else can cause one.
 *
 * - `GET /api/directory`: the signed index's entries, each with what is
 *   installed of it (`installed`: the installed version, or `null`), and
 *   where it was read from. `503 directory_unavailable` when this server
 *   has no directory (no update keys, or `OCULUS_UPDATE_SOURCE=off`);
 *   `502` with the refusal's code when the index can't be fetched or
 *   trusted (`bad_signature`, `unknown_key`, `timed_out`, `too_large`, …).
 * - `POST /api/directory/install` `{ kind, key }`: fetches the index again,
 *   then the entry's file, checks its size and SHA-256 against the signed
 *   index, and installs it through the service exactly as an uploaded file
 *   (core's full check again: `parsePack`, `validateTheme`), as a new one
 *   or as the next revision of the one installed. Recent sign-in. `201`
 *   with the service's answer; the service's refusals as for an upload.
 *
 * Nothing here is fetched in the background or for a visitor.
 */
interface DirectoryShared {
  readonly directory: DirectoryReader | undefined;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

function directoryUnavailable(reply: OculusReply) {
  reply.status(503);
  return {
    error: "directory_unavailable",
    issues: [
      issue(
        [],
        "directory_unavailable",
        "This server has no directory: it needs the update keys and an update source (OCULUS_UPDATE_SOURCE).",
      ),
    ],
  };
}

function outboundRefused(error: UpdateRefusal, reply: OculusReply) {
  reply.status(error.status);
  return { error: error.code, issues: [issue([], error.code, error.message)] };
}

export function directoryApiRoutes(shared: DirectoryShared): OculusRoute[] {
  const { directory, service, log, signedIn } = shared;

  /** What is installed now, by kind and key: its version and revision. */
  async function installed(
    context: unknown,
    reply: OculusReply,
  ): Promise<
    | { ok: true; versions: Map<string, { version: string; revision: number }> }
    | { ok: false; answer: unknown }
  > {
    const versions = new Map<string, { version: string; revision: number }>();
    const packs = await service.listPacks(context);
    if (!packs.ok) return { ok: false, answer: refused(packs, reply, log) };
    for (const p of packs.value) {
      if ("pack" in p)
        versions.set(`pack:${p.pack.key}`, { version: p.pack.version, revision: p.revision });
      else versions.set(`pack:${p.key}`, { version: "", revision: p.revision });
    }
    const themes = await service.listThemes(context);
    if (!themes.ok) return { ok: false, answer: refused(themes, reply, log) };
    for (const t of themes.value) {
      versions.set(`theme:${t.theme.key}`, { version: t.theme.version, revision: t.revision });
    }
    return { ok: true, versions };
  }

  return [
    {
      method: "GET",
      path: "/api/directory",
      handler: signedIn("read", false, async (_request, reply, { session, context }) => {
        // Who first: nobody else can make the server reach out.
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const have = await installed(context, reply);
        if (!have.ok) return have.answer;
        if (directory === undefined) return directoryUnavailable(reply);
        try {
          const index = await directory.list();
          return {
            source: directory.name,
            keyId: index.keyId,
            entries: index.entries.map((e) => ({
              ...e,
              installed: have.versions.get(`${e.kind}:${e.key}`)?.version ?? null,
            })),
          };
        } catch (error) {
          if (error instanceof UpdateRefusal) return outboundRefused(error, reply);
          throw error;
        }
      }),
    },
    {
      method: "POST",
      path: "/api/directory/install",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        recentSignIn(session);
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const body = objectBody(request);
        const extra = onlyKeys(body, ["kind", "key"], reply);
        if (extra) return extra;
        const kind = (["pack", "theme"] as const).find((k): k is DirectoryKind => k === body.kind);
        if (
          kind === undefined ||
          typeof body.key !== "string" ||
          !/^[a-z][a-z0-9-]{1,39}$/.test(body.key)
        ) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [issue([], "invalid_request", 'Give { kind: "pack" | "theme", key }.')],
          };
        }
        if (directory === undefined) return directoryUnavailable(reply);
        const have = await installed(context, reply);
        if (!have.ok) return have.answer;
        let text: string;
        try {
          text = (await directory.fetch(kind, body.key)).text;
        } catch (error) {
          if (error instanceof UpdateRefusal) return outboundRefused(error, reply);
          throw error;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = undefined;
        }
        // The file must be the entry's own: its key is the one the index lists.
        const fileKey =
          typeof parsed === "object" && parsed !== null
            ? (parsed as { key?: unknown }).key
            : undefined;
        if (fileKey !== body.key) {
          reply.status(502);
          return {
            error: "key_mismatch",
            issues: [
              issue([], "key_mismatch", "The directory's file isn't the one its index names."),
            ],
          };
        }
        const expectedRevision = have.versions.get(`${kind}:${body.key}`)?.revision ?? 0;
        if (kind === "pack") {
          const result = await service.installPack(context, text, { expectedRevision });
          if (!result.ok) return refused(result, reply, log);
          reply.status(201);
          return result.value;
        }
        const theme = parsed;
        const result = await service.installTheme(context, theme, { expectedRevision });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
  ];
}
