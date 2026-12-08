/**
 * The Collections screen through the service (S-310, D-341): the working
 * site's archival units filed under nothing (its fonds and collections, and
 * units not filed yet), each with its level, primary identifier, state and
 * how much is filed below it, and a unit's own parts a page at a time.
 *
 * **Who.** Exactly as the items list and the Authorities screen (`listItems`,
 * `sitesFor`, D-074, D-079): anyone holding `records.view` somewhere, and of
 * what they hold it for, only the whole sites they see every record of,
 * narrowed to the working site when one is given (a site they don't work on
 * answers like a missing one). Units, parts and counts all come from those
 * sites only, and a walk below or above a unit stops at the first unit that
 * isn't on them, so no count or path says anything about a record the
 * person can't see. A unit that isn't on them answers like a missing one.
 *
 * **Writes.** None here. Making a collection or a part is `createRecord`, and
 * moving a unit is `updateRecord` of its `parentId`, with every check those
 * already make (the arrangement rules and cycle guard, D-007; one
 * organization, D-019; the edit permission where it leaves and where it
 * goes, D-072, D-074; the approval step, D-140). The admin uses those
 * routes as they are.
 *
 * Light on a shared host (S-188): pages of at most 50, counts capped (db's
 * collections.ts), under the search time limit, and this module and its
 * reads load only when first used.
 *
 * STAFF ONLY: titles and states of unpublished records. Nothing here is ever
 * public.
 */
