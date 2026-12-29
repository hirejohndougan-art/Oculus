/**
 * Uses of the collection through the service (S-616, D-649; core:
 * `@oculus/core/collection-use`, T-169a, D-485; db: collection-uses.ts).
 * Loaded on first use.
 *
 * **Where.** A use belongs to the working site: research visits, group
 * visits, photography and filming, handling for events and reproduction
 * requests are booked by the site whose collection is used.
 *
 * **Who.** Reading a site's uses (the list, the calendar, the yearly counts)
 * needs `records.view` for the site's whole catalog; recording and changing
 * one needs `records.edit` there; system managers may do everything. A site
 * the person doesn't work on answers like a missing one. Each person or
 * group named must be an agent record (T-138), and each object an object,
 * archival unit or digital asset, of the organization that the person may
 * view; one they can't is refused like a missing one, by its place in the
 * list. Contact details stay on the agent records (staff-only there).
 *
 * **A research request becomes a booked visit** (`bookVisitFromRequest`)
 * in one step: a public submission of the research request kind (T-088h),
 * read by those who manage the site (`site.settings`, as Public submissions
 * are, D-173) and who may record uses there. Staff name the day and the
 * person's agent record; the summary is made from what they asked. A request
 * becomes one use at most (looked for under the request's row lock), and a
 * new request is marked read.
 *
 * **NAGPRA** (S-614, D-713). An object marked possibly NAGPRA-related, or a
 * scan of one, is refused without a consent in force on the use's day that
 * allows it: `photography` for photography, filming and copies, `research`
 * for every other kind. Asked when an object is named, and again of all of
 * them when the use is booked or done or its day or kind changes.
 *
 * Uses are changed (each change checked against the version the screen
 * read) but never deleted: a use that didn't happen is cancelled, so the
 * yearly counts for grant reports (T-143) never lose one. STAFF ONLY.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  issue,
  newRecordId,
  permits,
  type Access,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  MAX_USE_OBJECTS,
  MAX_USE_PEOPLE,
  USE_KINDS,
  USE_STATUSES,
  calendarOf,
  checkUse,
  isDay,
  requestSummary,
  visitFromRequest,
  yearlyCounts,
  type CalendarDay,
  type CollectionUse,
  type UseKind,
  type UseStatus,
  type YearlyCount,
} from "@oculus/core/collection-use";
import { readRecordPlaces, readSubmission, setSubmissionStatus, type Queryable } from "@oculus/db";
import {
  insertCollectionUse,
  listCollectionUses,
  readCollectionUse,
  readDoneCollectionUses,
  recordTitles,
  updateCollectionUse,
  useOfRequest,
  type CollectionUseFields,
  type StoredCollectionUse,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, RecordAccess, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import { nagpraUseRefusal } from "./nagpra-consent.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A use as staff see it. */
export interface CollectionUseView {
  readonly use: CollectionUse;
  readonly siteId: string;
  readonly version: number;
  /** The titles of the people and objects named that this person may see now, by ID. */
  readonly titles: Readonly<Record<string, string>>;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly changedBy: string;
  readonly changedAt: string;
}

export interface CollectionUseList {
  readonly uses: readonly CollectionUseView[];
  /** The month's uses by day, cancelled ones left out (core's `calendarOf`), when a month was asked for. */
  readonly calendar?: readonly CalendarDay[];
  /** More uses fell in the range than one listing reads. */
  readonly more: boolean;
  /** Whether this person may record and change uses here. */
  readonly mayEdit: boolean;
}

