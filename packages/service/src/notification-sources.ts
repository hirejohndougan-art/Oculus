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
  holdsForWholeCatalog,
  permits,
  worksOnSite,
  type Access,
  type OrganizationId,
  type Permission,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { CARE_SOON_DAYS } from "@oculus/core/care-tasks";
import {
  NOTIFICATION_DAYS,
  type NotificationFact,
  type NotificationKind,
} from "@oculus/core/notifications";
import {
  lastScheduledAt,
  listBackupRuns,
  organizationSetupUnfinished,
  organizationSiteIds,
  readBackupSettings,
  readSignedInPerson,
  type BackupRun,
  type Queryable,
  type SavedBackupSettings,
} from "@oculus/db";
import {
  decidedChanges,
  exhibitsInReview,
  failingContents,
  finishedBags,
  firstWrittenDown,
  goneExhibitItems,
  MAX_GONE_ITEMS,
  MAX_NOTIFICATION_EVENTS,
  MAX_WAITING_REPLY_TARGETS,
  newItemMessagesBySite,
  newSubmissionsBySite,
  openProblems,
  plainRecordTitles,
  publishDateNews,
  readOffsiteSettings,
  readOffsiteState,
  readRecordSites,
  recentNotificationEvents,
  recordsToReviewBySite,
  sitesWithWaitingWork,
  storageAlerts,
  ticketNews,
  unreadTexts,
  waitingReportReplies,
  unseenFixityFailures,
  type SiteWaiting,
  type WaitingExhibit,
  type WaitingReportReplies,
} from "@oculus/db/on-demand";
import { RecordAccess, notPermitted, readAccess, readExhibitAccess, wholeSites } from "./access.js";
import type { SiteRunner } from "./authorities.js";
import type { RecordService, ServiceContext, ServiceResult } from "./service.js";

/** The operations the sources read through. */
export type NotificationReader = Pick<
  RecordService,
  | "reviewQueue"
  | "listPendingChanges"
  | "listTranscriptions"
  | "waitingCommunityRecords"
  | "listDeedSubmissions"
  | "overdueLoans"
  | "overdueReturns"
  | "plannedChecks"
  | "listCareTasks"
  | "policiesDue"
  | "listInventories"
  | "missingRecords"
  | "membershipsDue"
  | "listNagpraDocuments"
  | "listSyncLinks"
  | "listRightsRecords"
  | "listReproductionRequests"
  | "loansDue"
  | "listIncidents"
>;

export interface SourceInput {
  readonly context: ServiceContext;
  readonly read: NotificationReader;
  readonly run: SiteRunner;
  readonly userId: UserId;
  readonly now: Date;
  /** The organization's own day, `YYYY-MM-DD`. */
  readonly today: string;
  /** Whether this server sends email; left out when it isn't known. */
  readonly mailAvailable?: boolean;
  /** Whether a second storage location is set on this server; left out when it isn't known. */
  readonly secondLocation?: () => Promise<boolean>;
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

/** The most notifications of one kind a source lists. */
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
  // Of each kind, so many of one never hide another (S-1995).
  const kinds = new Map<NotificationKind, number>();
  const kept = all.facts.filter((fact) => {
    const n = (kinds.get(fact.kind) ?? 0) + 1;
    kinds.set(fact.kind, n);
    return n <= MAX_PER_SOURCE;
  });
  return kept.length === all.facts.length ? all : { facts: kept, capped: true };
}

/** An instant as a level: a later one is higher. */
export const levelOf = (iso: string): number => Math.max(0, Date.parse(iso) || 0);

/** Whole days from `day` to `today` (negative while it is to come). */
export function daysPast(day: string, today: string): number {
  return Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
}

/** A day as an instant, for its place in the list. */
const dayStart = (day: string): string => `${day}T00:00:00.000Z`;

