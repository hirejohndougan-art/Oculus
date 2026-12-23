/**
 * The use of collections log through the service (S-616 on T-169a, D-649 on
 * D-485; core: `@oculus/core/collection-use`; db:
 * `@oculus/db/collection-uses`).
 *
 * **Who.** A use belongs to a site. Who looked at what is as private as the
 * reading room's register, so reading a use takes `researchers.view` and
 * changing one `researchers.edit`, each held for the whole catalog of its
 * site; system managers may do everything; Claude, at any level, nothing
 * (D-344). A use out of the person's sites, another organization's and a
 * missing one answer alike (`unknown_use`).
 *
 * **People and objects** are links: authority records of people, families
 * and organizations, people in the reading room's register, and records of
 * the collection. The person sees only those they may see where they live
 * (`records.view` on a record's home site, `researchers.view` on a
 * researcher's); the rest are only counted (`hiddenPeople`,
 * `hiddenObjects`), and a change keeps them. Contact details are never here.
 *
 * **A visit from a request** (`bookVisitFromRequest`): a research request a
 * visitor sent (T-088h) becomes a booked visit in one step, by someone who
 * may read the site's submissions and change its researchers: the visitor is
 * chosen from the register or added to it from what they sent, the visit is
 * booked, and the submission archived. A request makes one visit.
 *
 * **Yearly counts** (`collectionUseYears`): finished uses by year and kind,
 * for a grant report, without names.
 *
 * Who took part is forgotten after the organization's period for
 * reading-room names (D-364): db's `forgetOldUseNames`.
 *
 * STAFF ONLY: nothing here reaches public output or exports.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  isSiteId,
  issue,
  newRecordId,
  permits,
  validateFormAnswers,
  type Access,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  MAX_USE_OBJECTS,
  MAX_USE_PEOPLE,
  MAX_USE_SUMMARY,
  USE_KINDS,
  USE_STATUSES,
  isDay,
  useProblems,
  visitFromRequest,
  type CollectionUse,
  type UseKind,
  type UseStatus,
} from "@oculus/core/collection-use";
import { newResearcherId, validateResearcher, type Researcher } from "@oculus/core/researchers";
import {
  readAssistantCap,
  readSubmission,
  setSubmissionStatus,
  siteOfOrganization,
  sql,
  type Queryable,
} from "@oculus/db";
import {
  deleteUse,
  insertUse,
  insertUseEvent,
  listUseEvents,
  listUses,
  readUse,
  updateUse,
  useOfSubmission,
  useYears,
  type StoredUse,
  type StoredUseEvent,
  type UseLinks,
  type UseYearRow,
} from "@oculus/db/collection-uses";
import { insertResearcher, insertResearcherEvent } from "@oculus/db/researchers";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { organizationToday } from "./nagpra.js";
import { researcherSites } from "./researchers.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The most uses one reply lists. */
export const MAX_USES_LISTED = 100;
/** The most a month's calendar lists. */
export const MAX_USES_IN_MONTH = 1000;
/** The most years counted at once. */
export const MAX_USE_YEARS = 50;
const MAX_EVENTS_LISTED = 500;

/** The fields a use is given in; its site only when it is made. */
export const USE_INPUT_KEYS = [
  "kind",
  "status",
  "date",
  "startsAt",
  "endsAt",
  "place",
  "summary",
  "outcome",
  "visitors",
  "rulesAccepted",
  "peopleIds",
  "researcherIds",
  "objectIds",
] as const;

export interface UsePerson {
  /** `record`: an authority record; `researcher`: in the reading room's register. */
  readonly from: "record" | "researcher";
  readonly id: string;
  readonly name: string;
}

export interface CollectionUseView extends Omit<
  StoredUse,
  "peopleIds" | "researcherIds" | "objectIds" | "submissionId"
> {
  readonly people: readonly UsePerson[];
  /** How many more took part whom the person may not see. */
  readonly hiddenPeople: number;
  readonly objects: readonly { readonly recordId: string; readonly title: string }[];
  /** How many more records it names that the person may not see. */
  readonly hiddenObjects: number;
  /** Whether it was booked from a research request a visitor sent. */
  readonly fromRequest: boolean;
}

