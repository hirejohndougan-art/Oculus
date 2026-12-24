// A Local Contexts Hub project's reply read into a record's Labels (T-173c,
// D-601): both spellings of the Hub's fields, Labels matched by name, Notices
// by type, what isn't recognized named back, nothing else kept. Every name
// is invented.
import { describe, expect, it } from "vitest";
import { validateRecordLabels } from "./cultural-labels.js";
import { hubProjectId, hubProjectUrl, labelsFromHubProject } from "./local-contexts-hub.js";

const ID = "e4c0de12-973a-4957-865b-d1f624983637";

describe("labelsFromHubProject", () => {
  it("reads v1's spelling: notices, then TK and BC Labels", () => {
    const found = labelsFromHubProject(
      {
        unique_id: ID,
        title: "Invented\nproject",
        notice: [{ notice_type: "attribution_incomplete", name: "Attribution Incomplete" }],
        tklabels: [
          {
            name: "TK Seasonal (TK S)",
            community: "Invented River People",
            default_text: "Winter only.\u0007",
            language_tag: "en",
            img_url: "https://example.org/x.png",
          },
          { name: "TK Made Up", community: "Invented River People" },
        ],
        bclabels: [{ name: "BC Provenance", community: { name: "Invented Hill Clan" } }],
      },
      ID.toUpperCase(),
    );
    expect(found).toEqual({
      projectId: ID,
      title: "Invented project",
      labels: [
        {
          code: "notice_attribution_incomplete",
          community: "",
          text: "",
          language: null,
          projectId: ID,
        },
        {
          code: "tk_seasonal",
          community: "Invented River People",
          text: "Winter only.",
          language: "en",
          projectId: ID,
        },
        {
          code: "bc_provenance",
          community: "Invented Hill Clan",
          text: "",
          language: null,
          projectId: ID,
        },
      ],
      unmatched: ["TK Made Up"],
    });
    // What it gives is a list the record takes as it is.
    expect(validateRecordLabels(found?.labels).ok).toBe(true);
    expect(JSON.stringify(found)).not.toContain("example.org");
  });

  it("reads the other spelling, Notices by name, and a Label with no community", () => {
    const found = labelsFromHubProject(
      {
        unique_id: ID,
        title: "Invented Valley Archive",
        notices: [{ name: "Open to Collaborate" }, { name: "Traditional Knowledge" }],
        tk_labels: [{ name: "TK Attribution", label_text: "Credit us.", language_tag: "x y" }],
        bc_labels: [{ name: "TK Family", community: "Kin" }],
      },
      ID,
    );
    expect(found?.labels.map((l) => [l.code, l.community, l.language])).toEqual([
      ["notice_open_to_collaboration", "", null],
      ["notice_tk", "", null],
      // The project's title stands in for a community the Hub didn't name.
      ["tk_attribution", "Invented Valley Archive", null],
    ]);
    // A TK Label's name among the BC Labels isn't taken for one.
    expect(found?.unmatched).toEqual(["TK Family"]);
  });

  it("reads the guide's spelling, by the Label's type when a community renamed it (S-612)", () => {
    const found = labelsFromHubProject(
      {
        unique_id: ID,
        title: "Invented Valley Archive",
        project_privacy: "Public",
        tk_labels: [
          {
            unique_id: "11111111-1111-4111-8111-111111111111",
            name: "Invented Name For Seasons",
            label_type: "seasonal",
            language_tag: "en",
            language: "English",
            label_text: "Only in winter.",
            community: "Invented River People",
            translations: [{ translated_name: "Invierno", language_tag: "es" }],
          },
          // The type wins over a name that reads like another Label.
          { name: "TK Family", label_type: "clan", community: "Invented River People" },
          { name: "Invented", label_type: "tk_multiple_community", community: "Two Peoples" },
          { name: "Invented Other", label_type: "invented_type", community: "Two Peoples" },
        ],
        bc_labels: [
          { name: "Invented", label_type: "commercialization", community: "Invented Hill Clan" },
          // A TK-only type among the BC Labels isn't a BC Label.
          { name: "Odd one", label_type: "seasonal", community: "Invented Hill Clan" },
        ],
      },
      ID,
    );
    expect(found?.labels.map((l) => [l.code, l.community, l.text, l.language])).toEqual([
      ["tk_seasonal", "Invented River People", "Only in winter.", "en"],
      ["tk_clan", "Invented River People", "", null],
      ["tk_multiple_communities", "Two Peoples", "", null],
      ["bc_open_to_commercialization", "Invented Hill Clan", "", null],
    ]);
    expect(found?.unmatched).toEqual(["Invented Other", "Odd one"]);
  });

  it("matches the Collections Care Notices by name, with or without Notice (S-610)", () => {
    const found = labelsFromHubProject(
      {
        unique_id: ID,
        title: "Invented Valley Archive",
        notices: [{ name: "Leave Undisturbed" }, { name: "Viewing Notice" }, { name: "Safety" }],
      },
      ID,
    );
    expect(found?.labels.map((l) => [l.code, l.community])).toEqual([
      ["notice_cc_leave_undisturbed", ""],
      ["notice_cc_viewing", ""],
      ["notice_cc_safety", ""],
    ]);
    expect(found?.unmatched).toEqual([]);
  });

  it("refuses a reply for another project, or not a project", () => {
    expect(labelsFromHubProject({ unique_id: ID }, "not-an-id")).toBeUndefined();
    expect(
      labelsFromHubProject({ unique_id: "00000000-0000-4000-8000-000000000000", tklabels: [] }, ID),
    ).toBeUndefined();
    expect(labelsFromHubProject([], ID)).toBeUndefined();
    expect(labelsFromHubProject("x", ID)).toBeUndefined();
  });

  it("keeps at most 20, each once", () => {
    const tklabels = Array.from({ length: 30 }, (_, i) => ({
      name: "TK Family",
      community: `Invented family ${String(i % 25)}`,
    }));
    const found = labelsFromHubProject({ unique_id: ID, tklabels }, ID);
    expect(found?.labels).toHaveLength(20);
    expect(validateRecordLabels(found?.labels).ok).toBe(true);
  });
});

describe("the Hub's address", () => {
  it("takes a project ID only", () => {
    expect(hubProjectId(` ${ID.toUpperCase()} `)).toBe(ID);
    expect(hubProjectId("../admin")).toBeUndefined();
    expect(hubProjectUrl(ID).href).toBe(`https://localcontextshub.org/api/v2/projects/${ID}/`);
    expect(hubProjectUrl(ID, "sandbox").hostname).toBe("sandbox.localcontextshub.org");
    expect(() => hubProjectUrl("x/../y")).toThrow();
  });
});
