/**
 * Damage and loss incidents through the service (S-628, D-673; core:
 * `@oculus/core/incidents`; db: incidents.ts). Loaded on first use.
 *
 * **Who.** An incident is one site's. It is read by people who may view the
 * site's whole catalog and recorded and changed by those who may edit it. An
 * object is added only by someone who may view it; one the reader can't see
 * is listed without its title. Out of reach answers like missing.
 *
 * **Who is told.** Whoever is listed, with the day they were; an incident
 * closes when all of them have been. The lenders of the objects on a loan in
 * are offered (`lenders`), only to people who may edit every record the loan
 * names, as a loan's lender is shown to no one else (D-196).
 *
 * **Condition reports** (`addIncidentReport`): an ordinary condition check of
 * the object (D-118), its reason `damage`, tied to the incident with its
 * pictures: digital assets the person may see.
 *
 * **Printed** (`incidentPdf`, `objectDescriptionPdf`): the whole incident,
 * and a description of one object under Object ID's headings for the police.
 * The pictures are given by the caller, who reads them as the same person.
 *
 * **The missing flag** (S-3210): saving an object as newly missing marks it
 * missing as its own page does, and saving it as anything else once it was
 * missing (recovered above all), or taking off the one whose mark this
 * incident made, marks it found. An object of a site the person may only
 * view is named here but keeps its own flag as it was.
 *
 * Every save is a version; nothing is deleted. STAFF ONLY.
 */