export interface CollectionUseDetail {
  readonly use: CollectionUseView;
  /** Its changes, oldest first (no names but the staff member's ID). */
  readonly history: readonly StoredUseEvent[];
  /** Whether the person may change it. */
  readonly canChange: boolean;
}

export interface CollectionUseOperations {
  /**
   * The uses on the sites the person may see, the latest day first; `siteId`,
   * `kind`, `status`, `from` and `to` (days, included) narrow it; `next` is
   * where to go on from, given back as `before`.
   */
  collectionUses(
    context: unknown,
    filter: {
      readonly siteId?: unknown;
      readonly kind?: unknown;
      readonly status?: unknown;
      readonly from?: unknown;
      readonly to?: unknown;
      readonly before?: unknown;
    },
  ): Promise<
    ServiceResult<{
      readonly uses: readonly CollectionUseView[];
      readonly next: { readonly date: string; readonly id: string } | null;
    }>
  >;
  /** A month (`YYYY-MM`) of one site's uses, earliest day first, cancelled ones left out. */
  collectionUseMonth(
    context: unknown,
    query: { readonly siteId: unknown; readonly month: unknown },
  ): Promise<
    ServiceResult<{ readonly uses: readonly CollectionUseView[]; readonly more: boolean }>
  >;
  collectionUse(context: unknown, useId: unknown): Promise<ServiceResult<CollectionUseDetail>>;
  /** `{ siteId, …USE_INPUT_KEYS }`. */
  addCollectionUse(context: unknown, input: unknown): Promise<ServiceResult<CollectionUseDetail>>;
  /** The whole use again (its site stays); people and objects out of sight are kept. */
  updateCollectionUse(
    context: unknown,
    useId: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<CollectionUseDetail>>;
  /** Deletes a use entered by mistake; its log stays. */
  deleteCollectionUse(context: unknown, useId: unknown): Promise<ServiceResult<null>>;
  /**
   * `{ date, startsAt?, researcherId? | addResearcher: true, objectIds? }`:
   * a visitor's research request becomes a booked visit, and is archived.
   */
  bookVisitFromRequest(
    context: unknown,
    siteId: unknown,
    submissionId: unknown,
    input: unknown,
  ): Promise<ServiceResult<CollectionUseDetail>>;
  /**
   * Finished uses counted by year and kind (`kind` null: the whole year) from
   * `from` to `to`, on one site or every site the person may see.
   */
  collectionUseYears(
    context: unknown,
    query: { readonly siteId?: unknown; readonly from: unknown; readonly to: unknown },
  ): Promise<ServiceResult<{ readonly years: readonly UseYearRow[] }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_USE = (): ServiceRefusal =>
  refusal(["useId"], "unknown_use", "There is no such use here.");
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(
    ["siteId"],
    "unknown_site",
    "There is no such site here, or you can't see its reading room.",
  );
const UNKNOWN_SUBMISSION = (): ServiceRefusal =>
  refusal(["submissionId"], "unknown_submission", "There is no such submission here.");
const VERSION_CONFLICT = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "Someone changed this use since you opened it. Load it again.",
  );

type Sites = "all" | ReadonlySet<string>;
const reaches = (sites: Sites, siteId: string): boolean => sites === "all" || sites.has(siteId);

/** A list of IDs given, without repeats; undefined when it isn't one. */
function idList(value: unknown, most: number): string[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > most * 2) return undefined;
  const ids: string[] = [];
  for (const id of value as unknown[]) {
    if (!isRecordId(id)) return undefined;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** A use as given, its types checked; what it says is core's to check. */
function readInput(id: string, input: unknown): { ok: true; use: CollectionUse } | ServiceRefusal {
  if (!hasOnly(input, USE_INPUT_KEYS)) {
    return refusal(["use"], "invalid_request", `A use is given as ${USE_INPUT_KEYS.join(", ")}.`);
  }
  const text: Record<string, string | undefined> = {};
  for (const key of [
    "kind",
    "status",
    "date",
    "startsAt",
    "endsAt",
    "place",
    "summary",
    "outcome",
  ]) {
    const value = own(input, key);
    if (value !== undefined && typeof value !== "string") {
      return refusal([key], "invalid_text", `${key} is text.`);
    }
    text[key] = value?.trim();
  }
  const visitors = own(input, "visitors") ?? 1;
  if (typeof visitors !== "number") {
    return refusal(["visitors"], "invalid_number", "visitors is a whole number.");
  }
  const rules = own(input, "rulesAccepted") ?? false;
  if (typeof rules !== "boolean") {
    return refusal(["rulesAccepted"], "invalid_yes_no", "rulesAccepted is yes or no.");
  }
  const lists: Record<string, string[]> = {};
  for (const [key, most] of [
    ["peopleIds", MAX_USE_PEOPLE],
    ["researcherIds", MAX_USE_PEOPLE],
    ["objectIds", MAX_USE_OBJECTS],
  ] as const) {
    const ids = idList(own(input, key), most);
    if (ids === undefined) return refusal([key], "invalid_ids", `${key} is a list of IDs.`);
    lists[key] = ids;
  }
  const some = (key: string): Record<string, string> =>
    text[key] === undefined || text[key] === "" ? {} : { [key]: text[key] };
  return {
    ok: true,
    use: {
      id,
      kind: (text.kind ?? "") as UseKind,
      status: (text.status ?? "") as UseStatus,
      date: text.date ?? "",
      summary: text.summary ?? "",
      peopleIds: lists.peopleIds ?? [],
      researcherIds: lists.researcherIds ?? [],
      objectIds: lists.objectIds ?? [],
      visitors,
      rulesAccepted: rules,
      ...some("startsAt"),
      ...some("endsAt"),
      ...some("place"),
      ...some("outcome"),
    },
  };
}

const fieldsOf = (use: CollectionUse) => ({
  kind: use.kind,
  status: use.status,
  date: use.date,
  startsAt: use.startsAt ?? null,
  endsAt: use.endsAt ?? null,
  place: use.place ?? "",
  summary: use.summary,
  outcome: use.outcome ?? "",
  visitors: use.visitors,
  rulesAccepted: use.rulesAccepted === true,
});

/** What of some uses' links the person may see, by ID. */
interface Seen {
  /** Records: their title and whether they are an authority of a person or group. */
  readonly records: ReadonlyMap<string, { readonly title: string; readonly kind: string }>;
  readonly researchers: ReadonlyMap<string, Researcher>;
}

export function collectionUseOperations(run: Runner): CollectionUseOperations {
  interface Who {
    readonly org: OrganizationId;
    readonly userId: UserId;
    readonly access: Access;
    readonly view: Sites;
    readonly edit: Sites;
  }

  async function accessFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; who: Who } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if ((await readAssistantCap(tx, who.organizationId, access.userId)) !== undefined) {
      return NOT_PERMITTED();
    }
    return {
      ok: true,
      who: {
        org: who.organizationId,
        userId: access.userId,
        access: access.value,
        view: researcherSites(access.value, "researchers.view"),
        edit: researcherSites(access.value, "researchers.edit"),
      },
    };
  }

