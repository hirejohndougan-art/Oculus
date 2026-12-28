/**
 * Reminders of dates coming up, to the staff of the site each belongs to
 * (S-629, D-710): what recurring care's reminders do (D-670), for things that
 * name no member of staff. A person sends them; the same thing is reminded of
 * again only a week later; what was reminded of is kept in `care_reminders`.
 * Nothing is sent here: the API sends what the plan says, then records it.
 */
import {
  isRecordId,
  issue,
  newRecordId,
  type Access,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  MAX_CARE_REMINDER_ITEMS,
  insertCareReminders,
  lastCareReminders,
  recordTitles,
} from "@oculus/db/on-demand";
import { readRecordPlaces } from "@oculus/db";
import { RecordAccess } from "./access.js";
import {
  REMIND_CARE_AGAIN_DAYS,
  mayEditSite,
  staffOf,
  type CareReminderLine,
  type CareReminderPlan,
  type CareReminderSkip,
} from "./care-tasks.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { sql } from "@oculus/db";

/** One thing asked to be reminded of: its site, and its line when its date is near. */
export interface DatedItem {
  readonly siteId: string;
  /** Undefined when nothing about it is due. */
  readonly line: CareReminderLine | undefined;
}

/** 1 to 100 different IDs, or why not. */
export function reminderIdList(
  value: unknown,
): { readonly ok: true; readonly ids: readonly string[] } | ServiceRefusal {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > MAX_CARE_REMINDER_ITEMS ||
    new Set(value).size !== value.length ||
    !value.every((i): i is string => isRecordId(i))
  ) {
    return {
      ok: false,
      issues: [
        issue(
          ["itemIds"],
          "invalid_list",
          `Give 1 to ${String(MAX_CARE_REMINDER_ITEMS)} different IDs.`,
        ),
      ],
    };
  }
  return { ok: true, ids: value };
}

/** Who reminders of `ids` go to: everyone who may edit the site each belongs to (`mayEdit`). */
export async function planDateReminders(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
  ids: readonly string[],
  items: ReadonlyMap<string, DatedItem>,
  mayEdit: (access: Access, siteId: string) => boolean = mayEditSite,
): Promise<CareReminderPlan> {
  const [clock] = await tx.rows<{ name: string; since: string }>(sql`
    SELECT name, to_char((clock_timestamp() - make_interval(days => ${REMIND_CARE_AGAIN_DAYS}::integer))
                         AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS since
    FROM public.organizations WHERE id = ${org}::uuid`);
  const reminded = await lastCareReminders(tx, org, ids);
  const skipped: { itemId: string; why: CareReminderSkip }[] = [];
  const due: { siteId: string; line: CareReminderLine }[] = [];
  for (const itemId of ids) {
    const item = items.get(itemId);
    const at = reminded.get(itemId);
    if (item === undefined || !mayEdit(access, item.siteId)) {
      skipped.push({ itemId, why: "not_found" });
    } else if (item.line === undefined) {
      skipped.push({ itemId, why: "not_due" });
    } else if (at !== undefined && at > (clock?.since ?? "")) {
      skipped.push({ itemId, why: "recently_reminded" });
    } else {
      due.push({ siteId: item.siteId, line: item.line });
    }
  }
  const byEmail = new Map<string, CareReminderLine[]>();
  const staff =
    due.length === 0 ? [] : (await staffOf(tx, org)).filter((person) => person.email !== "");
  for (const { siteId, line } of due) {
    const able = staff.filter((person) => mayEdit(person.access, siteId));
    if (able.length === 0) skipped.push({ itemId: line.itemId, why: "no_recipient" });
    for (const person of able) {
      const key = person.email.toLowerCase();
      byEmail.set(key, [...(byEmail.get(key) ?? []), line]);
    }
  }
  return Object.freeze({
    organizationName: clock?.name ?? "",
    recipients: Object.freeze(
      [...byEmail].map(([email, lines]) => Object.freeze({ email, lines: Object.freeze(lines) })),
    ),
    skipped: Object.freeze(skipped),
  });
}

/** Records that reminders of `ids`, each checked by the caller, went to `recipients` people. */
export async function recordDateReminders(
  tx: Queryable,
  org: OrganizationId,
  userId: string,
  ids: readonly string[],
  recipients: unknown,
): Promise<ServiceResult<true>> {
  if (
    typeof recipients !== "number" ||
    !Number.isInteger(recipients) ||
    recipients < 1 ||
    recipients > 2_000
  ) {
    return {
      ok: false,
      issues: [issue(["recipients"], "invalid_count", "Give how many people, 1 to 2,000.")],
    };
  }
  await insertCareReminders(tx, org, newRecordId(), userId, ids, recipients);
  return { ok: true, value: true };
}

/** The records of `ids`, of one of `kinds` when given, that this person may view, with their titles. */
export async function visibleTitles(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
  ids: Iterable<string>,
  kinds?: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const checker = new RecordAccess(tx, org, access, "read");
  const seen: RecordId[] = [];
  const wanted = [...new Set(ids)].filter((id) => isRecordId(id));
  const places = await readRecordPlaces(tx, org, wanted);
  for (const id of wanted) {
    const place = places.get(id);
    if (place === undefined || kinds?.includes(place.kind) === false) continue;
    const refused = await checker.onRecord(
      {
        id,
        kind: place.kind,
        parentId: place.parentId,
        represents: place.represents,
        siteId: place.siteId,
      },
      [],
    );
    if (refused === undefined) seen.push(id);
  }
  return recordTitles(tx, org, seen);
}
