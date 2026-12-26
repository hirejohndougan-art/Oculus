// The Claude connection's rules (assistant.ts, T-107a, D-210): the levels a
// system manager sets, the settings, and the cap that keeps Claude within
// both the person's rights and their level.
import { describe, expect, it } from "vitest";
import {
  ASSISTANT_ABILITIES,
  capAccess,
  validateAssistantApiKey,
  validateAssistantLevel,
  validateAssistantSettings,
  apiKeyHint,
  type AssistantLevel,
} from "./assistant.js";
import { newOrganizationId, newSiteId, type SiteId } from "./organizations.js";
import {
  CATALOG_PERMISSIONS,
  SITE_PERMISSIONS,
  SYSTEM_PERMISSIONS,
  mayManageRole,
  permits,
  worksOnSite,
  type Access,
  type Permission,
  type RoleGrant,
} from "./permissions.js";
import { newRecordId } from "./record-id.js";

const org = newOrganizationId();
const siteA = newSiteId();
const siteB = newSiteId();
const siteC = newSiteId();
const all = new Set<SiteId>([siteA, siteB, siteC]);
const unit = newRecordId();

const person = (grants: RoleGrant[], systemManager = false): Access => ({
  organizationId: org,
  systemManager,
  grants,
});
const sitesLevel = (sites: SiteId[], abilities: string[]): AssistantLevel => {
  const checked = validateAssistantLevel({ reach: "sites", sites, abilities });
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  return checked.value;
};
const onSite = (siteId: SiteId) => ({ on: "catalog", site: siteId }) as const;

/** Every permission held anywhere, to compare "never more than" exhaustively. */
function everything(access: Access, sites: SiteId[]): Set<string> {
  const held = new Set<string>();
  for (const p of [...CATALOG_PERMISSIONS, ...SITE_PERMISSIONS] as Permission[]) {
    for (const s of sites) {
      if (permits(access, p, onSite(s))) held.add(`${p}@${s}`);
      if (permits(access, p, { on: "site", siteId: s })) held.add(`${p}@site:${s}`);
      if (permits(access, p, { on: "units", units: new Set([unit]), site: s })) {
        held.add(`${p}@unit:${s}`);
      }
    }
  }
  for (const p of SYSTEM_PERMISSIONS) {
    if (permits(access, p, { on: "organization" })) held.add(p);
  }
  return held;
}

describe("validateAssistantLevel", () => {
  it("takes none, system and a sites level, always adding read", () => {
    expect(validateAssistantLevel({ reach: "none" })).toEqual({
      ok: true,
      value: { reach: "none" },
    });
    expect(validateAssistantLevel({ reach: "system" })).toEqual({
      ok: true,
      value: { reach: "system" },
    });
    const level = sitesLevel([siteB, siteA], ["publish", "catalog"]);
    expect(level).toEqual({
      reach: "sites",
      sites: [siteB, siteA],
      abilities: ["read", "catalog", "publish"],
    });
  });

  it("refuses unknown reaches, abilities, sites, duplicates, extra keys and no sites", () => {
    const codes = (input: unknown) => {
      const r = validateAssistantLevel(input);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes(null)).toEqual(["invalid_level"]);
    expect(codes({ reach: "everything" })).toEqual(["invalid_reach"]);
    expect(codes({ reach: "system", sites: [siteA] })).toEqual(["invalid_level"]);
    expect(codes({ reach: "sites", sites: [], abilities: [] })).toEqual(["no_sites"]);
    expect(codes({ reach: "sites", sites: ["x"], abilities: [] })).toEqual(["invalid_site"]);
    expect(codes({ reach: "sites", sites: [siteA, siteA], abilities: [] })).toEqual([
      "duplicate_site",
    ]);
    expect(codes({ reach: "sites", sites: [siteA], abilities: ["system.settings"] })).toEqual([
      "unknown_ability",
    ]);
    expect(codes({ reach: "sites", sites: [siteA], abilities: "all" })).toEqual([
      "invalid_abilities",
    ]);
    expect(codes({ reach: "sites", sites: [siteA], abilities: [], extra: 1 })).toEqual([
      "invalid_level",
    ]);
  });
});