/** `items` by key, each with its newest time; keys in the order they came. */
function grouped<T>(
  items: readonly T[],
  key: (item: T) => string,
  at: (item: T) => string,
): readonly { readonly key: string; readonly items: readonly T[]; readonly newest: string }[] {
  const groups = new Map<string, { key: string; items: T[]; newest: string }>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k) ?? { key: k, items: [], newest: at(item) };
    group.items.push(item);
    if (at(item) > group.newest) group.newest = at(item);
    groups.set(k, group);
  }
  return [...groups.values()];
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
  async find({ context, read, run }) {
    const queue = await read.reviewQueue(context, { limit: 100 });
    // More than a page: the sites the person reviews whole are counted by the
    // database, so a site is never left out, nor its newest record missed,
    // because another has a hundred waiting (S-1994).
    const counted =
      queue.ok && queue.value.next !== undefined
        ? await run("notifications", context, async (tx, who) => {
            const access = await readAccess(tx, who.organizationId, who.actor);
            if (!access.ok) return access;
            const whole = await wholeSites(tx, who.organizationId, access.value, "records.publish");
            return {
              ok: true,
              value: {
                sites: await recordsToReviewBySite(tx, who.organizationId, whole),
                // Records on no site are only counted in a system manager's page.
                every:
                  access.value.systemManager || access.value.grants.every((g) => g.scope === null),
              },
            };
          })
        : undefined;
    if (counted?.ok === false) return from(counted, () => []);
    const all = counted?.value;
    return from(queue, ({ records, next }) => {
      // A record on no site is only a system manager's, and has no review page.
      const whole = new Set(all?.sites.map((s) => s.siteId));
      const sites = grouped(
        records.filter((r) => r.siteId !== null && !whole.has(r.siteId)),
        (r) => r.siteId ?? "",
        (r) => r.updatedAt,
      ).map((g) => ({ siteId: g.key, count: g.items.length, newest: g.newest }));
      const facts = (list: readonly SiteWaiting[]) =>
        waiting("records_to_review", list, (siteId) => `/sites/${siteId}/review`);
      return {
        facts: [
          ...facts(all?.sites ?? []),
          // Only some of what waits here is this person's, and there is more than was read.
          ...facts(sites).map((f) => (next === undefined ? f : { ...f, more: true })),
        ],
        ...(next === undefined || all?.every === true ? {} : { capped: true }),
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

/** Proposed changes of published records, for those who may publish them; never one's own. */
const proposals: NotificationSource = {
  kinds: ["changes_to_review"],
  may: (access) => holdsAnywhere(access, "records.publish"),
  async find({ context, read, run, userId }) {
    const page = await read.listPendingChanges(context);
    if (!page.ok) return from(page, () => []);
    const others = page.value.changes.filter((c) => c.proposedBy !== userId && c.siteId !== null);
    if (others.length === 0) return NOTHING;
    // The list is also for those who may only edit; approving is for publishers.
    const mine = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
      const ids = [...new Set(others.map((c) => c.recordId as RecordId))];
      return { ok: true, value: await checker.allowedAmongUnlocked(ids, ["records.publish"]) };
    });
    const more = page.value.next !== null;
    return from(mine, (publishable) => ({
      facts: grouped(
        others.filter((c) => publishable.has(c.recordId as RecordId)),
        (c) => c.siteId ?? "",
        (c) => c.proposedAt,
      ).map((g) => ({
        kind: "changes_to_review" as const,
        id: g.key,
        level: levelOf(g.newest),
        at: g.newest,
        siteId: g.key,
        count: g.items.length,
        ...(more ? { more } : {}),
        link: `/sites/${g.key}/review`,
      })),
      ...(more ? { capped: true } : {}),
    }));
  },
};

const itemMessages: NotificationSource = {
  kinds: ["item_messages"],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const { mayReadItemMessages } = await import("./item-messages.js");
      const readable: SiteWaiting[] = [];
      for (const site of await newItemMessagesBySite(tx, who.organizationId, "all")) {
        if (
          await mayReadItemMessages(
            tx,
            who.organizationId,
            { value: access.value, userId: access.userId },
            site.siteId as SiteId,
          )
        ) {
          readable.push(site);
        }
      }
      return { ok: true, value: readable };
    });
    return from(found, (sites) =>
      waiting("item_messages", sites, () => "/messages/visitors").map((f, i) =>
        sites[i]?.urgent === true ? { ...f, detail: "urgent" } : f,
      ),
    );
  },
};

/** Lists kept site by site: only the sites where something waits are read. */
const siteLists: NotificationSource = {
  kinds: ["transcriptions_to_check", "community_records_waiting", "deeds_to_check"],
  async find({ context, read, run }) {
    const found = await run("notifications", context, async (tx, who) => ({
      ok: true,
      value: await sitesWithWaitingWork(tx, who.organizationId),
    }));
    if (!found.ok) return from(found, () => []);
    const facts: NotificationFact[] = [];
    const add = (more: SourceFound | undefined): boolean => {
      facts.push(...(more?.facts ?? []));
      return more !== undefined;
    };
    let whole = true;
    for (const siteId of found.value.transcriptions) {
      const list = await read.listTranscriptions(context, siteId, { state: "pending" });
      whole =
        add(
          from(list, (pages) =>
            one("transcriptions_to_check", siteId, pages, (t) => t.receivedAt, "transcriptions"),
          ),
        ) && whole;
    }
    for (const siteId of found.value.communityRecords) {
      const list = await read.waitingCommunityRecords(context, siteId);
      whole =
        add(
          from(list, (records) =>
            one("community_records_waiting", siteId, records, (r) => r.changedAt, "review"),
          ),
        ) && whole;
    }
    if (found.value.deeds) {
      whole =
        add(
          from(await read.listDeedSubmissions(context), (forms) => {
            const waitingForms = forms.filter((f) => f.state === "waiting_review");
            const [g] = grouped(
              waitingForms,
              () => "all",
              (f) => f.signedAt,
            );
            return g === undefined
              ? []
              : [
                  {
                    kind: "deeds_to_check",
                    id: "all",
                    level: levelOf(g.newest),
                    at: g.newest,
                    count: g.items.length,
                    link: "/signed-forms",
                  },
                ];
          }),
        ) && whole;
    }
    return whole ? { facts } : { facts, capped: true };
  },
};

function one<T>(
  kind: NotificationKind,
  siteId: string,
  items: readonly T[],
  at: (item: T) => string,
  page: string,
): NotificationFact[] {
  return grouped(items, () => siteId, at).map((g) => ({
    kind,
    id: siteId,
    level: levelOf(g.newest),
    at: g.newest,
    siteId,
    count: g.items.length,
    link: `/sites/${siteId}/${page}`,
  }));
}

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
        at: dayStart(loan.endOn),
        on: loan.endOn,
        name: loan.number,
        link: `/loans/${loan.id}`,
      })),
    );
  },
};