  /**
   * The linked records and researchers the person may see. `lock` keeps them
   * from being deleted before the change that names them is made.
   */
  async function seen(tx: Queryable, who: Who, links: UseLinks[], lock = false): Promise<Seen> {
    const recordIds = [...new Set(links.flatMap((l) => [...l.peopleIds, ...l.objectIds]))];
    const researcherIds = [...new Set(links.flatMap((l) => l.researcherIds))];
    const records = new Map<string, { title: string; kind: string }>();
    const researchers = new Map<string, Researcher>();
    const held = lock ? sql`ORDER BY id FOR KEY SHARE` : sql``;
    if (recordIds.length > 0) {
      const rows = await tx.rows<{
        id: string;
        site_id: string | null;
        title: string;
        kind: string;
      }>(sql`
        SELECT id::text AS id, site_id::text AS site_id, title, kind FROM public.records
        WHERE organization_id = ${who.org}::uuid AND id = ANY (${recordIds}::uuid[]) ${held}`);
      for (const r of rows) {
        const may =
          who.access.systemManager ||
          (r.site_id !== null &&
            holdsForWholeCatalog(who.access, "records.view", r.site_id as SiteId));
        if (may) records.set(r.id, { title: r.title, kind: r.kind });
      }
    }
    if (researcherIds.length > 0) {
      const rows = await tx.rows<{ id: string; site_id: string; definition: unknown }>(sql`
        SELECT id::text AS id, site_id::text AS site_id, definition FROM public.researchers
        WHERE organization_id = ${who.org}::uuid AND id = ANY (${researcherIds}::uuid[]) ${held}`);
      for (const r of rows) {
        const valid = validateResearcher(r.definition);
        if (reaches(who.view, r.site_id) && valid.ok) researchers.set(r.id, valid.value);
      }
    }
    return { records, researchers };
  }