describe("validateAssistantSettings and the key", () => {
  it("takes the five settings and nothing else (the connector and the logs off when left out)", () => {
    expect(
      validateAssistantSettings({ enabled: true, model: "claude-opus-5-5", confirm: "risky_only" }),
    ).toEqual({
      ok: true,
      value: {
        enabled: true,
        model: "claude-opus-5-5",
        confirm: "risky_only",
        connector: false,
        serverLogs: false,
      },
    });
    expect(
      validateAssistantSettings({
        enabled: false,
        model: "claude-opus-5-5",
        confirm: "risky_only",
        serverLogs: "yes",
      }).ok,
    ).toBe(false);
    expect(
      validateAssistantSettings({
        enabled: false,
        model: "claude-opus-5-5",
        confirm: "risky_only",
        connector: true,
      }),
    ).toMatchObject({ ok: true, value: { enabled: false, connector: true } });
    expect(
      validateAssistantSettings({
        enabled: false,
        model: "claude-opus-5-5",
        confirm: "risky_only",
        connector: "yes",
      }).ok,
    ).toBe(false);
    const bad = validateAssistantSettings({
      enabled: "yes",
      model: "gpt",
      confirm: "never",
      apiKey: "sk-ant-x",
    });
    expect(bad.ok ? [] : bad.issues.map((i) => i.code).sort()).toEqual([
      "invalid_confirm",
      "invalid_enabled",
      "unknown_model",
      "unknown_setting",
    ]);
  });

  it("checks only the key's shape and shows only its last four characters", () => {
    const key = `sk-ant-api03-${"a".repeat(30)}WXYZ`;
    expect(validateAssistantApiKey(` ${key}\n`)).toEqual({ ok: true, value: key });
    expect(validateAssistantApiKey("hunter2").ok).toBe(false);
    expect(validateAssistantApiKey("sk-ant-short").ok).toBe(false);
    expect(validateAssistantApiKey(`sk-ant-${"a".repeat(30)}\nx`).ok).toBe(false);
    expect(apiKeyHint(key)).toBe("WXYZ");
  });
});

