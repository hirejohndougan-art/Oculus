/**
 * A site's news posts and events through the service (T-088j1, D-176;
 * storage: migration 0241).
 *
 * **Who.** As every part of a site's design: `site.settings` on that site
 * (system managers and the site's managers). Another organization's site,
 * or one the person can't manage, answers `unknown_site`, like a missing
 * one; a post or event of another site answers `unknown_post` or
 * `unknown_event`, like a missing one.
 *
 * **What.** Each post and event is checked whole by core
 * (`validateNewsPost`, `validateSiteEvent`) and saved with its state,
 * `draft` or `published`; only published ones reach the public pages
 * (T-088j2). A save names the version it started from (0 for a new one); a
 * stored document core refuses is never shown as it is
 * (`unreadable_post`, `unreadable_event`). Where an imported event came
 * from is set only by the import (T-088j3), never by a save.
 *
 * **Importing events (T-088j3, D-178, D-028).** The one read across
 * organizations: a site's managers see the published, not yet ended events
 * of every other site (content, site and organization names only) and
 * import one as a new draft of their own site, a copy noting where it came
 * from (`{ site, organization }`) and linked to nothing.
 */
import { randomUUID } from "node:crypto";
import {
  isSiteId,
  issue,
  permits,
  validateNewsPost,
  validateSiteEvent,
  type NewsPost,
  type OrganizationId,
  type SiteEvent,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  deleteNewsItem,
  listImportableEvents,
  listNewsItems,
  readImportableEvent,
  readNewsItem,
  readSiteMedia,
  siteOfOrganization,
  writeNewsPost,
  writeSiteEvent,
  type NewsKind,
  type ImportableEvent,
  type NewsState,
  type Queryable,
  type StoredNewsItem,
} from "@oculus/db";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A news post as staff see it. */
export interface NewsPostView {
  readonly id: string;
  readonly post: NewsPost;
  readonly state: NewsState;
  /** Pass it as `expectedVersion` when saving or deleting it. */
  readonly version: number;
  readonly changedAt: string;
  readonly createdAt: string;
}

/** An event as staff see it. */
export interface SiteEventView {
  readonly id: string;
  readonly event: SiteEvent;
  readonly state: NewsState;
  /** Where an imported copy came from (T-088j3); `null` for the site's own. */
  readonly importedFrom: Readonly<Record<string, string>> | null;
  readonly version: number;
  readonly changedAt: string;
  readonly createdAt: string;
}

/**
 * A published event of another site that this site may import (T-088j3,
 * D-178, D-028): its content, and the names of the site and organization it
 * comes from. Its `sourceSiteId` and `eventId` are what an import names.
 */
export interface ImportableEventView {
  readonly sourceSiteId: string;
  readonly eventId: string;
  readonly site: string;
  readonly organization: string;
  readonly event: SiteEvent;
}

