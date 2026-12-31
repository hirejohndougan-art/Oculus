/**
 * Emergency planning through the service (S-627, D-672; core:
 * `@oculus/core/emergency`; db: emergency.ts). Loaded on first use.
 *
 * **Who.** A site's plan and salvage list are read by people who may view
 * its whole catalog and changed by those who may edit it. A record's
 * priority is its home site's, by the same rule; a storage place's (every
 * site's, D-115) is set by anyone who may change storage: `records.edit` for
 * the whole catalog of any site. A site, record or place out of reach
 * answers like a missing one.
 *
 * **Without the network.** `emergencyListPdf` is the plan and the salvage
 * list as one PDF, to print and keep by the door and on a phone: it is as
 * old as the day on it. Each record's hazards and handling (S-632) are in
 * it, for whoever carries it.
 *
 * Every saved plan is a version. STAFF ONLY: nothing here is ever public.
 */
import { isRecordId, issue, type Access, type OrganizationId, type SiteId } from "@oculus/core";
import {
  NO_PLAN,
  PLAN_KEYS,
  checkEmergencyPlan,
  checkSalvage,
  salvageList,
  type EmergencyPlan,
  type Salvage,
  type SalvageGroup,
  type SalvagePlace,
} from "@oculus/core/emergency";
import { readSite, storagePlaceSite, type Queryable } from "@oculus/db";
import {
  insertEmergencyPlan,
  listSalvageRecords,
  readEmergencyPlans,
  readPlaceSalvage,
  readSalvage,
  writeSalvage,
  type SalvageTarget,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import { careRecordSite, mayEditSite, mayViewSite, organizationDay } from "./care-tasks.js";
import type { OutlineBlock, OutlineSection } from "./outline-pdf.js";
import { readPlaces } from "./place-labels.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { siteOfPlace } from "./storage-sites.js";

export interface EmergencyView {
  readonly plan: EmergencyPlan;
  /** 0 when no plan was ever saved; pass it as `expectedVersion`. */
  readonly version: number;
  readonly mayEdit: boolean;
  /** When each version was saved and by whom, the newest first. */
  readonly history: readonly {
    readonly version: number;
    readonly savedBy: string;
    readonly savedAt: string;
  }[];
  /** What to save, by place, the most urgent first. */
  readonly salvage: readonly SalvageGroup[];
  /** More records have a priority than one list holds. */
  readonly more: boolean;
}

export interface EmergencyOperations {
  /** A site's emergency plan and its salvage list. */
  emergencyPlan(context: unknown, siteId: unknown): Promise<ServiceResult<EmergencyView>>;
  /** Saves the next version of a site's plan. */
  saveEmergencyPlan(
    context: unknown,
    siteId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<EmergencyView>>;
  /** The plan and the salvage list as a PDF to print and keep. */
  emergencyListPdf(context: unknown, siteId: unknown): Promise<ServiceResult<Uint8Array>>;
  /** One record's (`{ recordId }`) or place's (`{ locationId }`) salvage priority. */
  salvagePriority(
    context: unknown,
    target: unknown,
  ): Promise<ServiceResult<Salvage & { readonly mayEdit: boolean }>>;
  /** Sets it (`{ priority: 1 | 2 | 3, note? }`), or takes it away (`{ priority: null }`). */
  setSalvagePriority(
    context: unknown,
    target: unknown,
    input: unknown,
  ): Promise<ServiceResult<Salvage & { readonly mayEdit: boolean }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);

const PRIORITY_WORDS = { 1: "Save first", 2: "Save second", 3: "Save third" } as const;
const LEVEL_WORDS = { low: "low", medium: "medium", high: "high" } as const;

const line = (label: string, text: string) => (text === "" ? [] : [{ label, text }]);

/** The plan and list as the PDF's sections, what to do and what to carry first. */
export function emergencySections(view: EmergencyView): OutlineSection[] {
  const { plan, salvage } = view;
  const groups: OutlineBlock[] = salvage.flatMap((g) => [
    {
      heading: `${g.placeId === null ? "No place recorded" : g.label}${g.outside ? " (not in the building)" : ""}`,
      lines: [
        ...(g.priority === null
          ? []
          : [{ text: `${PRIORITY_WORDS[g.priority]}: everything in it` }]),
        ...(g.note === "" ? [] : [{ text: g.note }]),
      ],
    },
    ...g.items.map((i) => ({
      lines: [
        {
          text: `[  ] ${PRIORITY_WORDS[i.priority]}: ${i.title}${i.number === "" ? "" : ` (${i.number})`}`,
        },
        ...line("Hazards", i.hazards),
        ...line("Handling", i.handling),
        ...line("Note", i.note),
      ],
    })),
  ]);
  if (view.more) groups.push({ lines: [{ text: "More have a priority than this list holds." }] });
  return [
    {
      heading: "What to do first",
      blocks: plan.steps === "" ? [] : [{ lines: [{ text: plan.steps }] }],
      none: "Nothing is written in the plan yet.",
    },
    {
      heading: "Whom to call",
      blocks: plan.contacts.map((c) => ({
        heading: c.phone === "" ? c.name : `${c.name}: ${c.phone}`,
        lines: [c.role, c.note].filter((text) => text !== "").map((text) => ({ text })),
      })),
      none: "No one is listed.",
    },
    {
      heading: "Where objects go",
      blocks: plan.evacuation.map((p) => ({
        heading: p.name,
        lines: p.note === "" ? [] : [{ text: p.note }],
      })),
      none: "No place is listed.",
    },
    { heading: "What to save, by place", blocks: groups, none: "Nothing has a salvage priority." },
    {
      heading: "Copies kept elsewhere",
      blocks: plan.copies.map((p) => ({
        heading: p.name,
        lines: p.note === "" ? [] : [{ text: p.note }],
      })),
      none: "None are listed.",
    },
    {
      heading: `Risks${plan.assessedOn === null ? "" : `, assessed ${plan.assessedOn}`}`,
      blocks: plan.risks.map((r) => ({
        heading: r.risk,
        lines: [
          { text: `Likelihood ${LEVEL_WORDS[r.likelihood]}, effect ${LEVEL_WORDS[r.effect]}` },
          ...line("What is done about it", r.action),
        ],
      })),
      none: "None are listed.",
    },
  ];
}

export function emergencyOperations(run: SiteRunner): EmergencyOperations {
  async function siteFor(
    tx: Queryable,
    org: OrganizationId,
    actor: string,
    siteId: unknown,
    need: "view" | "edit",
  ): Promise<
    { ok: true; siteId: string; name: string; access: Access; userId: string } | ServiceRefusal
  > {
    const access = await readAccess(tx, org, actor);
    if (!access.ok) return access;
    const site =
      isRecordId(siteId) && mayViewSite(access.value, siteId)
        ? await readSite(tx, org, siteId as unknown as SiteId)
        : undefined;
    if (site === undefined || typeof siteId !== "string") {
      return refusal(["siteId"], "unknown_site", "There is no such site.");
    }
    if (need === "edit" && !mayEditSite(access.value, siteId)) return NOT_PERMITTED();
    return { ok: true, siteId, name: site.name, access: access.value, userId: access.userId };
  }

  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    siteId: string,
    mayEdit: boolean,
  ): Promise<EmergencyView> {
    const versions = await readEmergencyPlans(tx, org, siteId);
    const newest = versions[0];
    const plan = newest === undefined ? undefined : checkEmergencyPlan(newest.definition as never);
    const { records, more } = await listSalvageRecords(tx, org, siteId);
    const places = await readPlaces(tx, org);
    const where = places.whereAre(records.map((r) => r.recordId));
    const own = await readPlaceSalvage(tx, org);
    const held = new Set([...where.values()].map((w) => w.locationId));
    const wanted = new Set([...own.keys(), ...held]);
    const list: SalvagePlace[] = [];
    for (const { definition } of places.stored.locations) {
      const { id, kind } = definition as { id: string; kind: string };
      // Another site's place shows only while one of this site's records is in it.
      const ours = siteOfPlace(definition) === siteId || held.has(id);
      const label = ours && wanted.has(id) ? places.label(id) : undefined;
      if (label === undefined) continue;
      const salvage = own.get(id);
      list.push({
        placeId: id,
        label,
        outside: kind === "external",
        priority: salvage?.priority ?? null,
        note: salvage?.note ?? "",
      });
    }
    return Object.freeze({
      plan: plan?.ok === true ? plan.value : NO_PLAN,
      version: newest?.version ?? 0,
      mayEdit,
      history: Object.freeze(
        versions.map(({ version, savedBy, savedAt }) =>
          Object.freeze({ version, savedBy, savedAt }),
        ),
      ),
      salvage: salvageList(
        list,
        records.map((r) => ({ ...r, placeId: where.get(r.recordId)?.locationId ?? null })),
      ),
      more,
    });
  }

  /** The record or place named, and whether the person may set its priority. */
  async function targetFor(
    tx: Queryable,
    org: OrganizationId,
    actor: string,
    target: unknown,
  ): Promise<
    { ok: true; target: SalvageTarget; mayEdit: boolean; userId: string } | ServiceRefusal
  > {
    const access = await readAccess(tx, org, actor);
    if (!access.ok) return access;
    const recordId = own(target, "recordId");
    const locationId = own(target, "locationId");
    if (
      !hasOnly(target, ["recordId", "locationId"]) ||
      (recordId === undefined) === (locationId === undefined)
    ) {
      return refusal(["target"], "one_target", "Name one record, or one storage place.");
    }
    if (recordId !== undefined) {
      const record = await careRecordSite(tx, org, access.value, recordId, "view");
      if (!record.ok) return record;
      return {
        ok: true,
        target: { recordId: record.recordId },
        mayEdit: mayEditSite(access.value, record.siteId),
        userId: access.userId,
      };
    }
    const placeSite =
      typeof locationId === "string" ? await storagePlaceSite(tx, org, locationId) : undefined;
    if (
      typeof locationId !== "string" ||
      placeSite === undefined ||
      !mayViewSite(access.value, placeSite)
    ) {
      return refusal(["locationId"], "unknown_location", "There is no such storage place.");
    }
    return {
      ok: true,
      target: { locationId },
      mayEdit: mayEditSite(access.value, placeSite),
      userId: access.userId,
    };
  }

  return {
    emergencyPlan(context, siteId) {
      return run("emergencyPlan", context, async (tx, who) => {
        const site = await siteFor(tx, who.organizationId, who.actor, siteId, "view");
        if (!site.ok) return site;
        const mayEdit = mayEditSite(site.access, site.siteId);
        return { ok: true, value: await viewOf(tx, who.organizationId, site.siteId, mayEdit) };
      });
    },

    saveEmergencyPlan(context, siteId, input, expectedVersion) {
      return run("saveEmergencyPlan", context, async (tx, who) => {
        const org = who.organizationId;
        const site = await siteFor(tx, org, who.actor, siteId, "edit");
        if (!site.ok) return site;
        if (!hasOnly(input, PLAN_KEYS)) {
          return refusal(
            ["plan"],
            "invalid_request",
            `A plan is given as ${PLAN_KEYS.join(", ")}.`,
          );
        }
        const plan = checkEmergencyPlan(input as Readonly<Record<string, unknown>>);
        if (!plan.ok) return { ok: false, issues: plan.issues };
        const now = (await readEmergencyPlans(tx, org, site.siteId))[0]?.version ?? 0;
        if (
          now !== expectedVersion ||
          !(await insertEmergencyPlan(tx, org, site.siteId, now + 1, plan.value, site.userId))
        ) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "Someone else changed the plan since you opened it: open it again.",
          );
        }
        return { ok: true, value: await viewOf(tx, org, site.siteId, true) };
      });
    },

    async emergencyListPdf(context, siteId) {
      const read = await run("emergencyListPdf", context, async (tx, who) => {
        const org = who.organizationId;
        const site = await siteFor(tx, org, who.actor, siteId, "view");
        if (!site.ok) return site;
        return {
          ok: true,
          value: {
            view: await viewOf(tx, org, site.siteId, false),
            name: site.name,
            today: await organizationDay(tx, org),
          },
        };
      });
      if (!read.ok) return read;
      const { view, name, today } = read.value;
      // Drawn after the transaction: a long list holds no database connection.
      const { outlinePdf } = await import("./outline-pdf.js");
      return {
        ok: true,
        value: await outlinePdf({
          organizationName: name,
          title: "Emergency plan and salvage list",
          intro: `As of ${today}. Staff only: it says where the most valued things are.`,
          sections: emergencySections(view),
          madeAt: new Date(`${today}T00:00:00Z`),
        }),
      };
    },

    salvagePriority(context, target) {
      return run("salvagePriority", context, async (tx, who) => {
        const org = who.organizationId;
        const found = await targetFor(tx, org, who.actor, target);
        if (!found.ok) return found;
        const salvage = await readSalvage(tx, org, found.target);
        return { ok: true, value: Object.freeze({ ...salvage, mayEdit: found.mayEdit }) };
      });
    },

    setSalvagePriority(context, target, input) {
      return run("setSalvagePriority", context, async (tx, who) => {
        const org = who.organizationId;
        const found = await targetFor(tx, org, who.actor, target);
        if (!found.ok) return found;
        if (!found.mayEdit) return NOT_PERMITTED();
        if (!hasOnly(input, ["priority", "note"])) {
          return refusal(["salvage"], "invalid_request", "Give a priority and a note.");
        }
        const salvage = checkSalvage(input as Readonly<Record<string, unknown>>);
        if (!salvage.ok) return { ok: false, issues: salvage.issues };
        await writeSalvage(tx, org, found.target, salvage.value, found.userId);
        return { ok: true, value: Object.freeze({ ...salvage.value, mayEdit: true }) };
      });
    },
  };
}
