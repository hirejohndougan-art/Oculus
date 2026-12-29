// Ready-made profiles by kind of collection (T-177, D-481).
import { describe, expect, it } from "vitest";
import {
  STANDARD_PRESETS,
  newOrganizationId,
  templateFromPreset,
  validateRecordType,
  indexTemplates,
} from "./index.js";
import {
  COLLECTION_PROFILES,
  DEFAULT_PROFILE_KEY,
  collectionProfile,
  planProfiles,
  profileStatuses,
  profilesAreConsistent,
  STARTER_REPORTS,
  STARTER_STAGE_SETS,
  starterReport,
  starterStageSet,
  type ProfileHoldings,
} from "./profiles.js";
import { unknownReportColumns, validateReportDefinition } from "./report.js";
import { validateStageSet } from "./work-stages.js";

const NONE: ProfileHoldings = { templateKeys: new Set(), recordTypes: new Map() };

describe("collection profiles", () => {
  it("names the twelve kinds of collection, local history first and the default", () => {
    expect(COLLECTION_PROFILES.map((p) => p.key)).toEqual([
      "local-history",
      "fine-art",
      "anthropology-archaeology",
      "natural-history",
      "small-library",
      "language-materials",
      "archives",
      "archives-isadg",
      "archives-rad",
      "historic-house",
      "cemeteries-family-history",
      "newspapers",
    ]);
    expect(DEFAULT_PROFILE_KEY).toBe("local-history");
    expect(collectionProfile("natural-history")?.label).toBe("Natural history");
    expect(collectionProfile("constructor")).toBeUndefined();
    expect(collectionProfile(7)).toBeUndefined();
  });

  it("uses only built-in presets, and each record type's template is the profile's own and fits its kind", () => {
    expect(profilesAreConsistent()).toBe(true);
  });

  // S-3160: ISAD(G), RAD, MODS and the newspaper forms were built but in no profile.
  it("offers every built-in form in at least one profile, so setting up reaches them all", () => {
    const offered = new Set(COLLECTION_PROFILES.flatMap((p) => p.templates));
    expect(STANDARD_PRESETS.map((p) => p.key).filter((k) => !offered.has(k))).toEqual([]);
    for (const p of COLLECTION_PROFILES) {
      const used = new Set(p.recordTypes.map((t) => t.templateKey));
      expect(
        p.templates.filter((k) => !used.has(k)),
        p.key,
      ).toEqual([]);
    }
  });

  it("can all be added at once", () => {
    const all = planProfiles(
      COLLECTION_PROFILES.map((p) => p.key),
      NONE,
    );
    expect(all.ok && all.plan.templates.length).toBe(STANDARD_PRESETS.length);
    expect(all.ok && all.plan.unfitReports).toEqual([]);
  });

  it("makes valid templates and record types for an organization from each profile", () => {
    for (const profile of COLLECTION_PROFILES) {
      const org = newOrganizationId();
      const templates = profile.templates.map((key) => {
        const preset = STANDARD_PRESETS.find((p) => p.key === key);
        const made = templateFromPreset(preset, org);
        expect(made.ok, `${profile.key}/${key}`).toBe(true);
        if (!made.ok) throw new Error("unreachable");
        return made.value;
      });
      const registry = indexTemplates(templates);
      expect(registry.ok).toBe(true);
      if (!registry.ok) continue;
      for (const t of profile.recordTypes) {
        const valid = validateRecordType(
          {
            key: t.key,
            organizationId: org,
            label: t.label,
            description: t.description,
            kind: t.kind,
            defaultTemplateKey: t.templateKey,
          },
          registry.value,
        );
        expect(valid.ok, `${profile.key}/${t.key}`).toBe(true);
      }
    }
  });

  it("keeps record type keys unique inside a profile, and shared keys on one template across profiles", () => {
    const seen = new Map<string, string>();
    for (const profile of COLLECTION_PROFILES) {
      const here = new Set<string>();
      for (const t of profile.recordTypes) {
        expect(here.has(t.key), `${profile.key}/${t.key}`).toBe(false);
        here.add(t.key);
        const earlier = seen.get(t.key);
        if (earlier !== undefined) expect(earlier, t.key).toBe(t.templateKey);
        seen.set(t.key, t.templateKey);
      }
    }
  });

  it("natural history names its taxonomy as Darwin Core terms and keeps the locality staff only", () => {
    const preset = STANDARD_PRESETS.find((p) => p.key === "natural-history-specimen");
    const field = (key: string) => preset?.fields.find((f) => f.key === key);
    expect(field("scientific_name")?.standards?.[0]).toEqual({
      standard: "darwin-core",
      element: "scientificName",
    });
    expect(field("locality")?.visibility).toBe("staff");
    expect(field("genus")?.visibility).toBe("public");
  });

  it("anthropology keeps culture, site and NAGPRA fields staff only", () => {
    const preset = STANDARD_PRESETS.find((p) => p.key === "anthropology-object");
    for (const key of [
      "culture",
      "cultural_affiliation",
      "nagpra_status",
      "excavation_site",
      "excavation_context",
      "handling_restrictions",
    ]) {
      expect(preset?.fields.find((f) => f.key === key)?.visibility, key).toBe("staff");
    }
  });
});

