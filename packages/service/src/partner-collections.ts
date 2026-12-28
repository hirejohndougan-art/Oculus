/**
 * Partner collections through the service (T-216, D-1470), for the people who
 * manage a site (`site.settings`): the partners, their written permission,
 * turning one on or off, asking for it to be collected again, and removing
 * it. Loaded on first use (S-188). Anyone else is answered as for a site that
 * isn't there.
 *
 * A partner is added off, and is turned on only once its written permission
 * is on file: who gave it, when, and which document. Turning it off hides its
 * records at once; removing it deletes them. Nothing here asks the partner
 * anything: the background job does (partner-collector.ts in packages/api).
 */
import {
  isSiteId,
  issue,
  permits,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { MAX_PARTNERS, checkPartner, type PartnerInput } from "@oculus/core/partner-collections";
import { siteOfOrganization, sql, type Queryable } from "@oculus/db";
import {
  collectPartnerSoon,
  deletePartner,
  insertPartner,
  listPartnerEvents,
  listPartners,
  lockPartner,
  turnPartner,
  updatePartner,
  type PartnerActor,
  type PartnerEvent,
  type StoredPartner,
} from "@oculus/db/partner-collections";
import { readAccess } from "./access.js";
import { own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface PartnersView {
  readonly partners: readonly StoredPartner[];
  /** The last changes, newest first. */
  readonly history: readonly PartnerEvent[];
}

export interface PartnerOperations {
  sitePartners(context: unknown, siteId: unknown): Promise<ServiceResult<PartnersView>>;
  /** Adds one, off. */
  addPartner(
    context: unknown,
    siteId: unknown,
    partner: unknown,
  ): Promise<ServiceResult<PartnersView>>;
  /** Changes one, from the version read. */
  changePartner(
    context: unknown,
    siteId: unknown,
    partnerId: unknown,
    partner: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<PartnersView>>;
  /** Turns one on (its permission must be on file) or off. */
  turnPartner(
    context: unknown,
    siteId: unknown,
    partnerId: unknown,
    on: unknown,
  ): Promise<ServiceResult<PartnersView>>;
  /** Asks for one that is on to be collected from at the next background run. */
  collectPartner(
    context: unknown,
    siteId: unknown,
    partnerId: unknown,
  ): Promise<ServiceResult<PartnersView>>;
  /** Removes one, and everything collected from it. */
  removePartner(
    context: unknown,
    siteId: unknown,
    partnerId: unknown,
  ): Promise<ServiceResult<PartnersView>>;
}

const refusal = (
  path: readonly (string | number)[],
  code: string,
  message: string,
): ServiceRefusal => ({
  ok: false,
  issues: [issue([...path], code, message)],
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UNKNOWN = () => refusal(["partnerId"], "unknown_partner", "There is no such partner.");

export function partnerOperations(run: Runner): PartnerOperations {
  const managed = async (
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    siteId: unknown,
  ): Promise<ServiceResult<PartnerActor>> => {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (
      !isSiteId(siteId) ||
      !(await siteOfOrganization(tx, who.organizationId, siteId)) ||
      !permits(access.value, "site.settings", { on: "site", siteId })
    ) {
      return refusal(["siteId"], "unknown_site", "There is no such site.");
    }
    return {
      ok: true,
      value: { organizationId: who.organizationId, siteId, actor: access.userId as UserId },
    };
  };
  const view = async (tx: Queryable, at: PartnerActor): Promise<ServiceResult<PartnersView>> => ({
    ok: true,
    value: {
      partners: await listPartners(tx, at.organizationId, at.siteId),
      history: await listPartnerEvents(tx, at.organizationId, at.siteId),
    },
  });
  /** The record said to hold the permission must be one of the organization's. */
  const recordThere = async (
    tx: Queryable,
    at: PartnerActor,
    partner: PartnerInput,
  ): Promise<ServiceRefusal | undefined> => {
    const id = partner.permission?.recordId;
    if (id === undefined) return undefined;
    const rows = await tx.rows(sql`
      SELECT 1 FROM public.records
      WHERE organization_id = ${at.organizationId}::uuid AND id = ${id}::uuid`);
    return rows.length === 1
      ? undefined
      : refusal(["permission", "recordId"], "no_such_record", "There is no such record.");
  };
  /** Does something to one partner of a site the person manages, held meanwhile. */
  const change = (
    name: string,
    context: unknown,
    siteId: unknown,
    partnerId: unknown,
    act: (
      tx: Queryable,
      at: PartnerActor,
      partner: StoredPartner,
    ) => Promise<ServiceRefusal | undefined>,
  ) =>
    run(name, context, async (tx, who): Promise<ServiceResult<PartnersView>> => {
      const at = await managed(tx, who, siteId);
      if (!at.ok) return at;
      if (typeof partnerId !== "string" || !UUID.test(partnerId)) return UNKNOWN();
      const { organizationId } = at.value;
      const partner = await lockPartner(tx, organizationId, at.value.siteId, partnerId);
      if (partner === undefined) return UNKNOWN();
      return (await act(tx, at.value, partner)) ?? (await view(tx, at.value));
    });

  return {
    sitePartners(context, siteId) {
      return run("sitePartners", context, async (tx, who) => {
        const at = await managed(tx, who, siteId);
        return at.ok ? view(tx, at.value) : at;
      });
    },
    addPartner(context, siteId, partner) {
      return run("addPartner", context, async (tx, who): Promise<ServiceResult<PartnersView>> => {
        const at = await managed(tx, who, siteId);
        if (!at.ok) return at;
        const checked = checkPartner(partner);
        if (!checked.ok) return checked;
        // Held, so two added at once can't pass the limit together.
        await tx.rows(sql`SELECT 1 FROM public.sites
          WHERE organization_id = ${at.value.organizationId}::uuid
            AND id = ${at.value.siteId}::uuid FOR UPDATE`);
        const { organizationId } = at.value;
        if ((await listPartners(tx, organizationId, at.value.siteId)).length >= MAX_PARTNERS) {
          return refusal([], "too_many", `A site has at most ${String(MAX_PARTNERS)} partners.`);
        }
        const gone = await recordThere(tx, at.value, checked.value);
        if (gone !== undefined) return gone;
        await insertPartner(tx, at.value, checked.value);
        return view(tx, at.value);
      });
    },
    changePartner(context, siteId, partnerId, partner, options) {
      return change("changePartner", context, siteId, partnerId, async (tx, at, before) => {
        const checked = checkPartner(partner);
        if (!checked.ok) return checked;
        if (own(options, "expectedVersion") !== before.version) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            "Someone else changed this partner meanwhile. Read it again.",
          );
        }
        const gone = await recordThere(tx, at, checked.value);
        if (gone !== undefined) return gone;
        await updatePartner(tx, at, before, checked.value);
        return undefined;
      });
    },
    turnPartner(context, siteId, partnerId, on) {
      return change("turnPartner", context, siteId, partnerId, async (tx, at, partner) => {
        if (typeof on !== "boolean") return refusal(["on"], "invalid_on", "Say true or false.");
        if (on && partner.permission === undefined) {
          return refusal(
            ["permission"],
            "permission_needed",
            "Record the partner's written permission first: who gave it, when, and which document.",
          );
        }
        await turnPartner(tx, at, partner, on);
        return undefined;
      });
    },
    collectPartner(context, siteId, partnerId) {
      return change("collectPartner", context, siteId, partnerId, async (tx, at, partner) => {
        if (!partner.enabled) {
          return refusal(["partnerId"], "partner_off", "Turn this partner on first.");
        }
        await collectPartnerSoon(tx, at, partner.id);
        return undefined;
      });
    },
    removePartner(context, siteId, partnerId) {
      return change("removePartner", context, siteId, partnerId, async (tx, at, partner) => {
        await deletePartner(tx, at, partner);
        return undefined;
      });
    },
  };
}
