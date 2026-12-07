/**
 * Collection management events through the service (T-159a, D-331; core:
 * collection-events.ts; db: collection-events.ts).
 *
 * **Who.** A record's events are read by people who may view the record
 * (`records.view` for the whole catalog of its home site) and added by
 * people who may edit it (`records.edit` there); another organization's
 * record, a missing one and one the person can't see answer alike. An
 * agent named as who did it must be an agent record the person may view.
 * An event that corrects another names an earlier event of the same
 * record. System managers may do everything.
 *
 * Events are never changed or deleted.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  issue,
  newCollectionEventId,
  validateCollectionEvent,
  type Access,
  type CollectionEvent,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import { readRecordPlace, sql, type Queryable } from "@oculus/db";
import {
  insertCollectionEvent,
  readCollectionEvent,
  readCollectionEvents,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** An event as staff see it. */
export interface CollectionEventView {
  readonly event: CollectionEvent;
  /** Who wrote it down (a user ID) and when. */
  readonly recordedBy: string;
  readonly recordedAt: string;
}

export interface CollectionEventOperations {
  /** A record's events, the most recent first. */
  collectionEvents(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly CollectionEventView[]>>;
  /** Adds an event to a record (its `recordId`). */
  addCollectionEvent(context: unknown, event: unknown): Promise<ServiceResult<CollectionEventView>>;
}

const EVENT_KEYS = [
  "recordId",
  "type",
  "label",
  "on",
  "agentId",
  "by",
  "outcome",
  "note",
  "corrects",
];

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_RECORD = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_record", "There is no such record here.");

export function collectionEventOperations(run: Runner): CollectionEventOperations {
  /** Whether the person may `permission` the record on its home site. */
  async function may(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    recordId: RecordId,
    permission: "records.view" | "records.edit",
  ): Promise<boolean> {
    const place = await readRecordPlace(tx, org, recordId);
    if (place === undefined) return false;
    if (access.systemManager) return true;
    return place.siteId !== null && holdsForWholeCatalog(access, permission, place.siteId);
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? new Date().toISOString().slice(0, 10);
  }

  function viewOf(stored: {
    definition: unknown;
    recordedBy: string;
    recordedAt: string;
  }): CollectionEventView | undefined {
    // Read back as stored; a far-future `today` only skips the date-in-future check.
    const valid = validateCollectionEvent(stored.definition, "9999-12-31");
    return valid.ok
      ? Object.freeze({
          event: valid.value,
          recordedBy: stored.recordedBy,
          recordedAt: stored.recordedAt,
        })
      : undefined;
  }

  return {
    collectionEvents(context, recordId) {
      return run("collectionEvents", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!isRecordId(recordId)) return UNKNOWN_RECORD();
        if (!(await may(tx, org, access.value, recordId, "records.view"))) return UNKNOWN_RECORD();
        const out: CollectionEventView[] = [];
        // Each agent's visibility worked out once per list.
        const seen = new Map<string, boolean>();
        const mayView = async (id: RecordId): Promise<boolean> => {
          const known = seen.get(id);
          if (known !== undefined) return known;
          const answer = await may(tx, org, access.value, id, "records.view");
          seen.set(id, answer);
          return answer;
        };
        for (const stored of await readCollectionEvents(tx, org, recordId)) {
          const view = viewOf(stored);
          if (view === undefined) continue;
          // Who did it: shown only when the person may see that agent too.
          const agentId = view.event.agentId;
          if (agentId !== undefined && !(await mayView(agentId))) {
            const rest: Record<string, unknown> = { ...view.event };
            delete rest.agentId;
            out.push(
              Object.freeze({ ...view, event: Object.freeze(rest) as unknown as CollectionEvent }),
            );
            continue;
          }
          out.push(view);
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    addCollectionEvent(context, input) {
      return run("addCollectionEvent", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!hasOnly(input, EVENT_KEYS)) {
          return refusal(
            ["event"],
            "invalid_request",
            `An event is given as ${EVENT_KEYS.join(", ")}.`,
          );
        }
        const recordId = own(input, "recordId");
        if (!isRecordId(recordId)) return UNKNOWN_RECORD();
        if (!(await may(tx, org, access.value, recordId, "records.edit"))) {
          return (await may(tx, org, access.value, recordId, "records.view"))
            ? NOT_PERMITTED()
            : UNKNOWN_RECORD();
        }
        const fields: Record<string, unknown> = { id: newCollectionEventId(), organizationId: org };
        for (const key of EVENT_KEYS) {
          const value = own(input, key);
          if (value !== undefined) fields[key] = value;
        }
        const checked = validateCollectionEvent(fields, await today(tx, org));
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const event = checked.value;
        if (event.agentId !== undefined) {
          const agent = await readRecordPlace(tx, org, event.agentId);
          if (
            agent?.kind !== "agent" ||
            !(await may(tx, org, access.value, event.agentId, "records.view"))
          ) {
            return refusal(
              ["agentId"],
              "unknown_agent",
              "Who did it is a person or organization record.",
            );
          }
        }
        if (event.corrects !== undefined) {
          const earlier = await readCollectionEvent(tx, org, event.corrects);
          const earlierRecord = (earlier?.definition as { recordId?: unknown } | undefined)
            ?.recordId;
          if (earlierRecord !== recordId) {
            return refusal(
              ["corrects"],
              "unknown_event",
              "An event corrects an earlier event of the same record.",
            );
          }
        }
        const saved = await insertCollectionEvent(tx, event, access.userId);
        if (!saved.ok) return UNKNOWN_RECORD();
        const view = viewOf(saved.value);
        if (view === undefined) throw new Error("A saved event doesn't read back.");
        return { ok: true, value: view };
      });
    },
  };
}