describe("capAccess: never more than the person, never more than the level", () => {
  const cataloger: RoleGrant = { role: "cataloger", siteId: siteA, scope: null };
  const managerEverywhere: RoleGrant = { role: "site_manager", siteId: null, scope: null };
  const scopedReviewer: RoleGrant = { role: "reviewer", siteId: siteB, scope: unit };

  it("none gives nothing, even to a system manager", () => {
    for (const p of [person([managerEverywhere]), person([], true)]) {
      const capped = capAccess(p, { reach: "none" }, all);
      expect(capped.systemManager).toBe(false);
      expect(capped.grants).toEqual([]);
      expect(everything(capped, [siteA, siteB, siteC]).size).toBe(0);
    }
  });

  it("system leaves the person's own access as it is", () => {
    const p = person([cataloger]);
    expect(capAccess(p, { reach: "system" }, all)).toBe(p);
    const admin = person([], true);
    expect(capAccess(admin, { reach: "system" }, all)).toBe(admin);
  });

  it("keeps the exhibits someone was given only on the level's sites, with the site's design (T-207f)", () => {
    const exhibits = [
      { siteId: siteA, exhibitId: newRecordId() },
      { siteId: siteB, exhibitId: newRecordId() },
    ];
    const p = { ...person([]), exhibits };
    const kept = (level: AssistantLevel) => capAccess(p, level, all).exhibits;
    expect(kept(sitesLevel([siteA], ["read", "site_setup"]))).toEqual([exhibits[0]]);
    expect(kept(sitesLevel([siteA, siteB], ["read", "catalog"]))).toBeUndefined();
    expect(kept(sitesLevel([siteC], ["read", "site_setup"]))).toBeUndefined();
    expect(kept({ reach: "none" })).toBeUndefined();
    // And they are no permission of any kind.
    expect(everything(p, [siteA, siteB, siteC]).size).toBe(0);
    expect(worksOnSite(p, siteA)).toBe(false);
  });

  it("a sites level keeps only the level's sites and abilities", () => {
    const p = person([managerEverywhere]);
    const capped = capAccess(p, sitesLevel([siteA], ["catalog"]), all);
    expect(capped.systemManager).toBe(false);
    expect(permits(capped, "records.edit", onSite(siteA))).toBe(true);
    expect(permits(capped, "records.edit", onSite(siteB))).toBe(false);
    expect(permits(capped, "records.publish", onSite(siteA))).toBe(false);
    expect(permits(capped, "records.delete", onSite(siteA))).toBe(false);
    expect(permits(capped, "site.settings", { on: "site", siteId: siteA })).toBe(false);
    expect(permits(capped, "system.settings", { on: "organization" })).toBe(false);
    expect(worksOnSite(capped, siteA)).toBe(true);
    expect(worksOnSite(capped, siteB)).toBe(false);
  });

  it("never gives what the person lacks, whatever the level allows", () => {
    const p = person([cataloger]);
    const capped = capAccess(p, sitesLevel([siteA, siteB], [...ASSISTANT_ABILITIES]), all);
    expect(permits(capped, "records.publish", onSite(siteA))).toBe(false);
    expect(permits(capped, "records.edit", onSite(siteB))).toBe(false);
    expect(permits(capped, "records.edit", onSite(siteA))).toBe(true);
  });

  it("keeps a grant's scope", () => {
    const capped = capAccess(
      person([scopedReviewer]),
      sitesLevel([siteB], ["publish", "catalog"]),
      all,
    );
    expect(permits(capped, "records.publish", onSite(siteB))).toBe(false);
    expect(
      permits(capped, "records.publish", { on: "units", units: new Set([unit]), site: siteB }),
    ).toBe(true);
  });

  it("gives a system manager on a sites level exactly the abilities on those sites", () => {
    const capped = capAccess(person([], true), sitesLevel([siteC], ["site_setup"]), all);
    expect(capped.systemManager).toBe(false);
    expect(permits(capped, "site.settings", { on: "site", siteId: siteC })).toBe(true);
    expect(permits(capped, "records.view", onSite(siteC))).toBe(true);
    expect(permits(capped, "records.edit", onSite(siteC))).toBe(false);
    expect(permits(capped, "site.settings", { on: "site", siteId: siteA })).toBe(false);
    expect(permits(capped, "catalog.definitions", { on: "organization" })).toBe(false);
  });

  it("grants nothing on a level site that isn't the organization's", () => {
    const other = newSiteId();
    const capped = capAccess(person([], true), sitesLevel([other], ["catalog"]), all);
    expect(capped.grants).toEqual([]);
  });

  it("people: managing roles only with the people ability, and only on level sites", () => {
    const manager = person([managerEverywhere]);
    const without = capAccess(manager, sitesLevel([siteA], ["catalog"]), all);
    expect(mayManageRole(without, "cataloger", ["records.view"], siteA)).toBe(false);
    const withPeople = capAccess(manager, sitesLevel([siteA], ["people"]), all);
    expect(mayManageRole(withPeople, "cataloger", ["records.view"], siteA)).toBe(true);
    expect(mayManageRole(withPeople, "cataloger", ["records.view"], siteB)).toBe(false);
    expect(mayManageRole(withPeople, "site_manager", [], siteA)).toBe(false);
  });

  it("for every combination, the capped access holds nothing the person or the level doesn't", () => {
    const people = [
      person([cataloger]),
      person([managerEverywhere]),
      person([scopedReviewer, { role: "donor_relations", siteId: siteC, scope: null }]),
      person([], true),
    ];
    const sitesList = [siteA, siteB, siteC];
    for (const p of people) {
      const own = everything(p, sitesList);
      for (let mask = 0; mask < 1 << ASSISTANT_ABILITIES.length; mask += 7) {
        const abilities = ASSISTANT_ABILITIES.filter((_, i) => (mask >> i) & 1);
        const level = sitesLevel([siteA, siteC], [...abilities]);
        const capped = everything(capAccess(p, level, all), sitesList);
        for (const held of capped) {
          expect(own.has(held), held).toBe(true);
          expect(held.includes(siteB), held).toBe(false);
          expect(SYSTEM_PERMISSIONS.includes(held as never), held).toBe(false);
        }
      }
    }
  });
});