const storage: NotificationSource = {
  kinds: ["storage_overdue"],
  may: (access) => holdsAnywhere(access, "records.edit"),
  async find({ context, read }) {
    return from(await read.overdueReturns(context), (late) => {
      const days = late.flatMap((w) => (w.expectedReturnOn === null ? [] : [w.expectedReturnOn]));
      const newest = days.sort().at(-1);
      return newest === undefined
        ? []
        : [
            {
              kind: "storage_overdue",
              id: "all",
              level: levelOf(newest),
              at: dayStart(newest),
              count: late.length,
              link: "/storage/shelf-report",
            },
          ];
    });
  },
};

/** The day something fell due soon, or passed its day: the newest is how bad it is. */
function turnedOn(due: string, past: boolean, soonDays: number): string {
  const days = past ? 1 : -soonDays;
  return new Date(Date.parse(due) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Planned condition checks and recurring care, due soon or late, for those who may do them. */
const care: NotificationSource = {
  kinds: ["condition_checks_due", "care_due"],
  may: (access) => holdsAnywhere(access, "records.edit"),
  async find({ context, read }) {
    const facts = <T extends { readonly siteId: string; readonly state: string | null }>(
      kind: NotificationKind,
      items: readonly T[],
      day: (item: T) => string,
    ): NotificationFact[] =>
      grouped(
        items,
        (i) => i.siteId,
        (i) => turnedOn(day(i), i.state === "overdue", CARE_SOON_DAYS),
      ).map((g) => ({
        kind,
        id: g.key,
        level: levelOf(g.newest),
        at: dayStart(g.newest),
        siteId: g.key,
        count: g.items.length,
        ...(g.items.some((i) => i.state === "overdue") ? { detail: "late" } : {}),
        link: `/sites/${g.key}/care`,
      }));
    const checks = from(await read.plannedChecks(context, { due: true }), (due) =>
      facts(
        "condition_checks_due",
        due.filter((c) => c.mayEdit && c.siteId !== ""),
        (c) => c.nextCheckOn,
      ),
    );
    const tasks = from(await read.listCareTasks(context, { due: true }), (list) => ({
      facts: facts(
        "care_due",
        // One that names somebody else is theirs to do.
        list.tasks.filter((c) => c.mayEdit && (c.assigneeId === null || c.mine)),
        (c) => c.nextDue,
      ),
      ...(list.more ? { capped: true } : {}),
    }));
    if (checks === undefined || tasks === undefined) return undefined;
    return {
      facts: [...checks.facts, ...tasks.facts],
      ...(checks.capped === true || tasks.capped === true ? { capped: true } : {}),
    };
  },
};

/** How far ahead an ending is told: as the insurance and membership screens do. */
const ENDING_DAYS = 30;

const policies: NotificationSource = {
  kinds: ["policy_ending"],
  async find({ context, read, today }) {
    return from(await read.policiesDue(context, ENDING_DAYS), (due) =>
      due.map(({ policy }) => ({
        kind: "policy_ending" as const,
        id: `${policy.id}:${policy.endsOn}`,
        // Told again in its last week.
        level: daysPast(policy.endsOn, today) >= -7 ? 1 : 0,
        at: null,
        on: policy.endsOn,
        link: "/donors/insurance",
      })),
    );
  },
};

const memberships: NotificationSource = {
  kinds: ["memberships_ending"],
  may: (access) => holdsAnywhere(access, "donors.view"),
  async find({ context, read }) {
    return from(await read.membershipsDue(context, ENDING_DAYS), ({ due }) => {
      const newest = due
        .map((d) => d.membership.expiresOn)
        .filter((day) => day !== undefined)
        .sort()
        .at(-1);
      return newest === undefined
        ? []
        : [
            {
              kind: "memberships_ending",
              id: "all",
              level: levelOf(newest),
              at: null,
              count: due.length,
              link: "/donors/giving",
            },
          ];
    });
  },
};

/** An inventory check still open this many days after it was started. */
const INVENTORY_DAYS = 14;

const inventories: NotificationSource = {
  kinds: ["inventory_open", "records_missing"],
  may: (access) => holdsAnywhere(access, "records.edit"),
  async find({ context, read, now }) {
    const open = from(await read.listInventories(context), (all) =>
      all
        .filter(
          (i) =>
            i.state === "open" &&
            now.getTime() - Date.parse(i.startedAt) > INVENTORY_DAYS * 86_400_000,
        )
        .map((i) => ({
          kind: "inventory_open" as const,
          id: i.id,
          level: 0,
          at: i.startedAt,
          siteId: i.siteId,
          name: i.name,
          link: `/sites/${i.siteId}/inventories/${i.id}`,
        })),
    );
    const missing = from(await read.missingRecords(context), (records) =>
      grouped(
        records,
        (r) => r.siteId,
        (r) => r.since,
      ).map((g) => ({
        kind: "records_missing" as const,
        id: g.key,
        level: levelOf(g.newest),
        at: g.newest,
        siteId: g.key,
        count: g.items.length,
        link: `/sites/${g.key}/inventories`,
      })),
    );
    if (open === undefined || missing === undefined) return undefined;
    return {
      facts: [...open.facts, ...missing.facts],
      ...(open.capped === true || missing.capped === true ? { capped: true } : {}),
    };
  },
};

const NAGPRA_LEVEL = { within_90_days: 0, within_30_days: 1, overdue: 2 } as const;

/** NAGPRA's due days: the day and what is due, never a title, a people or a request's words. */
const nagpra: NotificationSource = {
  kinds: ["nagpra_due"],
  may: (access) => holdsAnywhere(access, "nagpra.view"),
  async find({ context, read }) {
    return from(await read.listNagpraDocuments(context), ({ documents }) =>
      documents.flatMap((d) =>
        (
          [
            [d.kind, d.dueOn, d.reminder],
            ["notice", d.noticeDue, d.noticeReminder],
            ["request", d.requestDueOn, d.requestReminder],
          ] as const
        ).flatMap(([detail, on, reminder]) =>
          on === null || reminder === null
            ? []
            : [
                {
                  kind: "nagpra_due" as const,
                  id: `${d.id}:${detail}:${on}`,
                  level: NAGPRA_LEVEL[reminder],
                  at: reminder === "overdue" ? dayStart(on) : null,
                  on,
                  siteId: d.siteId,
                  detail: reminder === "overdue" ? `${detail}_late` : detail,
                  link: `/nagpra/documents/${d.id}`,
                },
              ],
        ),
      ),
    );
  },
};

/** What happened to the person's own work: the events kept for them, and their own changes and files. */
const ownWork: NotificationSource = {
  kinds: [
    "record_sent_back",
    "records_published",
    "changes_approved",
    "change_turned_down",
    "import_finished",
    "import_failed",
    "export_ready",
    "export_failed",
    "text_read",
    "text_not_read",
  ],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const org = who.organizationId;
      const access = await readAccess(tx, org, who.actor);
      if (!access.ok) return access;
      // The newest of each kind; `cutOn`: the day a kind's reading stopped at.
      const events = await recentNotificationEvents(tx, org, access.userId);
      const changes = await decidedChanges(tx, org, access.userId);
      const unread = await unreadTexts(tx, org, access.userId);
      // Bags are system managers' (bags.ts).
      const bags = access.value.systemManager ? await finishedBags(tx, org, access.userId) : [];
      const ids = new Set<string>();
      for (const e of [...events, ...changes, ...unread])
        if (e.recordId !== null) ids.add(e.recordId);
      const seen = await new RecordAccess(tx, org, access.value, "read").allowedAmongUnlocked(
        [...ids] as RecordId[],
        [],
      );
      const titles = await plainRecordTitles(tx, org, [...seen]);
      const visible = (recordId: string | null) =>
        recordId !== null && seen.has(recordId as RecordId);
      return {
        ok: true,
        value: {
          titles,
          bags,
          cutOn: new Map(
            [...new Set(events.map((e) => e.kind))].flatMap((kind) => {
              const ofKind = events.filter((e) => e.kind === kind);
              const oldest = ofKind.at(-1);
              return oldest === undefined || ofKind.length < MAX_NOTIFICATION_EVENTS
                ? []
                : [[kind, oldest.at.slice(0, 10)] as const];
            }),
          ),
          records: events.filter((e) => visible(e.recordId)),
          // An import names no record: its site, or the whole organization.
          imports: events.filter(
            (e) =>
              e.recordId === null &&
              (e.siteId === null
                ? access.value.systemManager
                : worksOnSite(access.value, e.siteId as SiteId)),
          ),
          changes: changes.filter((c) => visible(c.recordId)),
          unread: unread.filter((u) => visible(u.recordId)),
        },
      };
    });
    return from(found, ({ titles, bags, cutOn, records, imports, changes, unread }) => {
      const about = (r: { recordId: string | null; siteId: string | null; at: string }) => {
        const name = titles.get(r.recordId ?? "");
        return {
          level: levelOf(r.at),
          at: r.at,
          link: r.siteId === null ? "/" : `/sites/${r.siteId}/records/${r.recordId ?? ""}`,
          ...(r.siteId === null ? {} : { siteId: r.siteId }),
          ...(name === undefined ? {} : { name }),
        };
      };
      /** One line for each site and day, so a batch done at once is one line. */
      const daily = (
        kind: NotificationKind,
        items: readonly { recordId: string | null; siteId: string | null; at: string }[],
      ): NotificationFact[] =>
        grouped(
          items,
          (i) => `${i.siteId ?? "none"}:${i.at.slice(0, 10)}`,
          (i) => i.at,
        ).map((g) => {
          const [first] = g.items;
          const only = new Set(g.items.map((i) => i.recordId)).size === 1;
          return {
            kind,
            id: g.key,
            count: g.items.length,
            // The day the reading stopped at may have had more (S-1995).
            ...(cutOn.has(kind) && first?.at.slice(0, 10) === cutOn.get(kind)
              ? { more: true }
              : {}),
            ...(only && first !== undefined
              ? about(first)
              : {
                  link: first?.siteId == null ? "/" : `/sites/${first.siteId}`,
                  ...(first?.siteId == null ? {} : { siteId: first.siteId }),
                }),
            level: levelOf(g.newest),
            at: g.newest,
          };
        });
      const sentBack = new Map<string, NotificationFact>();
      for (const e of records) {
        // Sent again, or published since: nothing is left to do. Newest first.
        if (e.kind !== "record_sent_back" || e.recordState !== "draft") continue;
        const id = e.recordId ?? "";
        if (!sentBack.has(id)) sentBack.set(id, { kind: "record_sent_back", id, ...about(e) });
      }
      const [newestUnread] = unread;
      return [
        ...sentBack.values(),
        ...daily(
          "records_published",
          records.filter((e) => e.kind === "records_published"),
        ),
        ...daily(
          "text_read",
          records.filter((e) => e.kind === "text_read"),
        ),
        ...daily(
          "changes_approved",
          changes.filter((c) => c.state === "approved"),
        ),
        ...changes
          .filter((c) => c.state !== "approved")
          .map((c) => ({
            kind: "change_turned_down" as const,
            id: c.id,
            detail: c.state,
            ...about(c),
          })),
        ...imports.flatMap((e) =>
          e.kind === "import_finished" || e.kind === "import_failed"
            ? [
                {
                  kind: e.kind,
                  id: String(levelOf(e.at)),
                  level: levelOf(e.at),
                  at: e.at,
                  ...(e.siteId === null ? {} : { siteId: e.siteId }),
                  ...(e.detail === null ? {} : { detail: e.detail }),
                  ...(e.amount === null ? {} : { count: e.amount }),
                  link:
                    e.detail === "ead"
                      ? e.siteId === null
                        ? "/"
                        : `/sites/${e.siteId}/collections`
                      : `/settings/${e.detail ?? "omeka"}-import`,
                } as const,
              ]
            : [],
        ),
        ...bags.map((b) => ({
          kind: b.done ? ("export_ready" as const) : ("export_failed" as const),
          id: b.id,
          level: levelOf(b.at),
          at: b.at,
          link: "/settings/bags",
        })),
        ...(newestUnread === undefined
          ? []
          : [
              {
                kind: "text_not_read" as const,
                id: "all",
                ...about(newestUnread),
                count: unread.length,
              },
            ]),
      ];
    });
  },
};

