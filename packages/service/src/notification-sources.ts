/**
 * Where staff notifications come from (T-202, D-820). Each source answers
 * the facts of its kinds through the operation the kind's own screen uses,
 * so who may see what is decided in one place: there. A source that needs a
 * count no operation gives asks the database itself, with the same rule.
 *
 * To add a kind: core's `NOTIFICATION_KINDS`, its words, and a source here.
 * A source reads a bounded list and never asks one query per notification.
 * It names no donor, no NAGPRA or protocol detail and no visitor: a plain
 * name the person may see, a day, or a count.
 */
import {
  holdsAnywhere,
  permits,
  type Access,
  type OrganizationId,
  type Permission,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { NotificationFact, NotificationKind } from "@oculus/core/notifications";
import { organizationSiteIds, readSignedInPerson, type Queryable } from "@oculus/db";
import {
  newSubmissionsBySite,
  plainRecordTitles,
  recentNotificationEvents,
  type SiteWaiting,
} from "@oculus/db/on-demand";
import { RecordAccess, readAccess } from "./access.js";
import type { SiteRunner } from "./authorities.js";
import type { RecordService, ServiceContext, ServiceResult } from "./service.js";

/** The operations the sources read through. */
export type NotificationReader = Pick<RecordService, "reviewQueue" | "overdueLoans">;

export interface SourceInput {
  readonly context: ServiceContext;
  readonly read: NotificationReader;
  readonly run: SiteRunner;
  readonly userId: UserId;
  readonly now: Date;
  /** The organization's own day, `YYYY-MM-DD`. */
  readonly today: string;
}

export interface SourceFound {
  readonly facts: readonly NotificationFact[];
  /** There are more than it lists, so one that isn't listed may still be true. */
  readonly capped?: boolean;
}

export interface NotificationSource {
  readonly kinds: readonly NotificationKind[];
  /** Whether to ask at all; the source's own check still decides. */
  readonly may?: (access: Access) => boolean;
  /** What is true now, or undefined when it couldn't be read. */
  readonly find: (input: SourceInput) => Promise<SourceFound | undefined>;
}

/** The most notifications one source lists. */
export const MAX_PER_SOURCE = 50;

const NOTHING: SourceFound = Object.freeze({ facts: Object.freeze([]) });
const REFUSALS = /^(not_permitted|unknown_[a-z_]+)$/;

/** Facts of a result: none when the person may not ask, undefined when it failed. */
export function from<T>(
  result: ServiceResult<T>,
  facts: (value: T) => SourceFound | readonly NotificationFact[],
): SourceFound | undefined {
  if (!result.ok) {
    return result.issues.every((i) => REFUSALS.test(i.code)) ? NOTHING : undefined;
  }
  const found = facts(result.value);
  const all = "facts" in found ? found : { facts: found };
  return all.facts.length <= MAX_PER_SOURCE
    ? all
    : { facts: all.facts.slice(0, MAX_PER_SOURCE), capped: true };
}

/** An instant as a level: a later one is higher. */
export const levelOf = (iso: string): number => Math.max(0, Date.parse(iso) || 0);

/** Whole days from `day` to `today` (negative while it is to come). */
export function daysPast(day: string, today: string): number {
  return Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
}

/** The sites on which the person holds `permission` for the site itself. */
async function sitesWith(
  tx: Queryable,
  organizationId: OrganizationId,
  access: Access,
  permission: Permission,
): Promise<"all" | readonly string[]> {
  if (access.systemManager) return "all";
  const sites = await organizationSiteIds(tx, organizationId);
  return sites.filter((siteId) =>
    permits(access, permission, { on: "site", siteId: siteId as SiteId }),
  );
}

function waiting(
  kind: NotificationKind,
  sites: readonly SiteWaiting[],
  link: (siteId: string) => string,
): NotificationFact[] {
  return sites.map((s) => ({
    kind,
    id: s.siteId,
    level: levelOf(s.newest),
    at: s.newest,
    siteId: s.siteId,
    count: s.count,
    link: link(s.siteId),
  }));
}

const reviewQueue: NotificationSource = {
  kinds: ["records_to_review"],
  may: (access) => holdsAnywhere(access, "records.publish"),
  async find({ context, read }) {
    const queue = await read.reviewQueue(context, { limit: 100 });
    return from(queue, ({ records, next }) => {
      const sites = new Map<string, { count: number; newest: string }>();
      for (const r of records) {
        // A record on no site is only a system manager's, and has no review page.
        if (r.siteId === null) continue;
        const seen = sites.get(r.siteId);
        sites.set(r.siteId, {
          count: (seen?.count ?? 0) + 1,
          newest: seen !== undefined && seen.newest > r.updatedAt ? seen.newest : r.updatedAt,
        });
      }
      return {
        facts: waiting(
          "records_to_review",
          [...sites].map(([siteId, s]) => ({ siteId, ...s })),
          (siteId) => `/sites/${siteId}/review`,
        ).map((f) => (next === undefined ? f : { ...f, more: true })),
        ...(next === undefined ? {} : { capped: true }),
      };
    });
  },
};

const submissions: NotificationSource = {
  kinds: ["public_submissions"],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const sites = await sitesWith(tx, who.organizationId, access.value, "site.settings");
      if (sites.length === 0) return { ok: true, value: [] };
      return { ok: true, value: await newSubmissionsBySite(tx, who.organizationId, sites) };
    });
    return from(found, (sites) =>
      waiting("public_submissions", sites, (siteId) => `/sites/${siteId}/submissions`),
    );
  },
};

