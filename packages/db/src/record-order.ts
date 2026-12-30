/**
 * How the staff items list is ordered (S-3500): by any of its columns,
 * either way. Shared by the plain list (record-list.ts) and staff search
 * (search.ts), both of which name the record's row `r`. The ID comes last,
 * so pages never overlap.
 */
import { sql, type Sql } from "./sql.js";

/** The columns the list can be ordered by. */
export const RECORD_LIST_SORTS = Object.freeze(["updated", "title", "kind", "state"] as const);
export type RecordListSort = (typeof RECORD_LIST_SORTS)[number];

export function isRecordListSort(value: unknown): value is RecordListSort {
  return (RECORD_LIST_SORTS as readonly unknown[]).includes(value);
}

/** The usual way of each: the newest change first, everything else from A. */
export function usualDescending(sort: RecordListSort): boolean {
  return sort === "updated";
}

export function recordOrder(sort: RecordListSort, descending: boolean): Sql {
  switch (sort) {
    case "title":
      return descending
        ? sql`ORDER BY lower(r.title) DESC, r.title DESC, r.id`
        : sql`ORDER BY lower(r.title), r.title, r.id`;
    case "kind": {
      // By what the kinds are called in English, then the record type, then the title.
      const kind = sql`array_position(ARRAY['archival_unit','event','object','agent','place','digital_asset']::text[], r.kind)`;
      return descending
        ? sql`ORDER BY ${kind} DESC, r.record_type_key DESC NULLS LAST, lower(r.title), r.id`
        : sql`ORDER BY ${kind}, r.record_type_key NULLS FIRST, lower(r.title), r.id`;
    }
    case "state": {
      // As a record moves through them.
      const state = sql`array_position(ARRAY['draft','ready_for_review','published','withdrawn']::text[], r.workflow_state)`;
      return descending
        ? sql`ORDER BY ${state} DESC, lower(r.title), r.id`
        : sql`ORDER BY ${state}, lower(r.title), r.id`;
    }
    case "updated":
      return descending ? sql`ORDER BY r.updated_at DESC, r.id` : sql`ORDER BY r.updated_at, r.id`;
  }
}