/** Tickets (S-3310): what is new in the person's own, and the ones nobody has looked at. */
const tickets: NotificationSource = {
  kinds: ["tickets_new", "ticket_answered"],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const news = await ticketNews(tx, who.organizationId, access.userId);
      return {
        ok: true,
        value: { ...news, fresh: access.value.systemManager ? news.fresh : undefined },
      };
    });
    return from(found, ({ answered, fresh }) => [
      ...(fresh === undefined
        ? []
        : [
            {
              kind: "tickets_new" as const,
              id: "all",
              level: levelOf(fresh.newest),
              at: fresh.newest,
              count: fresh.count,
              link: "/tickets",
            },
          ]),
      ...answered.map((t) => ({
        kind: "ticket_answered" as const,
        id: String(t.number),
        level: t.seq,
        at: t.at,
        name: t.title,
        link: `/tickets/${String(t.number)}`,
      })),
    ]);
  },
};

/** Sites whose managers ask for them to be deleted (S-3350): system managers answer. */
const siteDeletions: NotificationSource = {
  kinds: ["site_deletions_asked"],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      if (!access.value.systemManager) return { ok: true, value: undefined };
      const { siteDeletionsAsked } = await import("@oculus/db/on-demand");
      return { ok: true, value: await siteDeletionsAsked(tx, who.organizationId) };
    });
    return from(found, (asked) =>
      asked === undefined
        ? []
        : [
            {
              kind: "site_deletions_asked" as const,
              id: "all",
              level: levelOf(asked.newest),
              at: asked.newest,
              count: asked.count,
              link: "/manage-sites",
            },
          ],
    );
  },
};