  function shown(stored: StoredUse, s: Seen): CollectionUseView {
    const { peopleIds, researcherIds, objectIds, submissionId, ...rest } = stored;
    const people: UsePerson[] = [];
    for (const id of peopleIds) {
      const record = s.records.get(id);
      if (record !== undefined) people.push({ from: "record", id, name: record.title });
    }
    for (const id of researcherIds) {
      const researcher = s.researchers.get(id);
      if (researcher !== undefined) people.push({ from: "researcher", id, name: researcher.name });
    }
    people.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const objects = objectIds.flatMap((id) => {
      const record = s.records.get(id);
      return record === undefined ? [] : [{ recordId: id, title: record.title }];
    });
    return Object.freeze({
      ...rest,
      people: Object.freeze(people),
      hiddenPeople: peopleIds.length + researcherIds.length - people.length,
      objects: Object.freeze(objects),
      hiddenObjects: objectIds.length - objects.length,
      fromRequest: submissionId !== null,
    });
  }

  async function views(tx: Queryable, who: Who, rows: readonly StoredUse[]) {
    const s = await seen(tx, who, [...rows]);
    return Object.freeze(rows.map((r) => shown(r, s)));
  }

  async function detail(tx: Queryable, who: Who, stored: StoredUse): Promise<CollectionUseDetail> {
    const [use] = await views(tx, who, [stored]);
    if (use === undefined) throw new Error("A saved use doesn't read back.");
    return Object.freeze({
      use,
      history: await listUseEvents(tx, who.org, stored.id, MAX_EVENTS_LISTED),
      canChange: reaches(who.edit, stored.siteId),
    });
  }

  /** The use if the person may see it (for `change`, change it: locked). */
  async function reachable(
    tx: Queryable,
    who: Who,
    useId: unknown,
    change = false,
  ): Promise<{ ok: true; stored: StoredUse } | ServiceRefusal> {
    if (!isRecordId(useId)) return UNKNOWN_USE();
    const peek = await readUse(tx, who.org, useId);
    if (peek === undefined || !reaches(who.view, peek.siteId)) return UNKNOWN_USE();
    if (!change) return { ok: true, stored: peek };
    if (!reaches(who.edit, peek.siteId)) return NOT_PERMITTED();
    const stored = await readUse(tx, who.org, useId, true);
    return stored === undefined ? UNKNOWN_USE() : { ok: true, stored };
  }

  /** The person's sites, or the one asked for if it is theirs to see. */
  async function sitesFor(
    tx: Queryable,
    who: Who,
    siteId: unknown,
  ): Promise<{ ok: true; sites: "all" | readonly string[] } | ServiceRefusal> {
    if (siteId === undefined) {
      if (who.view === "all") return { ok: true, sites: "all" };
      return who.view.size === 0 ? NOT_PERMITTED() : { ok: true, sites: [...who.view] };
    }
    if (
      !isSiteId(siteId) ||
      !reaches(who.view, siteId) ||
      !(await siteOfOrganization(tx, who.org, siteId))
    ) {
      return UNKNOWN_SITE();
    }
    return { ok: true, sites: [siteId] };
  }