export interface CollectionUseOperations {
  /** The working site's uses in a month (`{ month: "YYYY-MM" }`) or a range (`{ from, to }`). */
  listCollectionUses(context: unknown, query: unknown): Promise<ServiceResult<CollectionUseList>>;
  /** One of the working site's uses. */
  readCollectionUse(context: unknown, useId: unknown): Promise<ServiceResult<CollectionUseView>>;
  /** Records a new use at the working site. */
  addCollectionUse(context: unknown, input: unknown): Promise<ServiceResult<CollectionUseView>>;
  /** Changes a use, if it is still at `expectedVersion`. */
  changeCollectionUse(
    context: unknown,
    useId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<CollectionUseView>>;
  /** Turns a research request (a public submission) into a booked visit. */
  bookVisitFromRequest(context: unknown, input: unknown): Promise<ServiceResult<CollectionUseView>>;
  /** The use a request became, if any (`{ useId: null }` when none). */
  useOfRequest(
    context: unknown,
    submissionId: unknown,
  ): Promise<ServiceResult<{ useId: string | null }>>;
  /** The working site's finished uses counted per year and kind, for grant reports. */
  collectionUseCounts(context: unknown): Promise<ServiceResult<readonly YearlyCount[]>>;
}

const INPUT_KEYS = [
  "kind",
  "status",
  "date",
  "summary",
  "peopleIds",
  "objectIds",
  "visitors",
  "rulesAccepted",
];
const REQUEST_KEYS = ["submissionId", "date", "personId", "objectIds"];
const OBJECT_KINDS = new Set(["object", "archival_unit", "digital_asset"]);
/** `recordTitles` reads no more in one call, and leaves the rest out without a word. */
const TITLES_AT_ONCE = 2_000;
/** The kinds of use that make pictures or copies (S-614). */
const IMAGE_KINDS = new Set<string>(["photography-filming", "reproduction-request"]);

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const SITE_REQUIRED = (): ServiceRefusal =>
  refusal(
    ["context", "siteId"],
    "site_required",
    "Uses of the collection are of one site: name the working site.",
  );
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["context", "siteId"], "unknown_site", "There is no such site.");
const UNKNOWN_USE = (): ServiceRefusal =>
  refusal(["useId"], "unknown_use", "There is no such use of the collection here.");
const UNKNOWN_REQUEST = (): ServiceRefusal =>
  refusal(["submissionId"], "unknown_request", "There is no such research request here.");
const STALE = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed this use since you opened it: open it again.",
  );

function mayRead(access: Access, site: SiteId): boolean {
  return access.systemManager || holdsForWholeCatalog(access, "records.view", site);
}

function mayEdit(access: Access, site: SiteId): boolean {
  return access.systemManager || holdsForWholeCatalog(access, "records.edit", site);
}