/** What a system manager looks after, for the whole install. */
const system: NotificationSource = {
  kinds: [
    "backup_failed",
    "files_newly_failed",
    "files_failed_check",
    "problems_open",
    "setup_unfinished",
  ],
  may: (access) => access.systemManager,
  async find({ context, run, now, mailAvailable }) {
    const found = await run("notifications", context, async (tx, who) => {
      const org = who.organizationId;
      const access = await readAccess(tx, org, who.actor);
      if (!access.ok) return access;
      if (!access.value.systemManager) return notPermitted();
      const settings = await readBackupSettings(tx);
      const runs = await listBackupRuns(tx, 20);
      return {
        ok: true,
        value: {
          backup: backupTrouble(settings, runs, now),
          failing: await failingContents(tx, org),
          unseen: await unseenFixityFailures(tx, org),
          problems: await openProblems(tx),
          setup: await organizationSetupUnfinished(tx, org),
        },
      };
    });
    return from(found, ({ backup, failing, unseen, problems, setup }) => {
      const checked = failing
        .map((f) => f.checkedAt)
        .sort()
        .at(-1);
      const facts: NotificationFact[] = [];
      if (backup !== undefined) facts.push(backup);
      // Urgent, over every screen, until a system manager says they have
      // looked (S-596); then only in the bell, while it is still true.
      if (unseen.newest !== null) {
        facts.push({
          kind: "files_newly_failed",
          id: "all",
          level: levelOf(unseen.newest),
          at: unseen.newest,
          count: unseen.count,
          ...(mailAvailable === false ? { detail: "no_email" } : {}),
          link: "/settings/fixity",
        });
      } else if (checked !== undefined) {
        facts.push({
          kind: "files_failed_check",
          id: "all",
          level: levelOf(checked),
          at: checked,
          count: failing.length,
          link: "/settings/fixity",
        });
      }
      if (problems !== undefined) {
        facts.push({
          kind: "problems_open",
          id: "all",
          level: levelOf(problems.newest),
          at: problems.newest,
          count: problems.count,
          link: "/settings/problems",
        });
      }
      if (setup) {
        facts.push({
          kind: "setup_unfinished",
          id: "all",
          level: 0,
          at: null,
          link: "/settings/setup",
        });
      }
      return facts;
    });
  },
};

/** `none` outranks any number of files with one copy, so losing the last good one is told again. */
const NO_COPY_LEVEL = 1_000_000_000;

/**
 * Stored files short of good copies, trouble with off-site storage and
 * formats at risk (S-847), counted as the storage health screen does. A
 * single copy is only short where another place is set for one.
 */