import { foldName, isRecordId, issue, type RecordId } from "@oculus/core";
import { readRecordPlace, sql, type Queryable } from "@oculus/db";
import {
  MAX_COLLECTION_OFFSET,
  MAX_COLLECTION_PAGE,
  readCollectionPath,
  readCollectionUnits,
  type CollectionPathStep,
  type CollectionUnitRow,
} from "@oculus/db/on-demand";
import { noSuchRecord } from "./access.js";
import { own } from "./admin.js";
import { readOptions, sitesFor, type SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type { CollectionPathStep, CollectionUnitRow } from "@oculus/db/on-demand";

export interface CollectionList {
  readonly collections: readonly CollectionUnitRow[];
  /** Present when there are more: pass it back as `after`. */
  readonly next?: string;
}

export interface CollectionParts {
  /** The unit itself, with everything below it counted; on the first page only. */
  readonly unit?: CollectionUnitRow;
  /** The units above it the person sees, top first; on the first page only. */
  readonly path?: readonly CollectionPathStep[];
  /** The units filed directly in it, by identifier and then title. */
  readonly parts: readonly CollectionUnitRow[];
  /** `"title"` when the parts are in title order because there are very many (S-315). */
  readonly sortedBy?: "title";
  /** Present when there are more: pass it back as `after`. */
  readonly next?: string;
}

export interface CollectionOperations {
  /**
   * The working site's archival units filed under nothing, by title, each
   * with what is below it (S-310). `options`: `query` (words of the title,
   * any order), `after` (the previous page's `next`) and `limit` (1 to 50,
   * default 25). With `targets: true` (the move picker): every unit but
   * items, wherever it is filed, by title, without the counts below.
   */
  listCollections(context: unknown, options?: unknown): Promise<ServiceResult<CollectionList>>;
  /**
   * One unit's parts (the units filed directly in it), a page at a time;
   * the first page also gives the unit itself and the units above it.
   * `options`: `after` and `limit` (1 to 50, default 25). A record that
   * isn't an archival unit on the sites the person sees here answers like
   * a missing one.
   */
  collectionParts(
    context: unknown,
    recordId: unknown,
    options?: unknown,
  ): Promise<ServiceResult<CollectionParts>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const MAX_QUERY_LENGTH = 200;
const DEFAULT_PAGE = 25;

function readPage(
  opts: Readonly<Record<string, unknown>>,
): ServiceResult<{ offset: number; limit: number }> {
  const after = own(opts, "after");
  const limit = own(opts, "limit") ?? DEFAULT_PAGE;
  if (
    typeof limit !== "number" ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_COLLECTION_PAGE
  ) {
    return refusal(
      ["limit"],
      "invalid_limit",
      `The limit is a whole number from 1 to ${String(MAX_COLLECTION_PAGE)}.`,
    );
  }
  let offset = 0;
  if (after !== undefined) {
    if (typeof after !== "string" || !/^(0|[1-9][0-9]{0,5})$/.test(after)) {
      return refusal(["after"], "invalid_after", "after is the previous page's next.");
    }
    offset = Number(after);
    if (offset > MAX_COLLECTION_OFFSET) {
      return refusal(["after"], "invalid_after", "after is the previous page's next.");
    }
  }
  return { ok: true, value: { offset, limit } };
}

function timedOut(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === "57014"
  );
}

const TIMEOUT = (): ServiceRefusal =>
  refusal(
    ["query"],
    "search_timeout",
    "The list took too long and was stopped. Try more specific words.",
  );

const PARTS_TIMEOUT = (): ServiceRefusal =>
  refusal([], "timeout", "Reading these parts took too long and was stopped. Try again.");

export function collectionOperations(
  run: SiteRunner,
  searchTimeoutMs: number,
): CollectionOperations {
  async function limitTime(tx: Queryable): Promise<void> {
    await tx.rows(sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`);
  }

  return {
    async listCollections(context, options) {
      return run("listCollections", context, async (tx, who) => {
        const opts = readOptions(options, ["query", "after", "limit", "targets"]);
        if (!opts.ok) return opts;
        const query = own(opts.value, "query");
        if (
          query !== undefined &&
          (typeof query !== "string" || query.trim() === "" || query.length > MAX_QUERY_LENGTH)
        ) {
          return refusal(
            ["query"],
            "invalid_query",
            `Search words are 1 to ${String(MAX_QUERY_LENGTH)} characters.`,
          );
        }
        const targets = own(opts.value, "targets") ?? false;
        if (typeof targets !== "boolean") {
          return refusal(["targets"], "invalid_options", "targets is true or false.");
        }
        const page = readPage(opts.value);
        if (!page.ok) return page;
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        // Plain ASCII words only, as the Authorities search (S-241): the
        // database's locale may not fold other letters. A search of other
        // letters alone lists everything rather than nothing.
        const words =
          query === undefined
            ? []
            : foldName(query)
                .split(" ")
                .filter((w) => /^[a-z0-9]{1,100}$/.test(w))
                .slice(0, 20);
        await limitTime(tx);
        try {
          const found = await readCollectionUnits(tx, who.organizationId, sites.value, {
            parent: targets ? "any" : null,
            noItems: targets,
            words,
            deep: !targets,
            ...page.value,
          });
          return {
            ok: true,
            value: Object.freeze({
              collections: found.units,
              ...(found.next === undefined ? {} : { next: String(found.next) }),
            }),
          };
        } catch (error) {
          if (timedOut(error)) return TIMEOUT();
          throw error;
        }
      });
    },

    async collectionParts(context, recordId, options) {
      return run("collectionParts", context, async (tx, who) => {
        if (!isRecordId(recordId)) return noSuchRecord();
        const opts = readOptions(options, ["after", "limit"]);
        if (!opts.ok) return opts;
        const page = readPage(opts.value);
        if (!page.ok) return page;
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        const place = await readRecordPlace(tx, who.organizationId, recordId);
        // Another organization's record, a missing one, one that isn't a
        // unit, or one on a site the person doesn't see here: all alike.
        if (
          place?.kind !== "archival_unit" ||
          (sites.value !== "all" && (place.siteId === null || !sites.value.includes(place.siteId)))
        ) {
          return noSuchRecord();
        }
        const unitId: RecordId = recordId;
        await limitTime(tx);
        try {
          const first = page.value.offset === 0 && own(opts.value, "after") === undefined;
          const unit = first
            ? (
                await readCollectionUnits(tx, who.organizationId, sites.value, {
                  parent: "any",
                  self: unitId,
                  deep: true,
                  offset: 0,
                  limit: 1,
                })
              ).units[0]
            : undefined;
          if (first && unit === undefined) return noSuchRecord();
          const path = first
            ? await readCollectionPath(tx, who.organizationId, sites.value, unitId)
            : undefined;
          const parts = await readCollectionUnits(tx, who.organizationId, sites.value, {
            parent: unitId,
            ...page.value,
          });
          return {
            ok: true,
            value: Object.freeze({
              ...(unit === undefined ? {} : { unit }),
              ...(path === undefined ? {} : { path }),
              parts: parts.units,
              ...(parts.sortedBy === undefined ? {} : { sortedBy: parts.sortedBy }),
              ...(parts.next === undefined ? {} : { next: String(parts.next) }),
            }),
          };
        } catch (error) {
          if (timedOut(error)) return PARTS_TIMEOUT();
          throw error;
        }
      });
    },
  };
}