  /** Each person and object named is one the person may see, and of the right kind. */
  function checkLinks(use: CollectionUse, s: Seen): ServiceRefusal | undefined {
    if (use.peopleIds.some((id) => !s.records.has(id))) {
      return refusal(["peopleIds"], "unknown_record", "One of the people isn't a record here.");
    }
    if (use.peopleIds.some((id) => s.records.get(id)?.kind !== "agent")) {
      return refusal(
        ["peopleIds"],
        "not_an_agent",
        "The people are records of a person, family or organization.",
      );
    }
    if ((use.researcherIds ?? []).some((id) => !s.researchers.has(id))) {
      return refusal(["researcherIds"], "not_in_register", "One of the researchers isn't here.");
    }
    if (use.objectIds.some((id) => !s.records.has(id))) {
      return refusal(["objectIds"], "unknown_record", "One of the objects isn't a record here.");
    }
    if (use.objectIds.some((id) => ["agent", "place"].includes(s.records.get(id)?.kind ?? ""))) {
      return refusal(["objectIds"], "not_an_object", "People and places aren't objects of a use.");
    }
    return undefined;
  }

  return {
    collectionUses(context, filter) {
      return run("collectionUses", context, async (tx, actor) => {
        const a = await accessFor(tx, actor);
        if (!a.ok) return a;
        const sites = await sitesFor(tx, a.who, filter.siteId);
        if (!sites.ok) return sites;
        const { kind, status, from, to, before } = filter;
        if (kind !== undefined && !(USE_KINDS as readonly unknown[]).includes(kind)) {
          return refusal(["kind"], "invalid_kind", `kind is one of ${USE_KINDS.join(", ")}.`);
        }
        if (status !== undefined && !(USE_STATUSES as readonly unknown[]).includes(status)) {
          return refusal(
            ["status"],
            "invalid_status",
            `status is one of ${USE_STATUSES.join(", ")}.`,
          );
        }
        for (const [key, day] of [
          ["from", from],
          ["to", to],
        ] as const) {
          if (day !== undefined && (typeof day !== "string" || !isDay(day))) {
            return refusal([key], "invalid_date", `${key} is a day, YYYY-MM-DD.`);
          }
        }
        const cursorDay = own(before, "date");
        const cursorId = own(before, "id");
        if (
          before !== undefined &&
          (typeof cursorDay !== "string" || !isDay(cursorDay) || !isRecordId(cursorId))
        ) {
          return refusal(["before"], "invalid_cursor", "before is what next gave.");
        }
        const rows = await listUses(
          tx,
          a.who.org,
          {
            sites: sites.sites,
            ...(kind === undefined ? {} : { kind: kind as UseKind }),
            ...(status === undefined ? {} : { status: status as UseStatus }),
            ...(from === undefined ? {} : { from: from as string }),
            ...(to === undefined ? {} : { to: to as string }),
            ...(before === undefined
              ? {}
              : { before: { date: cursorDay as string, id: cursorId as string } }),
          },
          MAX_USES_LISTED + 1,
        );
        const listed = rows.slice(0, MAX_USES_LISTED);
        const last = listed.at(-1);
        return {
          ok: true,
          value: Object.freeze({
            uses: await views(tx, a.who, listed),
            next:
              rows.length > MAX_USES_LISTED && last !== undefined
                ? Object.freeze({ date: last.date, id: last.id })
                : null,
          }),
        };
      });
    },

    collectionUseMonth(context, query) {
      return run("collectionUseMonth", context, async (tx, actor) => {
        const a = await accessFor(tx, actor);
        if (!a.ok) return a;
        if (query.siteId === undefined) return UNKNOWN_SITE();
        const sites = await sitesFor(tx, a.who, query.siteId);
        if (!sites.ok) return sites;
        const month = query.month;
        if (typeof month !== "string" || !isDay(`${month}-01`)) {
          return refusal(["month"], "invalid_month", "month is written YYYY-MM.");
        }
        const [year, number] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
        const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
        const rows = await listUses(
          tx,
          a.who.org,
          { sites: sites.sites, from: `${month}-01`, to: `${month}-${String(days)}` },
          MAX_USES_IN_MONTH + 1,
        );
        const kept = rows.slice(0, MAX_USES_IN_MONTH).filter((r) => r.status !== "cancelled");
        return {
          ok: true,
          value: Object.freeze({
            uses: await views(tx, a.who, kept.reverse()),
            more: rows.length > MAX_USES_IN_MONTH,
          }),
        };
      });
    },

    collectionUse(context, useId) {
      return run("collectionUse", context, async (tx, actor) => {
        const a = await accessFor(tx, actor);
        if (!a.ok) return a;
        const found = await reachable(tx, a.who, useId);
        if (!found.ok) return found;
        return { ok: true, value: await detail(tx, a.who, found.stored) };
      });
    },

    addCollectionUse(context, input) {
      return run("addCollectionUse", context, async (tx, actor) => {
        const a = await accessFor(tx, actor);
        if (!a.ok) return a;
        const { who } = a;
        if (who.edit !== "all" && who.edit.size === 0) return NOT_PERMITTED();
        if (!hasOnly(input, ["siteId", ...USE_INPUT_KEYS])) {
          return refusal(
            ["use"],
            "invalid_request",
            `A use is given as siteId, ${USE_INPUT_KEYS.join(", ")}.`,
          );
        }
        const { siteId, ...given } = input as Record<string, unknown>;
        if (
          !isSiteId(siteId) ||
          !reaches(who.edit, siteId) ||
          !(await siteOfOrganization(tx, who.org, siteId))
        ) {
          return UNKNOWN_SITE();
        }
        const id = newRecordId();
        const read = readInput(id, given);
        if (!read.ok) return read;
        const problems = useProblems(read.use, await organizationToday(tx, who.org));
        if (problems.length > 0) return { ok: false, issues: problems };
        const links = {
          peopleIds: read.use.peopleIds,
          researcherIds: read.use.researcherIds ?? [],
          objectIds: read.use.objectIds,
        };
        const bad = checkLinks(read.use, await seen(tx, who, [links], true));
        if (bad !== undefined) return bad;
        const stored = await insertUse(
          tx,
          {
            organizationId: who.org,
            id,
            siteId,
            submissionId: null,
            ...fieldsOf(read.use),
            ...links,
          },
          who.userId,
        );
        await insertUseEvent(tx, {
          organizationId: who.org,
          useId: id,
          siteId,
          action: "created",
          status: stored.status,
          actor: who.userId,
        });
        return { ok: true, value: await detail(tx, who, stored) };
      });
    },

    updateCollectionUse(context, useId, input, options) {
      return run("updateCollectionUse", context, async (tx, actor) => {
        const a = await accessFor(tx, actor);
        if (!a.ok) return a;
        const { who } = a;
        const expected = options.expectedVersion;
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 1) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Give the version you edited (a whole number) as expectedVersion.",
          );
        }
        const found = await reachable(tx, who, useId, true);
        if (!found.ok) return found;
        const { stored } = found;
        const read = readInput(stored.id, input);
        if (!read.ok) return read;
        const given = {
          peopleIds: read.use.peopleIds,
          researcherIds: read.use.researcherIds ?? [],
          objectIds: read.use.objectIds,
        };
        const s = await seen(tx, who, [stored, given], true);
        const bad = checkLinks(read.use, s);
        if (bad !== undefined) return bad;
        // What the person can't see stays: they were only told how many.
        const links = {
          peopleIds: [...given.peopleIds, ...stored.peopleIds.filter((id) => !s.records.has(id))],
          researcherIds: [
            ...given.researcherIds,
            ...stored.researcherIds.filter((id) => !s.researchers.has(id)),
          ],
          objectIds: [...given.objectIds, ...stored.objectIds.filter((id) => !s.records.has(id))],
        };
        // Who took part may be forgotten since (deleted on request, or past
        // the organization's period): the rest can still be put right.
        const nameless = stored.peopleIds.length + stored.researcherIds.length === 0;
        const problems = useProblems(
          { ...read.use, ...links },
          await organizationToday(tx, who.org),
        ).filter((p) => !(nameless && p.path[0] === "peopleIds" && p.code === "required"));
        if (problems.length > 0) return { ok: false, issues: problems };
        const saved = await updateUse(
          tx,
          who.org,
          stored.id,
          { ...fieldsOf(read.use), ...links },
          expected,
          who.userId,
        );
        if (saved === undefined) return VERSION_CONFLICT();
        await insertUseEvent(tx, {
          organizationId: who.org,
          useId: saved.id,
          siteId: saved.siteId,
          action: "changed",
          status: saved.status,
          actor: who.userId,
        });
        return { ok: true, value: await detail(tx, who, saved) };
      });
    },

    deleteCollectionUse(context, useId) {
      return run("deleteCollectionUse", context, async (tx, actor) => {
        const a = await accessFor(tx, actor);
        if (!a.ok) return a;
        const found = await reachable(tx, a.who, useId, true);
        if (!found.ok) return found;
        const { stored } = found;
        if (!(await deleteUse(tx, a.who.org, stored.id))) return UNKNOWN_USE();
        await insertUseEvent(tx, {
          organizationId: a.who.org,
          useId: stored.id,
          siteId: stored.siteId,
          action: "deleted",
          status: stored.status,
          actor: a.who.userId,
        });
        return { ok: true, value: null };
      });
    },

    bookVisitFromRequest(context, siteId, submissionId, input) {
      return run("bookVisitFromRequest", context, async (tx, actor) => {
        const a = await accessFor(tx, actor);
        if (!a.ok) return a;
        const { who } = a;
        // The submission first: read by the site's managers only (D-173).
        if (
          !isSiteId(siteId) ||
          !(await siteOfOrganization(tx, who.org, siteId)) ||
          !permits(who.access, "site.settings", { on: "site", siteId })
        ) {
          return UNKNOWN_SITE();
        }
        if (!reaches(who.edit, siteId)) return NOT_PERMITTED();
        if (!isRecordId(submissionId)) return UNKNOWN_SUBMISSION();
        const sent = await readSubmission(tx, who.org, siteId, submissionId, { lock: true });
        if (sent === undefined) return UNKNOWN_SUBMISSION();
        if (sent.kind !== "research_request") {
          return refusal(
            ["submissionId"],
            "not_a_research_request",
            "Only a research request becomes a visit.",
          );
        }
        const answers = validateFormAnswers("research_request", sent.answers);
        if (!answers.ok) {
          return refusal(
            ["submissionId"],
            "unreadable_submission",
            "This submission can't be read, so no visit is made from it.",
          );
        }
        if ((await useOfSubmission(tx, who.org, submissionId)) !== undefined) {
          return refusal(
            ["submissionId"],
            "already_booked",
            "A visit was already made from this request. Change that visit instead.",
          );
        }
        const keys = ["date", "startsAt", "researcherId", "addResearcher", "objectIds"];
        if (!hasOnly(input, keys)) {
          return refusal(["visit"], "invalid_request", `A visit is given as ${keys.join(", ")}.`);
        }
        const date = own(input, "date");
        const startsAt = own(input, "startsAt");
        const objectIds = idList(own(input, "objectIds"), MAX_USE_OBJECTS);
        if (typeof date !== "string") return refusal(["date"], "invalid_date", "Give the day.");
        if (startsAt !== undefined && typeof startsAt !== "string") {
          return refusal(["startsAt"], "invalid_time", "A time is written HH:MM.");
        }
        if (objectIds === undefined || objectIds.length > MAX_USE_OBJECTS) {
          return refusal(["objectIds"], "invalid_ids", "objectIds is a list of record IDs.");
        }
        const words: Readonly<Record<string, string>> = answers.value;
        // Who it is: one in the register, or the visitor added to it.
        let researcher: Researcher;
        const chosen = own(input, "researcherId");
        const add = own(input, "addResearcher");
        if ((chosen === undefined) === (add !== true)) {
          return refusal(
            ["researcherId"],
            "required",
            "Choose the researcher, or add the visitor as a new one: one of the two.",
          );
        }
        if (chosen !== undefined) {
          if (!isRecordId(chosen)) {
            return refusal(["researcherId"], "invalid_id", "researcherId is a researcher's ID.");
          }
          const s = await seen(
            tx,
            who,
            [{ peopleIds: [], researcherIds: [chosen], objectIds: [] }],
            true,
          );
          const known = s.researchers.get(chosen);
          if (known === undefined) {
            return refusal(
              ["researcherId"],
              "not_in_register",
              "There is no such researcher here.",
            );
          }
          researcher = known;
        } else {
          const checked = validateResearcher({
            id: newResearcherId(),
            organizationId: who.org,
            siteId,
            name: words.name,
            ...(words.email === undefined ? {} : { email: words.email }),
            ...(words.phone === undefined ? {} : { phone: words.phone }),
            ...(words.topic === undefined ? {} : { topic: words.topic }),
          });
          if (!checked.ok) return { ok: false, issues: checked.issues };
          researcher = checked.value;
        }
        const id = newRecordId();
        const asked = [words.topic, words.details, words.records]
          .filter((t) => t !== undefined && t !== "")
          .join("\n\n");
        const visit = visitFromRequest({
          id: submissionId,
          useId: id,
          summary:
            asked.length > MAX_USE_SUMMARY
              ? `${asked.slice(0, MAX_USE_SUMMARY - 1).replace(/[\ud800-\udbff]$/, "")}…`
              : asked,
          personId: researcher.id,
          researcher: true,
          objectIds,
          date,
          ...(startsAt === undefined || startsAt === "" ? {} : { startsAt }),
          rulesAccepted: researcher.rulesAgreedOn !== undefined,
        });
        const problems = useProblems(visit);
        if (problems.length > 0) return { ok: false, issues: problems };
        const links = { peopleIds: [], researcherIds: [researcher.id], objectIds };
        const s = await seen(tx, who, [{ ...links, researcherIds: [] }], true);
        const bad = checkLinks({ ...visit, researcherIds: [] }, s);
        if (bad !== undefined) return bad;
        if (chosen === undefined) {
          await insertResearcher(tx, researcher, who.userId);
          await insertResearcherEvent(tx, {
            organizationId: who.org,
            researcherId: researcher.id,
            siteId,
            kind: "created",
            actor: who.userId,
          });
        }
        const stored = await insertUse(
          tx,
          { organizationId: who.org, id, siteId, submissionId, ...fieldsOf(visit), ...links },
          who.userId,
        );
        await insertUseEvent(tx, {
          organizationId: who.org,
          useId: id,
          siteId,
          action: "created",
          status: stored.status,
          actor: who.userId,
        });
        await setSubmissionStatus(tx, who.org, siteId, submissionId, "archived", who.userId);
        return { ok: true, value: await detail(tx, who, stored) };
      });
    },

    collectionUseYears(context, query) {
      return run("collectionUseYears", context, async (tx, actor) => {
        const a = await accessFor(tx, actor);
        if (!a.ok) return a;
        const sites = await sitesFor(tx, a.who, query.siteId);
        if (!sites.ok) return sites;
        const { from, to } = query;
        if (
          typeof from !== "number" ||
          typeof to !== "number" ||
          !Number.isInteger(from) ||
          !Number.isInteger(to) ||
          from < 1000 ||
          to > 9999 ||
          to < from ||
          to - from >= MAX_USE_YEARS
        ) {
          return refusal(
            ["from"],
            "invalid_years",
            `from and to are years, at most ${String(MAX_USE_YEARS)} together.`,
          );
        }
        return {
          ok: true,
          value: Object.freeze({ years: await useYears(tx, a.who.org, sites.sites, from, to) }),
        };
      });
    },
  };
}