const storedFiles: NotificationSource = {
  kinds: ["files_short_copies", "offsite_trouble", "formats_at_risk"],
  may: (access) => access.systemManager,
  async find({ context, run, secondLocation }) {
    const second = (await secondLocation?.()) ?? false;
    const found = await run("notifications", context, async (tx, who) => {
      const org = who.organizationId;
      const access = await readAccess(tx, org, who.actor);
      if (!access.ok) return access;
      if (!access.value.systemManager) return notPermitted();
      return {
        ok: true,
        value: {
          files: await storageAlerts(tx, org, second),
          offsite: (await readOffsiteSettings(tx, org)).enabled
            ? await readOffsiteState(tx, org)
            : undefined,
        },
      };
    });
    return from(found, ({ files, offsite }) => {
      const facts: NotificationFact[] = [];
      const none = files.noGoodCopy > 0;
      const short = none ? files.noGoodCopy : files.oneCopy;
      if ((second || offsite !== undefined) && short > 0) {
        facts.push({
          kind: "files_short_copies",
          id: "all",
          level: none ? NO_COPY_LEVEL + short : short,
          at: null,
          count: short,
          ...(none ? { detail: "none" } : {}),
          link: "/settings/storage-health",
        });
      }
      if (offsite !== undefined && offsite.problem !== null) {
        facts.push({
          kind: "offsite_trouble",
          id: "all",
          level: levelOf(offsite.problemSince ?? ""),
          at: offsite.problemSince,
          link: "/settings/offsite",
        });
      }
      if (files.atRisk > 0) {
        facts.push({
          kind: "formats_at_risk",
          id: "all",
          level: files.atRisk,
          at: null,
          count: files.atRisk,
          link: "/settings/preservation",
        });
      }
      return facts;
    });
  },
};

/** A due backup this late, with no run for it, never ran. */
const BACKUP_LATE_MS = 2 * 3_600_000;

/** The last backup failed, or the one due didn't run; nothing once a good one has finished. */
export function backupTrouble(
  settings: SavedBackupSettings,
  runs: readonly BackupRun[],
  now: Date,
): NotificationFact | undefined {
  const fact = (detail: string, at: Date): NotificationFact => ({
    kind: "backup_failed",
    id: "last",
    level: at.getTime(),
    at: at.toISOString(),
    detail,
    link: "/settings/backups",
  });
  // Newest first.
  const last = runs.find((r) => r.outcome !== undefined);
  if (last?.outcome === "failed" || last?.outcome === "interrupted") {
    return fact("failed", last.finishedAt ?? last.startedAt);
  }
  if (!settings.enabled) return undefined;
  const due = lastScheduledAt(settings, now);
  if (due === undefined || now.getTime() - due.getTime() < BACKUP_LATE_MS) return undefined;
  // A time before the schedule was saved was never due (0301).
  if (due <= settings.changedAt) return undefined;
  return runs.some((r) => r.startedAt >= due) ? undefined : fact("missed", due);
}

const sync: NotificationSource = {
  kinds: ["sync_trouble"],
  may: (access) => access.systemManager,
  async find({ context, read }) {
    return from(await read.listSyncLinks(context), (links) =>
      links
        .filter((l) => l.conflicts > 0 || (l.enabled && l.lastOutcome === "failed"))
        .map((l) => ({
          kind: "sync_trouble" as const,
          id: l.id,
          // Worse with every conflict more; the newest run says nothing new.
          level: l.conflicts + (l.lastOutcome === "failed" ? 1 : 0),
          at: l.lastRunAt,
          name: l.name,
          count: l.conflicts,
          detail: l.conflicts > 0 ? "conflicts" : "failed",
          link: "/settings/sync-conflicts",
        })),
    );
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

/** How far ahead a loan's last day is told, as the loans due screen first shows. */
export const LOAN_SOON_DAYS = 14;

/**
 * Loans whose last day is near (S-472, S-474), lent or borrowed, for those
 * who may see them; overdue ones are `loan_overdue`'s. One per loan, worse
 * in its last three days.
 */
const loansSoon: NotificationSource = {
  kinds: ["loan_due_soon"],
  may: (access) => holdsAnywhere(access, "records.view"),
  async find({ context, read, today }) {
    return from(await read.loansDue(context, LOAN_SOON_DAYS), (due) =>
      due
        .filter((loan) => !loan.overdue && loan.owed > 0)
        .map((loan) => ({
          kind: "loan_due_soon" as const,
          id: `${loan.loanId}:${loan.endOn}`,
          level: daysPast(loan.endOn, today) >= -3 ? 1 : 0,
          at: null,
          on: loan.endOn,
          name: loan.number,
          detail: loan.direction,
          link: `/loans/${loan.loanId}`,
        })),
    );
  },
};

/** Rights and permissions about to end or ended (S-629), by site, for those who may change them. */
const rights: NotificationSource = {
  kinds: ["rights_ending"],
  may: (access) => holdsAnywhere(access, "records.edit"),
  async find({ context, read }) {
    return from(await read.listRightsRecords(context, { due: true }), (list) =>
      grouped(
        list.rights.filter((r) => r.mayEdit && r.endsOn !== null),
        (r) => r.siteId,
        // Told again once one has ended, not only when another nears its end (S-1997).
        (r) => turnedOn(r.endsOn ?? "", r.state === "expired", r.remindDays),
      ).map((g) => ({
        kind: "rights_ending" as const,
        id: g.key,
        level: levelOf(dayStart(g.newest)),
        at: null,
        siteId: g.key,
        count: g.items.length,
        ...(g.items.some((r) => r.state === "expired") ? { detail: "late" } : {}),
        link: `/sites/${g.key}/rights`,
      })),
    );
  },
};

/**
 * When the newest of `items` was written down, as a level (S-1996): a second
 * one of the same day, or one whose own day is long past, is still new.
 */
const newestWritten = (
  items: readonly { readonly id: string }[],
  written: ReadonlyMap<string, string>,
): number => Math.max(0, ...items.map((i) => levelOf(written.get(i.id) ?? "")));

/** Requests for copies waiting for an answer (S-630), for those who may decide them at the site. */
const copyRequests: NotificationSource = {
  kinds: ["copy_requests"],
  may: (access) => access.systemManager || holdsAnywhere(access, "records.publish"),
  async find({ context, read, run }) {
    const list = await read.listReproductionRequests(context);
    if (!list.ok) return from(list, () => []);
    const asked = list.value.requests.filter((r) => r.status === "asked");
    if (asked.length === 0) return NOTHING;
    // Deciding is for who may publish the site's whole catalog, as its screen says.
    const deciding = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const a = access.value;
      const sites = [...new Set(asked.map((r) => r.siteId))].filter(
        (site) =>
          a.systemManager ||
          (holdsForWholeCatalog(a, "records.edit", site as SiteId) &&
            holdsForWholeCatalog(a, "records.publish", site as SiteId)),
      );
      const here = new Set(sites);
      const theirs = asked.filter((r) => here.has(r.siteId));
      const written = await firstWrittenDown(
        tx,
        who.organizationId,
        "reproduction_requests",
        theirs.map((r) => r.id),
      );
      return { ok: true, value: { theirs, written } };
    });
    return from(deciding, ({ theirs, written }) =>
      grouped(
        theirs,
        (r) => r.siteId,
        (r) => r.askedOn,
      ).map((g) => ({
        kind: "copy_requests" as const,
        id: g.key,
        level: newestWritten(g.items, written),
        at: dayStart(g.newest),
        siteId: g.key,
        count: g.items.length,
        link: `/sites/${g.key}/copy-requests`,
      })),
    );
  },
};