describe("planning profiles", () => {
  it("adds everything for an organization with nothing, each template once across profiles", () => {
    const planned = planProfiles(["local-history", "fine-art"], NONE);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    const { plan } = planned;
    expect(plan.templates).toEqual([
      "dacs-archival-unit",
      "spectrum-object",
      "photograph",
      "document",
      "oral-history",
      "recording",
      "map-or-plan",
      "historic-building",
      "historic-event",
      "dublin-core-digital-asset",
      "isaar-cpf-agent",
      "isdiah-institution",
      "isdf-function",
      "place-authority",
      "fine-art-object",
    ]);
    const keys = plan.recordTypes.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("artwork");
    expect(keys).toContain("object");
    expect(plan.keptTemplates).toEqual([]);
  });

  it("leaves alone what the organization already has, and says when a type uses another template", () => {
    const planned = planProfiles(["local-history"], {
      templateKeys: new Set(["spectrum-object", "place-authority"]),
      recordTypes: new Map([
        ["object", "my-own-template"],
        ["place", "place-authority"],
      ]),
    });
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.plan.keptTemplates).toEqual(["spectrum-object", "place-authority"]);
    expect(planned.plan.templates).not.toContain("spectrum-object");
    expect(planned.plan.keptRecordTypes).toEqual([
      { key: "object", different: true },
      { key: "place", different: false },
    ]);
    expect(planned.plan.recordTypes.map((t) => t.key)).not.toContain("object");
  });

  it("applying twice adds nothing the second time", () => {
    const first = planProfiles(["small-library"], NONE);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const holdings: ProfileHoldings = {
      templateKeys: new Set(first.plan.templates),
      recordTypes: new Map(first.plan.recordTypes.map((t) => [t.key, t.templateKey])),
    };
    const second = planProfiles(["small-library"], holdings);
    expect(second.ok && second.plan.templates.length === 0).toBe(true);
    expect(second.ok && second.plan.recordTypes.length === 0).toBe(true);
  });

  it("refuses no keys, unknown keys, repeats and too many", () => {
    const code = (keys: unknown) => {
      const r = planProfiles(keys, NONE);
      return r.ok ? "ok" : r.code;
    };
    expect(code([])).toBe("no_profiles");
    expect(code("local-history")).toBe("no_profiles");
    expect(code(["nope"])).toBe("unknown_profile");
    expect(code(["__proto__"])).toBe("unknown_profile");
    expect(code(["fine-art", "fine-art"])).toBe("repeated_profile");
    expect(code(new Array(21).fill("fine-art"))).toBe("too_many_profiles");
  });

  it("reports how far each profile is applied", () => {
    const state = (h: ProfileHoldings) =>
      Object.fromEntries(profileStatuses(h).map((s) => [s.key, s.state]));
    expect(state(NONE)["fine-art"]).toBe("not_applied");
    const lib = collectionProfile("small-library");
    const holdings: ProfileHoldings = {
      templateKeys: new Set(lib?.templates),
      recordTypes: new Map(lib?.recordTypes.map((t) => [t.key, t.templateKey])),
    };
    expect(state(holdings)["small-library"]).toBe("applied");
    expect(
      state({ templateKeys: new Set(["library-book"]), recordTypes: new Map() })["small-library"],
    ).toBe("partly");
  });
});