import {
  isRecordId,
  issue,
  newRecordId,
  permits,
  type Access,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import { careText, cutText } from "@oculus/core/care-tasks";
import {
  INCIDENT_KEYS,
  MAX_INCIDENT_PHOTOS,
  MAX_INCIDENT_TEXT,
  OBJECT_ID_FIELDS,
  OBJECT_ID_KEYS,
  OBJECT_ID_WORDS,
  checkIncident,
  checkObjectDescription,
  type Incident,
  type ObjectDescription,
} from "@oculus/core/incidents";
import { readRecordPlace, readSite, type Queryable } from "@oculus/db";
import {
  insertIncident,
  insertIncidentReport,
  listIncidents,
  readDescribedRecord,
  readIncidentReports,
  readIncidentVersions,
  readLoansInOf,
  readMissingRecords,
  readRecordSites,
  type StoredIncident,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, RecordAccess, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import {
  careRecordSite,
  mayEditSite,
  mayViewSite,
  organizationDay,
  readableSites,
  writeConditionCheck,
} from "./care-tasks.js";
import { visibleTitles } from "./date-reminders.js";
import type { OutlineBlock, OutlinePicture } from "./outline-pdf.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { firstFieldLine } from "./storage.js";

/** One incident in a list. */
export interface IncidentSummary {
  readonly id: string;
  readonly siteId: string;
  readonly kind: Incident["kind"];
  readonly status: Incident["status"];
  readonly summary: string;
  readonly happenedOn: string;
  readonly objects: number;
  /** Listed people not told yet. */
  readonly untold: number;
}

export interface IncidentPhoto {
  readonly id: string;
  readonly title: string;
}

/** A condition report made for an object of an incident. */
export interface IncidentReport {
  readonly recordId: string;
  readonly check: {
    readonly checkedOn: string;
    readonly checkedBy: string;
    readonly condition: string;
    readonly fitToMove?: boolean;
    readonly note?: string;
  };
  /** Its pictures this person may see. */
  readonly photos: readonly IncidentPhoto[];
}

export interface IncidentView {
  readonly id: string;
  readonly siteId: string;
  readonly incident: Incident;
  /** Pass it as `expectedVersion` with a change. */
  readonly version: number;
  readonly mayEdit: boolean;
  /** The titles of the objects this person may see, by record. */
  readonly titles: Readonly<Record<string, string>>;
  readonly reports: readonly IncidentReport[];
  /** Lenders whose objects are named and who aren't on the list yet. */
  readonly lenders: readonly {
    readonly loanId: string;
    readonly number: string;
    readonly lender: string;
  }[];
  /** When each version was saved and by whom, the newest first. */
  readonly history: readonly {
    readonly version: number;
    readonly savedBy: string;
    readonly savedAt: string;
  }[];
}

export type IncidentPictures = ReadonlyMap<string, OutlinePicture>;

export interface IncidentOperations {
  /** Incidents of every site the person may read, of `{ siteId }`, or naming `{ recordId }`. */
  listIncidents(
    context: unknown,
    query?: unknown,
  ): Promise<
    ServiceResult<{
      readonly incidents: readonly IncidentSummary[];
      /** Whether this person may record one at the site asked for. */
      readonly mayAdd: boolean;
    }>
  >;
  readIncident(context: unknown, incidentId: unknown): Promise<ServiceResult<IncidentView>>;
  /** Records an incident at a site. */
  addIncident(
    context: unknown,
    siteId: unknown,
    input: unknown,
  ): Promise<ServiceResult<IncidentView>>;
  /** Saves an incident's next version, if it is still at `expectedVersion`. */
  changeIncident(
    context: unknown,
    incidentId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<IncidentView>>;
  /**
   * Writes a condition report of one of its objects: `{ recordId, checkedOn,
   * checkedBy?, condition, fitToMove?, note?, photos? }`.
   */
  addIncidentReport(
    context: unknown,
    incidentId: unknown,
    input: unknown,
  ): Promise<ServiceResult<IncidentView>>;
  /** What a description of one of its objects for the police is first filled with. */
  objectDescription(
    context: unknown,
    incidentId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<{ readonly number: string; readonly fields: ObjectDescription }>>;
  /** That description as a PDF, with the pictures given, in the order asked. */
  objectDescriptionPdf(
    context: unknown,
    incidentId: unknown,
    recordId: unknown,
    input: unknown,
    pictures?: IncidentPictures,
  ): Promise<ServiceResult<Uint8Array>>;
  /** The whole incident as a PDF; `pictures` are its reports' photos, by record. */
  incidentPdf(
    context: unknown,
    incidentId: unknown,
    pictures?: IncidentPictures,
  ): Promise<ServiceResult<Uint8Array>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_INCIDENT = (): ServiceRefusal =>
  refusal(["incidentId"], "unknown_incident", "There is no such incident here.");
const NOT_ITS_OBJECT = (): ServiceRefusal =>
  refusal(["recordId"], "not_in_incident", "The incident doesn't name that object.");
const STALE = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed this incident since you opened it: open it again.",
  );

const REPORT_KEYS = [
  "recordId",
  "checkedOn",
  "checkedBy",
  "condition",
  "fitToMove",
  "note",
  "photos",
];

const KIND_WORDS = { damage: "Damage", loss: "Loss", theft: "Theft" } as const;
const OUTCOME_WORDS = {
  damaged: "Damaged",
  destroyed: "Destroyed",
  missing: "Missing",
  recovered: "Recovered",
  unharmed: "Unharmed",
} as const;
const CONDITION_WORDS: Readonly<Record<string, string>> = {
  good: "Good",
  fair: "Fair",
  needs_conservation: "Needs conservation",
};

export function incidentOperations(run: SiteRunner): IncidentOperations {
  /** An incident as stored now, read back through core. */
  function incidentOf(stored: StoredIncident): Incident | undefined {
    const valid = checkIncident(stored.definition as never, "2999-12-31");
    return valid.ok ? valid.value : undefined;
  }

  async function found(
    tx: Queryable,
    org: OrganizationId,
    actor: string,
    incidentId: unknown,
    need: "view" | "edit",
  ): Promise<
    | {
        ok: true;
        versions: readonly StoredIncident[];
        now: StoredIncident;
        incident: Incident;
        access: Access;
        userId: string;
      }
    | ServiceRefusal
  > {
    const access = await readAccess(tx, org, actor);
    if (!access.ok) return access;
    const versions =
      typeof incidentId === "string" ? await readIncidentVersions(tx, org, incidentId) : [];
    const now = versions[0];
    const incident = now === undefined ? undefined : incidentOf(now);
    if (now === undefined || incident === undefined || !mayViewSite(access.value, now.siteId)) {
      return UNKNOWN_INCIDENT();
    }
    if (need === "edit" && !mayEditSite(access.value, now.siteId)) return NOT_PERMITTED();
    return { ok: true, versions, now, incident, access: access.value, userId: access.userId };
  }

  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    incidentId: string,
  ): Promise<IncidentView> {
    const versions = await readIncidentVersions(tx, org, incidentId);
    const now = versions[0];
    const incident = now === undefined ? undefined : incidentOf(now);
    if (now === undefined || incident === undefined) {
      throw new Error("An incident doesn't read back.");
    }
    const rows = await readIncidentReports(tx, org, incidentId);
    const objectIds = incident.objects.map((o) => o.recordId);
    // All asked about at once: an incident may name hundreds (S-1974).
    const titles = Object.fromEntries(
      await visibleTitles(tx, org, access, [
        ...objectIds,
        ...rows.flatMap((r) => [r.recordId, ...r.photos]),
      ]),
    );
    const reports = rows.map((r) =>
      Object.freeze({
        recordId: r.recordId,
        check: r.check as IncidentReport["check"],
        photos: Object.freeze(
          r.photos.flatMap((id) => {
            const title = titles[id];
            return title === undefined ? [] : [Object.freeze({ id, title })];
          }),
        ),
      }),
    );
    const mayEdit = mayEditSite(access, now.siteId);
    const lenders: { loanId: string; number: string; lender: string }[] = [];
    if (mayEdit) {
      const listed = new Set(incident.told.map((p) => p.loanId));
      const loans = (await readLoansInOf(tx, org, objectIds)).filter((l) => !listed.has(l.loanId));
      const sites = await readRecordSites(tx, org, [...new Set(loans.flatMap((l) => l.recordIds))]);
      for (const loan of loans) {
        if (
          loan.recordIds.every((id) => {
            const at = sites.get(id);
            return at !== undefined && mayEditSite(access, at.siteId);
          })
        ) {
          lenders.push({ loanId: loan.loanId, number: loan.number, lender: loan.lender });
        }
      }
    }
    return Object.freeze({
      id: now.id,
      siteId: now.siteId,
      incident,
      version: now.version,
      mayEdit,
      titles: Object.freeze(titles),
      reports: Object.freeze(reports),
      lenders: Object.freeze(lenders),
      history: Object.freeze(
        versions.map(({ version, savedBy, savedAt }) =>
          Object.freeze({ version, savedBy, savedAt }),
        ),
      ),
    });
  }

  /** Checks an incident as sent; objects not in `before` must be ones the person may view. */
  async function checked(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    input: unknown,
    before: Incident | undefined,
  ): Promise<{ ok: true; value: Incident } | ServiceRefusal> {
    if (!hasOnly(input, INCIDENT_KEYS)) {
      return refusal(
        ["incident"],
        "invalid_request",
        `An incident is given as ${INCIDENT_KEYS.join(", ")}.`,
      );
    }
    const valid = checkIncident(
      input as Readonly<Record<string, unknown>>,
      await organizationDay(tx, org),
    );
    if (!valid.ok) return { ok: false, issues: valid.issues };
    const had = new Set(before?.objects.map((o) => o.recordId));
    const issues = [];
    for (const [i, o] of valid.value.objects.entries()) {
      if (had.has(o.recordId)) continue;
      const record = await careRecordSite(tx, org, access, o.recordId, "view");
      if (!record.ok) {
        issues.push(
          issue(
            ["objects", i, "recordId"],
            "unknown_object",
            "There is no such object or unit here.",
          ),
        );
      }
    }
    return issues.length > 0 ? { ok: false, issues } : { ok: true, value: valid.value };
  }

  /** Marks the objects this save says are missing, or no longer are (S-3210). */
  async function markObjects(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    userId: string,
    incidentId: string,
    before: Incident | undefined,
    after: Incident,
  ): Promise<void> {
    const was = new Map(before?.objects.map((o) => [o.recordId, o.outcome]));
    const is = new Map(after.objects.map((o) => [o.recordId, o.outcome]));
    const changed = [...new Set([...was.keys(), ...is.keys()])].filter((id) => {
      const [then, now] = [was.get(id), is.get(id)];
      return then !== now && (then === "missing" || now === "missing" || now === "recovered");
    });
    if (changed.length === 0) return;
    const flags = new Map(
      (await readMissingRecords(tx, org, "all", { recordIds: changed })).map((f) => [
        f.recordId,
        f,
      ]),
    );
    const marks = [];
    for (const recordId of changed) {
      const missing = is.get(recordId) === "missing";
      const flag = flags.get(recordId);
      // Said already; or taken off the incident, and something else says it is missing.
      if (missing === (flag !== undefined)) continue;
      if (!is.has(recordId) && flag?.incidentId !== incidentId) continue;
      if (!(await careRecordSite(tx, org, access, recordId, "edit")).ok) continue;
      marks.push({ recordId, missing, note: null, incidentId });
    }
    if (marks.length === 0) return;
    const { writeMissingMarks } = await import("./inventories.js");
    await writeMissingMarks(tx, org, userId, marks);
  }

  /** The object of an incident a person may view, or why not. */
  async function objectFor(
    tx: Queryable,
    org: OrganizationId,
    actor: string,
    incidentId: unknown,
    recordId: unknown,
  ): Promise<
    | {
        ok: true;
        record: { title: string; number: string; fields: unknown };
        incident: Incident;
        siteId: string;
      }
    | ServiceRefusal
  > {
    const at = await found(tx, org, actor, incidentId, "view");
    if (!at.ok) return at;
    if (!at.incident.objects.some((o) => o.recordId === recordId)) return NOT_ITS_OBJECT();
    const site = await careRecordSite(tx, org, at.access, recordId, "view");
    if (!site.ok) return NOT_ITS_OBJECT();
    const record = await readDescribedRecord(tx, org, site.recordId);
    if (record === undefined) return NOT_ITS_OBJECT();
    return { ok: true, record, incident: at.incident, siteId: at.now.siteId };
  }

  return {
    listIncidents(context, query) {
      return run("listIncidents", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const q = query ?? {};
        const siteId = own(q, "siteId");
        const recordId = own(q, "recordId");
        if (!hasOnly(q, ["siteId", "recordId"])) {
          return refusal(["query"], "invalid_query", "Ask by siteId or recordId.");
        }
        let sites = await readableSites(tx, org, access.value);
        let mayAdd = false;
        if (siteId !== undefined) {
          if (
            !isRecordId(siteId) ||
            !mayViewSite(access.value, siteId) ||
            (await readSite(tx, org, siteId as unknown as SiteId)) === undefined
          ) {
            return refusal(["siteId"], "unknown_site", "There is no such site.");
          }
          sites = [siteId];
          mayAdd = mayEditSite(access.value, siteId);
        }
        if (recordId !== undefined) {
          const record = await careRecordSite(tx, org, access.value, recordId, "view");
          if (!record.ok) return record;
        }
        if (sites !== "all" && sites.length === 0) return NOT_PERMITTED();
        const list = await listIncidents(tx, org, {
          sites,
          ...(typeof recordId === "string" ? { recordId } : {}),
        });
        const incidents = list.flatMap((stored) => {
          const i = incidentOf(stored);
          if (i === undefined) return [];
          return [
            Object.freeze({
              id: stored.id,
              siteId: stored.siteId,
              kind: i.kind,
              status: i.status,
              summary: i.summary,
              happenedOn: i.happenedOn,
              objects: i.objects.length,
              untold: i.told.filter((p) => p.toldOn === null).length,
            }),
          ];
        });
        return { ok: true, value: Object.freeze({ incidents: Object.freeze(incidents), mayAdd }) };
      });
    },

    readIncident(context, incidentId) {
      return run("readIncident", context, async (tx, who) => {
        const at = await found(tx, who.organizationId, who.actor, incidentId, "view");
        if (!at.ok) return at;
        return { ok: true, value: await viewOf(tx, who.organizationId, at.access, at.now.id) };
      });
    },

    addIncident(context, siteId, input) {
      return run("addIncident", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (
          !isRecordId(siteId) ||
          !mayViewSite(access.value, siteId) ||
          (await readSite(tx, org, siteId as unknown as SiteId)) === undefined
        ) {
          return refusal(["siteId"], "unknown_site", "There is no such site.");
        }
        if (!mayEditSite(access.value, siteId)) return NOT_PERMITTED();
        const definition = await checked(tx, org, access.value, input, undefined);
        if (!definition.ok) return definition;
        const id = newRecordId();
        await insertIncident(
          tx,
          org,
          { id, siteId, version: 1, definition: definition.value },
          access.userId,
        );
        await markObjects(tx, org, access.value, access.userId, id, undefined, definition.value);
        return { ok: true, value: await viewOf(tx, org, access.value, id) };
      });
    },

    changeIncident(context, incidentId, input, expectedVersion) {
      return run("changeIncident", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await found(tx, org, who.actor, incidentId, "edit");
        if (!at.ok) return at;
        if (at.now.version !== expectedVersion) return STALE();
        const definition = await checked(tx, org, at.access, input, at.incident);
        if (!definition.ok) return definition;
        const saved = await insertIncident(
          tx,
          org,
          {
            id: at.now.id,
            siteId: at.now.siteId,
            version: at.now.version + 1,
            definition: definition.value,
          },
          at.userId,
        );
        if (!saved) return STALE();
        await markObjects(tx, org, at.access, at.userId, at.now.id, at.incident, definition.value);
        return { ok: true, value: await viewOf(tx, org, at.access, at.now.id) };
      });
    },

    addIncidentReport(context, incidentId, input) {
      return run("addIncidentReport", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await found(tx, org, who.actor, incidentId, "edit");
        if (!at.ok) return at;
        if (!hasOnly(input, REPORT_KEYS)) {
          return refusal(
            ["report"],
            "invalid_request",
            `A condition report is given as ${REPORT_KEYS.join(", ")}.`,
          );
        }
        const recordId = own(input, "recordId");
        if (!at.incident.objects.some((o) => o.recordId === recordId)) return NOT_ITS_OBJECT();
        // The check is the record's own, so its site's editors write it.
        const record = await careRecordSite(tx, org, at.access, recordId, "edit");
        if (!record.ok) return record;
        const photos = own(input, "photos") ?? [];
        if (
          !Array.isArray(photos) ||
          photos.length > MAX_INCIDENT_PHOTOS ||
          new Set(photos).size !== photos.length ||
          !photos.every((p): p is string => isRecordId(p))
        ) {
          return refusal(
            ["photos"],
            "invalid_photos",
            `The pictures are at most ${String(MAX_INCIDENT_PHOTOS)} different digital asset records.`,
          );
        }
        const checker = new RecordAccess(tx, org, at.access, "read");
        for (const id of photos as RecordId[]) {
          const place = await readRecordPlace(tx, org, id);
          const target =
            place?.kind !== "digital_asset"
              ? undefined
              : await checker.target({
                  id,
                  kind: place.kind,
                  parentId: place.parentId,
                  represents: place.represents,
                  siteId: place.siteId,
                });
          if (target === undefined || !permits(at.access, "records.view", target)) {
            return refusal(
              ["photos"],
              "unknown_photo",
              "Each picture is a digital asset record you may see.",
            );
          }
        }
        const issues: ReturnType<typeof issue>[] = [];
        const note = careText(own(input, "note"), "note", "note", 2_000, issues);
        const checkedBy = careText(own(input, "checkedBy"), "checkedBy", "name", 200, issues);
        if (issues.length > 0) return { ok: false, issues };
        const made = await writeConditionCheck(tx, org, at.userId, record.recordId, {
          condition: own(input, "condition"),
          reason: "damage",
          checkedOn: own(input, "checkedOn"),
          ...(checkedBy === "" ? {} : { checkedBy }),
          fitToMove: own(input, "fitToMove"),
          note,
        });
        if (!made.ok) return made;
        await insertIncidentReport(
          tx,
          org,
          {
            incidentId: at.now.id,
            conditionCheckId: made.id,
            recordId: record.recordId,
            photos: photos,
          },
          at.userId,
        );
        return { ok: true, value: await viewOf(tx, org, at.access, at.now.id) };
      });
    },

    objectDescription(context, incidentId, recordId) {
      return run("objectDescription", context, async (tx, who) => {
        const at = await objectFor(tx, who.organizationId, who.actor, incidentId, recordId);
        if (!at.ok) return at;
        const fields = Object.fromEntries(
          OBJECT_ID_KEYS.map((key) => [
            key,
            key === "title"
              ? at.record.title
              : cutText(firstFieldLine(at.record.fields, OBJECT_ID_FIELDS[key]), MAX_INCIDENT_TEXT),
          ]),
        ) as unknown as ObjectDescription;
        return { ok: true, value: Object.freeze({ number: at.record.number, fields }) };
      });
    },

    async objectDescriptionPdf(context, incidentId, recordId, input, pictures) {
      const read = await run("objectDescriptionPdf", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await objectFor(tx, org, who.actor, incidentId, recordId);
        if (!at.ok) return at;
        if (!hasOnly(input, OBJECT_ID_KEYS)) {
          return refusal(
            ["fields"],
            "invalid_request",
            `A description is given as ${OBJECT_ID_KEYS.join(", ")}.`,
          );
        }
        const fields = checkObjectDescription(input as Readonly<Record<string, unknown>>);
        if (!fields.ok) return { ok: false as const, issues: fields.issues };
        const site = await readSite(tx, org, at.siteId as SiteId);
        return {
          ok: true as const,
          value: {
            fields: fields.value,
            number: at.record.number,
            incident: at.incident,
            site: site?.name ?? "",
            today: await organizationDay(tx, org),
          },
        };
      });
      if (!read.ok) return read;
      const { fields, number, incident, site, today } = read.value;
      const { outlinePdf } = await import("./outline-pdf.js");
      return {
        ok: true,
        value: await outlinePdf({
          organizationName: site,
          title: `Description of an object: ${fields.title === "" ? "untitled" : fields.title}`,
          intro: `Made ${today}, under the headings of the Object ID standard. ${KIND_WORDS[incident.kind]} of ${incident.happenedOn}, reported by ${incident.reportedBy}.${number === "" ? "" : ` Our number: ${number}.`}`,
          sections: [
            {
              heading: "The object",
              blocks: OBJECT_ID_KEYS.map((key) => ({
                heading: OBJECT_ID_WORDS[key],
                lines: [{ text: fields[key] === "" ? "Not known" : fields[key] }],
              })),
            },
            {
              heading: "Photographs",
              blocks: [...(pictures ?? new Map<string, OutlinePicture>()).values()].map(
                (picture, i) => ({
                  picture,
                  lines: [{ text: `Photograph ${String(i + 1)}` }],
                }),
              ),
              none: "None are attached.",
            },
          ],
          madeAt: new Date(`${today}T00:00:00Z`),
        }),
      };
    },

    async incidentPdf(context, incidentId, pictures) {
      const read = await run("incidentPdf", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await found(tx, org, who.actor, incidentId, "view");
        if (!at.ok) return at;
        const site = await readSite(tx, org, at.now.siteId as SiteId);
        return {
          ok: true as const,
          value: {
            view: await viewOf(tx, org, at.access, at.now.id),
            site: site?.name ?? "",
            today: await organizationDay(tx, org),
          },
        };
      });
      if (!read.ok) return read;
      const { view, site, today } = read.value;
      const { incident: i, titles } = view;
      const said = (text: string): OutlineBlock[] => (text === "" ? [] : [{ lines: [{ text }] }]);
      const named = (id: string) => titles[id] ?? "An object you can't see";
      const { outlinePdf } = await import("./outline-pdf.js");
      return {
        ok: true,
        value: await outlinePdf({
          organizationName: site,
          title: `${KIND_WORDS[i.kind]}: ${i.summary}`,
          intro: `${i.happenedOn}. Reported by ${i.reportedBy}. ${i.status === "open" ? "Open" : "Closed"} as of ${today}. Staff only.`,
          sections: [
            { heading: "How it was found", blocks: said(i.howFound), none: "Not written." },
            {
              heading: "Objects",
              blocks: i.objects.map((o) => ({
                heading: named(o.recordId),
                lines: [
                  { text: OUTCOME_WORDS[o.outcome] },
                  ...(o.note === "" ? [] : [{ text: o.note }]),
                ],
              })),
            },
            {
              heading: "Condition reports",
              blocks: view.reports.flatMap((r): OutlineBlock[] => [
                {
                  heading: named(r.recordId),
                  lines: [
                    {
                      text: `${r.check.checkedOn}, ${r.check.checkedBy}: ${CONDITION_WORDS[r.check.condition] ?? r.check.condition}${r.check.fitToMove === false ? ", not fit to move" : ""}`,
                    },
                    ...(r.check.note === undefined ? [] : [{ text: r.check.note }]),
                  ],
                },
                ...r.photos.map((p) => {
                  const picture = pictures?.get(p.id);
                  return {
                    ...(picture === undefined ? {} : { picture }),
                    lines: [{ label: "Picture", text: p.title }],
                  };
                }),
              ]),
              none: "None were made.",
            },
            { heading: "Cause", blocks: said(i.cause), none: "Not written." },
            { heading: "What was done", blocks: said(i.done), none: "Not written." },
            {
              heading: "Who was told",
              blocks: i.told.map((p) => ({
                heading: `${p.name} (${p.as})`,
                lines: [
                  { text: p.toldOn === null ? "Not told yet" : `Told ${p.toldOn}` },
                  ...(p.note === "" ? [] : [{ text: p.note }]),
                ],
              })),
              none: "No one is listed.",
            },
            { heading: "What was learned", blocks: said(i.lessons), none: "Not written." },
          ],
          madeAt: new Date(`${today}T00:00:00Z`),
        }),
      };
    },
  };
}