/** Incidents of damage or loss still open (S-628), by site, for those who may record them. */
const incidents: NotificationSource = {
  kinds: ["incidents_open"],
  may: (access) => holdsAnywhere(access, "records.edit"),
  async find({ context, read, run }) {
    const list = await read.listIncidents(context);
    if (!list.ok) return from(list, () => []);
    const open = list.value.incidents.filter((i) => i.status === "open");
    if (open.length === 0) return NOTHING;
    const editing = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const a = access.value;
      const theirs = open.filter(
        ({ siteId }) =>
          a.systemManager || holdsForWholeCatalog(a, "records.edit", siteId as SiteId),
      );
      const written = await firstWrittenDown(
        tx,
        who.organizationId,
        "incidents",
        theirs.map((i) => i.id),
      );
      return { ok: true, value: { theirs, written } };
    });
    return from(editing, ({ theirs, written }) =>
      grouped(
        theirs,
        (i) => i.siteId,
        (i) => i.happenedOn,
      ).map((g) => ({
        kind: "incidents_open" as const,
        id: g.key,
        level: newestWritten(g.items, written),
        at: dayStart(g.newest),
        siteId: g.key,
        count: g.items.length,
        link: `/sites/${g.key}/incidents`,
      })),
    );
  },
};

/**
 * A conservator's replies to a shared report (T-176c) waiting for staff,
 * by the record or container the report is about, for those who may take
 * them in: the same rule as accepting one (records.edit on the record's
 * site's whole catalog; a container's, records.edit anywhere).
 */
interface ReplyTargets {
  /** There are more than were read. */
  readonly full: boolean;
  readonly waiting: readonly WaitingReportReplies[];
  /** The home site of each record whose replies the person may take in. */
  readonly places: ReadonlyMap<string, string>;
  readonly titles: ReadonlyMap<string, string>;
}

const reportReplies: NotificationSource = {
  kinds: ["report_replies"],
  may: (access) => holdsAnywhere(access, "records.edit"),
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const org = who.organizationId;
      const access = await readAccess(tx, org, who.actor);
      if (!access.ok) return access;
      const a = access.value;
      const waiting = await waitingReportReplies(tx, org);
      if (waiting.length === 0) {
        const none: ReplyTargets = {
          full: false,
          waiting,
          places: new Map(),
          titles: new Map(),
        };
        return { ok: true, value: none };
      }
      const recordIds = waiting.flatMap((t) => (t.recordId === null ? [] : [t.recordId]));
      const places = new Map<string, string>();
      for (const [recordId, place] of await readRecordSites(tx, org, recordIds)) {
        const siteId = place.siteId;
        if (siteId === null) continue;
        if (a.systemManager || holdsForWholeCatalog(a, "records.edit", siteId as SiteId)) {
          places.set(recordId, siteId);
        }
      }
      const mayContainers = a.systemManager || holdsAnywhere(a, "records.edit");
      const found: ReplyTargets = {
        full: waiting.length >= MAX_WAITING_REPLY_TARGETS,
        waiting: waiting.filter((t) =>
          t.recordId === null ? mayContainers : places.has(t.recordId),
        ),
        places,
        titles: await plainRecordTitles(tx, org, [...places.keys()]),
      };
      return { ok: true, value: found };
    });
    return from(found, ({ full, waiting, places, titles }) => ({
      ...(full ? { capped: true } : {}),
      facts: waiting.map((t) => {
        const siteId = t.recordId === null ? undefined : places.get(t.recordId);
        const name = t.recordId === null ? undefined : titles.get(t.recordId);
        return {
          kind: "report_replies" as const,
          id: t.recordId ?? `location:${t.locationId ?? ""}`,
          level: levelOf(t.newest),
          at: t.newest,
          count: t.count,
          ...(siteId === undefined ? {} : { siteId }),
          ...(name === undefined ? {} : { name }),
          link:
            t.recordId === null
              ? `/storage/locations/${t.locationId ?? ""}`
              : `/sites/${siteId ?? ""}/records/${t.recordId}`,
        };
      }),
    }));
  },
};