describe("starter stage sets (S-483)", () => {
  it("are valid stage sets, each for one kind, and every profile names only these", () => {
    expect(STARTER_STAGE_SETS.map((s) => s.key)).toEqual([
      "small-museum-photography",
      "archival-processing",
    ]);
    for (const set of STARTER_STAGE_SETS) {
      const checked = validateStageSet(set.definition);
      expect(checked.ok).toBe(true);
      expect(set.definition.appliesTo.recordType).toBeUndefined();
    }
    expect(
      starterStageSet("small-museum-photography")?.definition.stages.map((s) => s.label),
    ).toEqual(["Needs photography", "Photographed", "Cataloged", "Proofread", "Ready to publish"]);
    expect(starterStageSet("archival-processing")?.definition.stages.map((s) => s.label)).toEqual([
      "Accessioned",
      "Arranged",
      "Described",
      "Proofread",
    ]);
    // A picture before an object leaves "Needs photography".
    expect(starterStageSet("small-museum-photography")?.definition.stages[0]?.needsImage).toBe(
      true,
    );
    for (const p of COLLECTION_PROFILES) {
      for (const key of p.stageSets) expect(starterStageSet(key)).toBeDefined();
      // A profile offers a set only for a kind its record types use.
      for (const key of p.stageSets) {
        const kind = starterStageSet(key)?.definition.appliesTo.kind;
        expect(p.recordTypes.some((t) => t.kind === kind)).toBe(true);
      }
    }
    expect(collectionProfile("local-history")?.stageSets).toEqual([
      "small-museum-photography",
      "archival-processing",
    ]);
    expect(collectionProfile("small-library")?.stageSets).toEqual([]);
  });

  it("are added only for a kind with no stage set yet, each once across profiles", () => {
    const all = planProfiles(["local-history", "fine-art"], NONE);
    expect(all.ok && all.plan.stageSets.map((s) => s.key)).toEqual([
      "small-museum-photography",
      "archival-processing",
    ]);
    expect(all.ok && all.plan.keptStageSets).toEqual([]);
    const objectsHaveOne = planProfiles(["local-history"], {
      ...NONE,
      stageSetKinds: new Set(["object"]),
    });
    expect(objectsHaveOne.ok && objectsHaveOne.plan.stageSets.map((s) => s.key)).toEqual([
      "archival-processing",
    ]);
    expect(objectsHaveOne.ok && objectsHaveOne.plan.keptStageSets).toEqual([
      "small-museum-photography",
    ]);
    expect(planProfiles(["small-library"], NONE)).toMatchObject({
      ok: true,
      plan: { stageSets: [], keptStageSets: [] },
    });
  });
});

describe("ready-made reports (S-489)", () => {
  it("are valid, named once, and fit their profile's own record types and forms", () => {
    expect(new Set(STARTER_REPORTS.map((r) => r.key)).size).toBe(STARTER_REPORTS.length);
    // A report two profiles share is planned once (S-3160).
    const used = new Set(COLLECTION_PROFILES.flatMap((p) => p.reports));
    expect([...used].sort()).toEqual(STARTER_REPORTS.map((r) => r.key).sort());
    for (const profile of COLLECTION_PROFILES) {
      expect(profile.reports.length, profile.key).toBeGreaterThan(0);
      for (const key of profile.reports) {
        const starter = starterReport(key);
        expect(starter, key).toBeDefined();
        if (starter === undefined) continue;
        expect(key).toMatch(/^[a-z][a-z0-9-]{0,63}$/);
        const valid = validateReportDefinition(starter.definition);
        expect(valid.ok, key).toBe(true);
        const type = profile.recordTypes.find((t) => t.key === starter.definition.recordType);
        const fields = STANDARD_PRESETS.find((p) => p.key === type?.templateKey)?.fields ?? [];
        expect(unknownReportColumns(starter.definition, fields), key).toEqual([]);
      }
    }
    expect(starterReport("nope")).toBeUndefined();
  });

  it("are planned with the profile, kept when the organization has them", () => {
    const keys = (have: ProfileHoldings) => {
      const r = planProfiles(["natural-history"], have);
      return r.ok
        ? {
            add: r.plan.reports.map((x) => x.key),
            kept: r.plan.keptReports,
            unfit: r.plan.unfitReports,
          }
        : undefined;
    };
    expect(keys(NONE)).toEqual({
      add: ["specimens-by-family", "type-specimens"],
      kept: [],
      unfit: [],
    });
    expect(keys({ ...NONE, starterReports: new Set(["type-specimens"]) })).toEqual({
      add: ["specimens-by-family"],
      kept: ["type-specimens"],
      unfit: [],
    });
  });

  it("are left out when the organization's own form lacks a field they name", () => {
    const plan = (have: ProfileHoldings) => {
      const r = planProfiles(["natural-history"], have);
      return r.ok ? [r.plan.reports.map((x) => x.key), r.plan.unfitReports] : undefined;
    };
    const all = ["family", "scientific_name", "common_name", "object_number", "collecting_date"];
    // Its specimens use a form of its own.
    expect(
      plan({
        templateKeys: new Set(["my-own"]),
        recordTypes: new Map([["specimen", "my-own"]]),
        templateFields: new Map([["my-own", new Set(all)]]),
      }),
    ).toEqual([["specimens-by-family"], ["type-specimens"]]);
    // It took a field out of the built-in form.
    expect(
      plan({
        templateKeys: new Set(["natural-history-specimen"]),
        recordTypes: new Map(),
        templateFields: new Map([["natural-history-specimen", new Set(["family"])]]),
      }),
    ).toEqual([[], ["specimens-by-family", "type-specimens"]]);
    // A form this module knows nothing of: nothing is assumed.
    expect(plan({ templateKeys: new Set(), recordTypes: new Map([["specimen", "gone"]]) })).toEqual(
      [[], ["specimens-by-family", "type-specimens"]],
    );
  });
});