export interface SiteNewsOperations {
  /** The site's news posts, newest date first. */
  listSiteNews(context: unknown, siteId: unknown): Promise<ServiceResult<readonly NewsPostView[]>>;
  /**
   * Saves a news post: a new one (`postId` null, `expectedVersion` 0) or the
   * next version of one. `input` is the post's fields and its `state`.
   */
  saveNewsPost(
    context: unknown,
    siteId: unknown,
    postId: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<NewsPostView>>;
  /** Deletes a news post, from the version read. */
  deleteNewsPost(
    context: unknown,
    siteId: unknown,
    postId: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly deleted: true }>>;
  /** The site's events, soonest first. */
  listSiteEvents(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly SiteEventView[]>>;
  /** Saves an event, as `saveNewsPost` a post. */
  saveSiteEvent(
    context: unknown,
    siteId: unknown,
    eventId: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SiteEventView>>;
  /**
   * The published events of every other site on the install, in any
   * organization, that haven't ended (D-028, the one exception to D-019):
   * what the site's managers may import. Soonest first.
   */
  listImportableEvents(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly ImportableEventView[]>>;
  /**
   * Imports one of them as a new draft event of this site: an independent
   * copy it owns, noting the site and organization it came from (D-028).
   */
  importSiteEvent(
    context: unknown,
    siteId: unknown,
    source: unknown,
  ): Promise<ServiceResult<SiteEventView>>;
  /** Deletes an event, from the version read. */
  deleteSiteEvent(
    context: unknown,
    siteId: unknown,
    eventId: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly deleted: true }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN = (kind: NewsKind): ServiceRefusal =>
  kind === "news"
    ? refusal(["postId"], "unknown_post", "This site has no such news post.")
    : refusal(["eventId"], "unknown_event", "This site has no such event.");
const UNREADABLE = (kind: NewsKind): ServiceRefusal =>
  kind === "news"
    ? refusal(["post"], "unreadable_post", "A stored news post can't be read now. Save it again.")
    : refusal(["event"], "unreadable_event", "A stored event can't be read now. Save it again.");
const BAD_VERSION = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you started from (a whole number; 0 for a new one) as expectedVersion.",
  );
const BAD_STATE = (): ServiceRefusal =>
  refusal(["state"], "invalid_state", "A post or event is a draft or published.");

function counter(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** The fields of `input` other than `state`, and its state; undefined when it isn't an object. */
function split(input: unknown): { fields: Record<string, unknown>; state: unknown } | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const fields: Record<string, unknown> = {};
  let state: unknown;
  for (const [key, value] of Object.entries(input)) {
    if (key === "state") state = value;
    else fields[key] = value;
  }
  return { fields, state };
}

function importedFromOf(value: unknown): Readonly<Record<string, string>> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const out: Record<string, string> = {};
  for (const [key, v] of Object.entries(value)) if (typeof v === "string") out[key] = v;
  return Object.freeze(out);
}

/** An own string property, never a getter's or a proxy's. */
function ownString(input: unknown, key: string): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const d = Object.getOwnPropertyDescriptor(input, key);
    return d !== undefined && "value" in d && typeof d.value === "string" ? d.value : undefined;
  } catch {
    return undefined;
  }
}

export function siteNewsOperations(run: Runner): SiteNewsOperations {
  /** The site, if it is the organization's and the person may manage it; and who they are. */
  async function managedSite(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; userId: UserId } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    // One the person can't manage answers like a missing one.
    if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, userId: access.userId };
  }

  function postView(stored: StoredNewsItem): NewsPostView | undefined {
    const post = validateNewsPost(stored.document);
    if (!post.ok) return undefined;
    return Object.freeze({
      id: stored.id,
      post: post.value,
      state: stored.state,
      version: stored.version,
      changedAt: stored.changedAt,
      createdAt: stored.createdAt,
    });
  }

  function eventView(stored: StoredNewsItem): SiteEventView | undefined {
    const event = validateSiteEvent(stored.document);
    if (!event.ok) return undefined;
    return Object.freeze({
      id: stored.id,
      event: event.value,
      state: stored.state,
      importedFrom: importedFromOf(stored.importedFrom),
      version: stored.version,
      changedAt: stored.changedAt,
      createdAt: stored.createdAt,
    });
  }

  function list<V>(kind: NewsKind, view: (s: StoredNewsItem) => V | undefined) {
    return (context: unknown, siteId: unknown) =>
      run(
        kind === "news" ? "listSiteNews" : "listSiteEvents",
        context,
        async (tx, who): Promise<ServiceResult<readonly V[]>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const out: V[] = [];
          for (const stored of await listNewsItems(tx, kind, who.organizationId, site.siteId)) {
            const shown = view(stored);
            if (shown === undefined) return UNREADABLE(kind);
            out.push(shown);
          }
          return { ok: true, value: Object.freeze(out) };
        },
      );
  }

  function save<D, V>(
    kind: NewsKind,
    validate: (
      input: unknown,
    ) => { ok: true; value: D } | { ok: false; issues: readonly unknown[] },
    view: (s: StoredNewsItem) => V | undefined,
    write: (
      tx: Queryable,
      org: OrganizationId,
      site: SiteId,
      id: string,
      doc: D,
      state: NewsState,
      expected: number,
      userId: UserId,
    ) => Promise<{ ok: true; value: StoredNewsItem } | ServiceRefusal>,
  ) {
    return (
      context: unknown,
      siteId: unknown,
      itemId: unknown,
      input: unknown,
      options: { readonly expectedVersion: unknown },
    ) =>
      run(
        kind === "news" ? "saveNewsPost" : "saveSiteEvent",
        context,
        async (tx, who): Promise<ServiceResult<V>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const expected = counter((options as { expectedVersion?: unknown }).expectedVersion);
          if (expected === undefined) return BAD_VERSION();
          const parts = split(input);
          if (parts === undefined) {
            return refusal([], "not_an_object", "Send the post or event as an object.");
          }
          if (parts.state !== "draft" && parts.state !== "published") return BAD_STATE();
          const checked = validate(parts.fields);
          if (!checked.ok) return { ok: false, issues: checked.issues as ServiceRefusal["issues"] };
          const media = (checked.value as { readonly mediaId?: string }).mediaId;
          if (
            media !== undefined &&
            (await readSiteMedia(tx, who.organizationId, site.siteId, media)) === undefined
          ) {
            return refusal(
              ["mediaId"],
              "unknown_media",
              "This site has no such picture. Add it under Pictures first.",
            );
          }
          let id: string;
          if (expected === 0) {
            if (itemId !== null && itemId !== undefined) return UNKNOWN(kind);
            id = randomUUID();
          } else {
            if (typeof itemId !== "string") return UNKNOWN(kind);
            const current = await readNewsItem(tx, kind, who.organizationId, site.siteId, itemId, {
              lock: true,
            });
            if (current === undefined) return UNKNOWN(kind);
            id = current.id;
          }
          const written = await write(
            tx,
            who.organizationId,
            site.siteId,
            id,
            checked.value,
            parts.state,
            expected,
            site.userId,
          );
          if (!written.ok) return written;
          const shown = view(written.value);
          if (shown === undefined) return UNREADABLE(kind);
          return { ok: true, value: shown };
        },
      );
  }

  function remove(kind: NewsKind) {
    return (
      context: unknown,
      siteId: unknown,
      itemId: unknown,
      options: { readonly expectedVersion: unknown },
    ) =>
      run(
        kind === "news" ? "deleteNewsPost" : "deleteSiteEvent",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly deleted: true }>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const expected = counter((options as { expectedVersion?: unknown }).expectedVersion);
          if (expected === undefined || expected < 1) return BAD_VERSION();
          if (typeof itemId !== "string") return UNKNOWN(kind);
          const current = await readNewsItem(tx, kind, who.organizationId, site.siteId, itemId, {
            lock: true,
          });
          if (current === undefined) return UNKNOWN(kind);
          if (current.version !== expected) {
            return refusal(
              ["options", "expectedVersion"],
              "version_conflict",
              "It was changed by someone else meanwhile. Read it again.",
            );
          }
          await deleteNewsItem(tx, kind, who.organizationId, site.siteId, current.id, expected);
          return { ok: true, value: Object.freeze({ deleted: true as const }) };
        },
      );
  }

  /** An importable event as the list shows it; undefined when core refuses its document. */
  function importableView(found: ImportableEvent): ImportableEventView | undefined {
    const event = validateSiteEvent(found.document);
    if (!event.ok) return undefined;
    return Object.freeze({
      sourceSiteId: found.siteId,
      eventId: found.id,
      site: found.siteName,
      organization: found.organizationName,
      event: event.value,
    });
  }

  return {
    listImportableEvents(context, siteId) {
      return run(
        "listImportableEvents",
        context,
        async (tx, who): Promise<ServiceResult<readonly ImportableEventView[]>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const found = await listImportableEvents(tx, who.organizationId, site.siteId);
          // One another site stored that core refuses is left out, never shown as it is.
          const views = found.flatMap((f) => {
            const view = importableView(f);
            return view === undefined ? [] : [view];
          });
          return { ok: true, value: Object.freeze(views) };
        },
      );
    },

    importSiteEvent(context, siteId, source) {
      return run(
        "importSiteEvent",
        context,
        async (tx, who): Promise<ServiceResult<SiteEventView>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const sourceSiteId = ownString(source, "sourceSiteId");
          const eventId = ownString(source, "eventId");
          const unknownKeys =
            typeof source === "object" && source !== null && !Array.isArray(source)
              ? Object.keys(source).filter((k) => k !== "sourceSiteId" && k !== "eventId")
              : [];
          if (unknownKeys.length > 0) {
            return refusal(
              [unknownKeys[0] ?? ""],
              "unknown_key",
              "An import names the event's site and the event only.",
            );
          }
          // Not offered (a draft, ended, deleted, this site's own, or no such
          // event): the same answer as a missing one.
          const found =
            sourceSiteId !== undefined && eventId !== undefined && isSiteId(sourceSiteId)
              ? await readImportableEvent(
                  tx,
                  who.organizationId,
                  site.siteId,
                  sourceSiteId,
                  eventId,
                )
              : undefined;
          const view = found === undefined ? undefined : importableView(found);
          if (view === undefined) {
            return refusal(["eventId"], "unknown_event", "There is no such event to import.");
          }
          const written = await writeSiteEvent(
            tx,
            who.organizationId,
            site.siteId,
            randomUUID(),
            view.event,
            "draft",
            0,
            site.userId,
            Object.freeze({ site: view.site, organization: view.organization }),
          );
          if (!written.ok) return written;
          const shown = eventView(written.value);
          if (shown === undefined) return UNREADABLE("event");
          return { ok: true, value: shown };
        },
      );
    },

    listSiteNews: list("news", postView),
    saveNewsPost: save("news", validateNewsPost, postView, writeNewsPost),
    deleteNewsPost: remove("news"),
    listSiteEvents: list("event", eventView),
    saveSiteEvent: save(
      "event",
      validateSiteEvent,
      eventView,
      (tx, org, site, id, event: SiteEvent, state, expected, userId) =>
        writeSiteEvent(tx, org, site, id, event, state, expected, userId),
    ),
    deleteSiteEvent: remove("event"),
  };
}