/**
 * Exhibits sent for review, for those who publish them, and those sent back,
 * for whoever was given them to edit (T-207f).
 */
const exhibitReviews: NotificationSource = {
  kinds: ["exhibits_to_review", "exhibit_sent_back"],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const access = await readExhibitAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const org = who.organizationId;
      const managed = await sitesWith(tx, org, access.value, "site.settings");
      const sites = managed === "all" ? await organizationSiteIds(tx, org) : managed;
      const mine = (access.value.exhibits ?? []).map((e) => e.exhibitId);
      const limit = MAX_PER_SOURCE + 1;
      return {
        ok: true,
        value: {
          sent:
            sites.length === 0
              ? []
              : await exhibitsInReview(tx, org, "sent", { sites: sites as SiteId[] }, limit),
          back:
            mine.length === 0
              ? []
              : await exhibitsInReview(tx, org, "returned", { exhibits: mine }, limit),
        },
      };
    });
    const fact =
      (kind: NotificationKind) =>
      (e: WaitingExhibit): NotificationFact => ({
        kind,
        id: e.exhibitId,
        level: levelOf(e.at),
        at: e.at,
        siteId: e.siteId,
        name: e.name,
        link: `/sites/${e.siteId}/design/exhibits/${e.exhibitId}/publish`,
      });
    return from(found, ({ sent, back }) => [
      ...sent.map(fact("exhibits_to_review")),
      ...back.map(fact("exhibit_sent_back")),
    ]);
  },
};

/**
 * Items a published exhibit still names that visitors no longer see
 * (T-207i), for those who edit the site's exhibits, and for whoever was
 * given that exhibit to edit (S-1090): one notice an exhibit, which leaves once they are taken out of it or are public again.
 */
const exhibitItems: NotificationSource = {
  kinds: ["exhibit_items_gone"],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const org = who.organizationId;
      const access = await readExhibitAccess(tx, org, who.actor);
      if (!access.ok) return access;
      const sites = await sitesWith(tx, org, access.value, "site.settings");
      const managed = await goneExhibitItems(tx, org, sites);
      // Those on a site they manage are among these already.
      const mine = (access.value.exhibits ?? []).filter(
        (e) => sites !== "all" && !sites.includes(e.siteId),
      );
      const given = await goneExhibitItems(
        tx,
        org,
        [...new Set(mine.map((e) => e.siteId))],
        mine.map((e) => e.exhibitId),
      );
      const full = Math.max(managed.length, given.length) >= MAX_GONE_ITEMS;
      return { ok: true, value: { gone: [...managed, ...given], full } };
    });
    return from(found, ({ gone, full }) => ({
      facts: grouped(
        gone,
        (g) => g.exhibitId,
        (g) => g.at,
      ).flatMap(({ key, items, newest }) =>
        items.slice(0, 1).map(({ siteId, exhibitName }) => ({
          kind: "exhibit_items_gone" as const,
          id: key,
          level: levelOf(newest),
          at: newest,
          siteId,
          name: exhibitName,
          count: new Set(items.map((i) => i.recordId)).size,
          link: `/sites/${siteId}/design/exhibits/${key}/overview`,
        })),
      ),
      ...(full ? { capped: true } : {}),
    }));
  },
};

/**
 * What became of a date set to publish on (T-207m), for those who publish
 * the site: that it was published, that it couldn't be, or that its draft
 * was changed since, so it won't be.
 */
const publishDates: NotificationSource = {
  kinds: ["published_on_date", "not_published_on_date"],
  async find({ context, run }) {
    const found = await run("notifications", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const org = who.organizationId;
      const managed = await sitesWith(tx, org, access.value, "site.settings");
      const sites = managed === "all" ? await organizationSiteIds(tx, org) : managed;
      const news = await publishDateNews(tx, org, sites as SiteId[], {
        days: NOTIFICATION_DAYS,
        limit: MAX_PER_SOURCE + 1,
      });
      return { ok: true, value: news };
    });
    return from(found, (news) =>
      news.map(({ id, siteId, exhibitId, name, at, what }) => ({
        kind: what === "published" ? "published_on_date" : "not_published_on_date",
        id,
        level: levelOf(at),
        at,
        siteId,
        name,
        detail: `${exhibitId === undefined ? "site" : "exhibit"}_${what}`,
        link:
          exhibitId === undefined
            ? `/sites/${siteId}/design`
            : `/sites/${siteId}/design/exhibits/${exhibitId}/publish`,
      })),
    );
  },
};

export const NOTIFICATION_SOURCES: readonly NotificationSource[] = Object.freeze([
  reviewQueue,
  proposals,
  submissions,
  itemMessages,
  siteLists,
  loans,
  care,
  storage,
  policies,
  inventories,
  memberships,
  nagpra,
  tickets,
  siteDeletions,
  ownWork,
  system,
  storedFiles,
  sync,
  loansSoon,
  rights,
  copyRequests,
  incidents,
  reportReplies,
  exhibitReviews,
  exhibitItems,
  publishDates,
]);