/** The first and last day of a month `YYYY-MM`, or undefined. */
function monthRange(month: unknown): { from: string; to: string } | undefined {
  if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) return undefined;
  const from = `${month}-01`;
  if (!isDay(from)) return undefined;
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** A list of record IDs, without repeats, or undefined when it isn't one. */
function idList(value: unknown): RecordId[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: RecordId[] = [];
  for (const v of value) {
    if (typeof v !== "string" || !isRecordId(v)) return undefined;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

function useOf(stored: StoredCollectionUse): CollectionUse {
  return Object.freeze({
    id: stored.id,
    kind: stored.kind as UseKind,
    status: stored.status as UseStatus,
    date: stored.date,
    summary: stored.summary,
    peopleIds: stored.peopleIds,
    objectIds: stored.objectIds,
    visitors: stored.visitors,
    rulesAccepted: stored.rulesAccepted,
    ...(stored.fromRequestId === null ? {} : { fromRequestId: stored.fromRequestId }),
  });
}

export function collectionUseOperations(run: SiteRunner): CollectionUseOperations {
  /** The working site and the person's access, if they may read its uses. */
  async function here(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string; siteId: SiteId | null },
    need: "read" | "edit",
  ): Promise<
    | { ok: true; site: SiteId; access: Access; userId: string; checker: RecordAccess }
    | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (who.siteId === null) return SITE_REQUIRED();
    const checker = new RecordAccess(
      tx,
      who.organizationId,
      access.value,
      need === "read" ? "read" : "write",
    );
    if (!(await checker.worksOn(who.siteId))) return UNKNOWN_SITE();
    if (!mayRead(access.value, who.siteId)) return UNKNOWN_SITE();
    if (need === "edit" && !mayEdit(access.value, who.siteId)) return NOT_PERMITTED();
    return { ok: true, site: who.siteId, access: access.value, userId: access.userId, checker };
  }

  /**
   * Refusals for people and objects that aren't records of the right kind
   * this person may see. Those the use named already (`before`) stay as they
   * are: a visit is still done or cancelled after one of its records was
   * deleted or put out of the person's sight (S-2030).
   */
  async function checkLinks(
    tx: Queryable,
    org: OrganizationId,
    checker: RecordAccess,
    peopleIds: readonly RecordId[],
    objectIds: readonly RecordId[],
    before: StoredCollectionUse | undefined,
  ): Promise<ServiceRefusal | undefined> {
    const people = peopleIds.map((id) => before?.peopleIds.includes(id) === true);
    const objects = objectIds.map((id) => before?.objectIds.includes(id) === true);
    const named = [
      ...peopleIds.filter((_, i) => people[i] !== true),
      ...objectIds.filter((_, i) => objects[i] !== true),
    ];
    if (named.length === 0) return undefined;
    // All of them at once, never one question for each (S-2031).
    const seen = await checker.allowedAmongUnlocked(named, []);
    const places = await readRecordPlaces(tx, org, [...seen]);
    const issues = [];
    for (const [i, id] of peopleIds.entries()) {
      if (people[i] !== true && places.get(id)?.kind !== "agent") {
        issues.push(
          issue(["peopleIds", i], "unknown_record", "There is no such person or group here."),
        );
      }
    }
    for (const [i, id] of objectIds.entries()) {
      if (objects[i] !== true && !OBJECT_KINDS.has(places.get(id)?.kind ?? "")) {
        issues.push(issue(["objectIds", i], "unknown_record", "There is no such object here."));
      }
    }
    return issues.length === 0 ? undefined : { ok: false, issues };
  }

  /** Views of stored uses, with the titles of what this person may see. */
  async function views(
    tx: Queryable,
    org: OrganizationId,
    checker: RecordAccess,
    stored: readonly StoredCollectionUse[],
  ): Promise<CollectionUseView[]> {
    const ids = new Set<RecordId>();
    for (const s of stored) {
      for (const id of [...s.peopleIds, ...s.objectIds]) {
        if (isRecordId(id)) ids.add(id);
      }
    }
    // One question for the whole list: a month's uses may name thousands of records (S-2031).
    const visible = await checker.allowedAmongUnlocked([...ids], []);
    const named = [...visible];
    const titles = new Map<string, string>();
    for (let i = 0; i < named.length; i += TITLES_AT_ONCE) {
      const some = await recordTitles(tx, org, named.slice(i, i + TITLES_AT_ONCE));
      for (const [id, title] of some) titles.set(id, title);
    }
    return stored.map((s) => {
      const own: Record<string, string> = {};
      for (const id of [...s.peopleIds, ...s.objectIds]) {
        const title = titles.get(id);
        if (title !== undefined) own[id] = title;
      }
      return Object.freeze({
        use: useOf(s),
        siteId: s.siteId,
        version: s.version,
        titles: Object.freeze(own),
        recordedBy: s.recordedBy,
        recordedAt: s.recordedAt,
        changedBy: s.changedBy,
        changedAt: s.changedAt,
      });
    });
  }

  /** A refusal when an object newly used needs a NAGPRA consent it doesn't have (S-614). */
  async function consentRefusal(
    tx: Queryable,
    org: OrganizationId,
    next: CollectionUseFields,
    before: StoredCollectionUse | undefined,
  ): Promise<ServiceRefusal | undefined> {
    if (next.status === "cancelled") return undefined;
    // The same use on the same day, no further along: only what it newly names.
    const same =
      before?.kind === next.kind && before.date === next.date && before.status === next.status;
    const had = new Set(same ? before.objectIds : []);
    return nagpraUseRefusal(
      tx,
      org,
      IMAGE_KINDS.has(next.kind) ? "photography" : "research",
      next.date,
      next.objectIds.flatMap((id, i) => (had.has(id) ? [] : [{ id, path: ["objectIds", i] }])),
    );
  }

  /** Core's and the service's checks of an input; the fields to store, or why not. */
  async function fieldsOf(
    tx: Queryable,
    org: OrganizationId,
    checker: RecordAccess,
    id: string,
    input: unknown,
    before?: StoredCollectionUse,
  ): Promise<{ ok: true; value: CollectionUseFields } | ServiceRefusal> {
    if (!hasOnly(input, INPUT_KEYS)) {
      return refusal(["use"], "invalid_request", `A use is given as ${INPUT_KEYS.join(", ")}.`);
    }
    const peopleIds = idList(own(input, "peopleIds") ?? []);
    if (peopleIds === undefined) {
      return refusal(["peopleIds"], "invalid_ids", "The people are a list of record IDs.");
    }
    const objectIds = idList(own(input, "objectIds") ?? []);
    if (objectIds === undefined) {
      return refusal(["objectIds"], "invalid_ids", "The objects are a list of record IDs.");
    }
    if (peopleIds.length > MAX_USE_PEOPLE || objectIds.length > MAX_USE_OBJECTS) {
      return refusal(["use"], "too_many_records", "Too many people or objects in one use.");
    }
    const kind = own(input, "kind");
    const status = own(input, "status") ?? "booked";
    const date = own(input, "date");
    const summary = own(input, "summary");
    const visitors = own(input, "visitors") ?? 1;
    const rulesAccepted = own(input, "rulesAccepted") ?? false;
    if (
      typeof kind !== "string" ||
      !(USE_KINDS as readonly string[]).includes(kind) ||
      typeof status !== "string" ||
      !(USE_STATUSES as readonly string[]).includes(status)
    ) {
      return refusal(["kind"], "invalid_kind", "Choose one of the kinds and statuses offered.");
    }
    if (
      typeof date !== "string" ||
      typeof summary !== "string" ||
      typeof visitors !== "number" ||
      typeof rulesAccepted !== "boolean"
    ) {
      return refusal(
        ["use"],
        "invalid_request",
        "A use needs a day, a summary, a number of people and whether the rules were accepted.",
      );
    }
    const use: CollectionUse = {
      id,
      kind: kind as UseKind,
      status: status as UseStatus,
      date,
      summary: summary.normalize("NFC").trim(),
      peopleIds,
      objectIds,
      visitors,
      rulesAccepted,
    };
    const problems = checkUse(use);
    // Control characters other than line breaks are refused (as every staff text).
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u0009\u000b-\u001f\u007f]/u.test(use.summary)) {
      problems.push("The summary holds characters that can't be shown.");
    }
    if (problems.length > 0) {
      return { ok: false, issues: problems.map((p) => issue(["use"], "invalid_use", p)) };
    }
    const links = await checkLinks(tx, org, checker, peopleIds, objectIds, before);
    if (links !== undefined) return links;
    const value: CollectionUseFields = Object.freeze({
      kind: use.kind,
      status: use.status,
      date: use.date,
      summary: use.summary,
      peopleIds,
      objectIds,
      visitors: use.visitors,
      rulesAccepted: use.rulesAccepted === true,
    });
    return (await consentRefusal(tx, org, value, before)) ?? { ok: true, value };
  }

  async function oneView(
    tx: Queryable,
    org: OrganizationId,
    checker: RecordAccess,
    stored: StoredCollectionUse,
  ): Promise<CollectionUseView> {
    const [view] = await views(tx, org, checker, [stored]);
    if (view === undefined) throw new Error("A use doesn't read back.");
    return view;
  }

  return {
    listCollectionUses(context, query) {
      return run("listCollectionUses", context, async (tx, who) => {
        const h = await here(tx, who, "read");
        if (!h.ok) return h;
        if (!hasOnly(query ?? {}, ["month", "from", "to"])) {
          return refusal(["query"], "invalid_query", "Ask for a month, or a range from and to.");
        }
        const month = own(query ?? {}, "month");
        let range = month === undefined ? undefined : monthRange(month);
        if (month === undefined) {
          const from = own(query ?? {}, "from");
          const to = own(query ?? {}, "to");
          if (typeof from === "string" && typeof to === "string" && isDay(from) && isDay(to)) {
            range = from <= to ? { from, to } : undefined;
          }
        }
        if (range === undefined) {
          return refusal(
            ["query"],
            "invalid_query",
            "Ask for a month (YYYY-MM), or real days from and to, from first.",
          );
        }
        const read = await listCollectionUses(tx, who.organizationId, h.site, range);
        const list = await views(tx, who.organizationId, h.checker, read.uses);
        return {
          ok: true,
          value: Object.freeze({
            uses: Object.freeze(list),
            ...(typeof month === "string"
              ? {
                  calendar: calendarOf(
                    list.map((v) => v.use),
                    month,
                  ),
                }
              : {}),
            more: read.more,
            mayEdit: mayEdit(h.access, h.site),
          }),
        };
      });
    },

    readCollectionUse(context, useId) {
      return run("readCollectionUse", context, async (tx, who) => {
        const h = await here(tx, who, "read");
        if (!h.ok) return h;
        if (typeof useId !== "string" || !isRecordId(useId)) return UNKNOWN_USE();
        const stored = await readCollectionUse(tx, who.organizationId, h.site, useId);
        if (stored === undefined) return UNKNOWN_USE();
        return { ok: true, value: await oneView(tx, who.organizationId, h.checker, stored) };
      });
    },

    addCollectionUse(context, input) {
      return run("addCollectionUse", context, async (tx, who) => {
        const h = await here(tx, who, "edit");
        if (!h.ok) return h;
        const id = newRecordId();
        const fields = await fieldsOf(tx, who.organizationId, h.checker, id, input);
        if (!fields.ok) return fields;
        const stored = await insertCollectionUse(
          tx,
          { ...fields.value, id, organizationId: who.organizationId, siteId: h.site },
          h.userId,
        );
        return { ok: true, value: await oneView(tx, who.organizationId, h.checker, stored) };
      });
    },

    changeCollectionUse(context, useId, input, expectedVersion) {
      return run("changeCollectionUse", context, async (tx, who) => {
        const h = await here(tx, who, "edit");
        if (!h.ok) return h;
        if (typeof useId !== "string" || !isRecordId(useId)) return UNKNOWN_USE();
        if (
          typeof expectedVersion !== "number" ||
          !Number.isSafeInteger(expectedVersion) ||
          expectedVersion < 1
        ) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Say which version of the use you changed.",
          );
        }
        const before = await readCollectionUse(tx, who.organizationId, h.site, useId);
        if (before === undefined) return UNKNOWN_USE();
        const fields = await fieldsOf(tx, who.organizationId, h.checker, useId, input, before);
        if (!fields.ok) return fields;
        const stored = await updateCollectionUse(
          tx,
          who.organizationId,
          h.site,
          useId,
          expectedVersion,
          fields.value,
          h.userId,
        );
        if (stored === undefined) return STALE();
        return { ok: true, value: await oneView(tx, who.organizationId, h.checker, stored) };
      });
    },

    bookVisitFromRequest(context, input) {
      return run("bookVisitFromRequest", context, async (tx, who) => {
        const h = await here(tx, who, "edit");
        if (!h.ok) return h;
        // Requests are read by those who manage the site (D-173).
        if (!permits(h.access, "site.settings", { on: "site", siteId: h.site })) {
          return UNKNOWN_REQUEST();
        }
        if (!hasOnly(input, REQUEST_KEYS)) {
          return refusal(
            ["request"],
            "invalid_request",
            `A visit from a request is given as ${REQUEST_KEYS.join(", ")}.`,
          );
        }
        const submissionId = own(input, "submissionId");
        if (typeof submissionId !== "string" || !isRecordId(submissionId)) {
          return UNKNOWN_REQUEST();
        }
        const submission = await readSubmission(tx, who.organizationId, h.site, submissionId, {
          lock: true,
        });
        if (submission?.kind !== "research_request") return UNKNOWN_REQUEST();
        if ((await useOfRequest(tx, who.organizationId, submissionId)) !== undefined) {
          return refusal(
            ["submissionId"],
            "already_booked",
            "This request is already a visit: open it in Use of collections.",
          );
        }
        const personId = own(input, "personId");
        if (typeof personId !== "string" || !isRecordId(personId)) {
          return refusal(
            ["personId"],
            "unknown_record",
            "Choose the person's record (in Authorities).",
          );
        }
        const objectIds = idList(own(input, "objectIds") ?? []);
        if (objectIds === undefined) {
          return refusal(["objectIds"], "invalid_ids", "The objects are a list of record IDs.");
        }
        const date = own(input, "date");
        const answers =
          typeof submission.answers === "object" && submission.answers !== null
            ? (submission.answers as Record<string, unknown>)
            : {};
        const text = (key: string) => {
          const v = answers[key];
          return typeof v === "string" ? v : undefined;
        };
        const summary = requestSummary({
          topic: text("topic"),
          details: text("details"),
          records: text("records"),
        });
        const visit = visitFromRequest({
          id: submissionId,
          summary: summary === "" ? "Research visit" : summary,
          personId,
          objectIds,
          date: typeof date === "string" ? date : "",
        });
        const id = newRecordId();
        const fields = await fieldsOf(tx, who.organizationId, h.checker, id, {
          kind: visit.kind,
          status: visit.status,
          date: visit.date,
          summary: visit.summary,
          peopleIds: visit.peopleIds,
          objectIds: visit.objectIds,
          visitors: visit.visitors,
          rulesAccepted: false,
        });
        if (!fields.ok) {
          // The person's record is the one named in the request's own words.
          return {
            ok: false,
            issues: fields.issues.map((i) =>
              i.path[0] === "peopleIds" ? { ...i, path: ["personId"] } : i,
            ),
          };
        }
        const stored = await insertCollectionUse(
          tx,
          {
            ...fields.value,
            id,
            organizationId: who.organizationId,
            siteId: h.site,
            fromRequestId: submissionId,
          },
          h.userId,
        );
        if (submission.status === "new") {
          await setSubmissionStatus(
            tx,
            who.organizationId,
            h.site,
            submissionId,
            "read",
            h.userId as never,
          );
        }
        return { ok: true, value: await oneView(tx, who.organizationId, h.checker, stored) };
      });
    },

    useOfRequest(context, submissionId) {
      return run("useOfRequest", context, async (tx, who) => {
        const h = await here(tx, who, "read");
        if (!h.ok) return h;
        if (!permits(h.access, "site.settings", { on: "site", siteId: h.site })) {
          return UNKNOWN_REQUEST();
        }
        if (typeof submissionId !== "string" || !isRecordId(submissionId)) {
          return UNKNOWN_REQUEST();
        }
        const submission = await readSubmission(tx, who.organizationId, h.site, submissionId);
        if (submission === undefined) return UNKNOWN_REQUEST();
        const useId = await useOfRequest(tx, who.organizationId, submissionId);
        return { ok: true, value: Object.freeze({ useId: useId ?? null }) };
      });
    },

    collectionUseCounts(context) {
      return run("collectionUseCounts", context, async (tx, who) => {
        const h = await here(tx, who, "read");
        if (!h.ok) return h;
        const done = await readDoneCollectionUses(tx, who.organizationId, h.site);
        const uses: CollectionUse[] = done.map((d) => ({
          id: d.id,
          kind: d.kind as UseKind,
          status: "done",
          date: d.date,
          summary: "",
          peopleIds: [],
          objectIds: d.objectIds,
          visitors: d.visitors,
        }));
        return { ok: true, value: Object.freeze(yearlyCounts(uses)) };
      });
    },
  };
}