const loans: NotificationSource = {
  kinds: ["loan_overdue"],
  may: (access) => holdsAnywhere(access, "records.view"),
  async find({ context, read, today }) {
    return from(await read.overdueLoans(context), (late) =>
      late.map(({ loan }) => ({
        kind: "loan_overdue" as const,
        id: `${loan.id}:${loan.endOn}`,
        // Worse every 30 days it stays out.
        level: Math.max(0, Math.floor(daysPast(loan.endOn, today) / 30)),
        at: `${loan.endOn}T00:00:00.000Z`,
        on: loan.endOn,
        name: loan.number,
        link: `/loans/${loan.id}`,
      })),
    );
  },
};

/** What happened to the person's own work, as the events kept for them. */
const ownWork: NotificationSource = {
  kinds: ["record_sent_back", "records_published"],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const events = await recentNotificationEvents(tx, who.organizationId, access.userId);
      const ids = [...new Set(events.flatMap((e) => (e.recordId === null ? [] : [e.recordId])))];
      const seen = await new RecordAccess(
        tx,
        who.organizationId,
        access.value,
        "read",
      ).allowedAmongUnlocked(ids as RecordId[], []);
      const titles = await plainRecordTitles(tx, who.organizationId, [...seen]);
      return {
        ok: true,
        value: events
          .filter((e) => e.recordId !== null && seen.has(e.recordId as RecordId))
          .map((e) => ({ ...e, title: titles.get(e.recordId ?? "") })),
      };
    });
    return from(found, (events) => {
      const facts = new Map<string, NotificationFact>();
      // Newest first: the first of each key is the newest.
      for (const e of events) {
        const recordId = e.recordId ?? "";
        const base = {
          level: levelOf(e.at),
          at: e.at,
          link: e.siteId === null ? "/" : `/sites/${e.siteId}/records/${recordId}`,
          ...(e.siteId === null ? {} : { siteId: e.siteId }),
          ...(e.title === undefined ? {} : { name: e.title }),
        };
        if (e.kind === "record_sent_back") {
          // Sent again, or published since: nothing is left to do.
          if (e.recordState !== "draft") continue;
          if (!facts.has(`b${recordId}`)) {
            facts.set(`b${recordId}`, { kind: "record_sent_back", id: recordId, ...base });
          }
        } else if (e.kind === "records_published") {
          // One a day for each site, so a batch published at once is one line.
          const id = `${e.siteId ?? "none"}:${e.at.slice(0, 10)}`;
          const before = facts.get(`p${id}`);
          if (before === undefined) {
            facts.set(`p${id}`, { kind: "records_published", id, count: 1, ...base });
          } else {
            facts.set(`p${id}`, {
              kind: "records_published",
              id,
              level: before.level,
              at: before.at,
              ...(e.siteId === null ? {} : { siteId: e.siteId }),
              count: (before.count ?? 1) + 1,
              link: e.siteId === null ? "/" : `/sites/${e.siteId}`,
            });
          }
        }
      }
      return [...facts.values()];
    });
  },
};

/** The person's own account: asked whatever roles they hold. */
export const accountSource: NotificationSource = {
  kinds: ["sign_in_alert"],
  async find({ context, run, userId }) {
    const found = await run("notifications", context, async (tx) => ({
      ok: true,
      value: (await readSignedInPerson(tx, userId))?.secondStepAlerts,
    }));
    return from(found, (alerts) =>
      alerts === undefined || alerts.recent === 0 || alerts.lastAt === null
        ? []
        : [
            {
              kind: "sign_in_alert",
              id: "own",
              level: levelOf(alerts.lastAt),
              at: alerts.lastAt,
              count: alerts.recent,
              link: "/two-step",
            },
          ],
    );
  },
};

export const NOTIFICATION_SOURCES: readonly NotificationSource[] = Object.freeze([
  reviewQueue,
  submissions,
  loans,
  ownWork,
]);
