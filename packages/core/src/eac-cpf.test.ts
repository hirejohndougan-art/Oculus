// EAC-CPF 2.0 and 1.x (T-136a, D-302): reading, writing, round trips, the
// mapping to the agent preset, what a public file holds, and files that try
// to attack the reader. Every person and organization is invented.
import { describe, expect, it } from "vitest";
import {
  EAC_CPF_1_NS,
  EAC_CPF_2_NS,
  ISAAR_CPF_AGENT_PRESET,
  agentToEacCpf,
  eacCpfFunctionDrafts,
  functionToEacCpf,
  isFunctionTemplate,
  eacCpfToAgentDraft,
  newOrganizationId,
  newRecordId,
  readEacCpf,
  standardPreset,
  templateFromPreset,
  validateRecord,
  checkRecordAgainstTemplate,
  writeEacCpf,
  type EacCpfRead,
  type FieldTemplate,
  type Validated,
} from "./index.js";

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}
function codes(r: Validated<unknown>): string[] {
  return r.ok ? [] : r.issues.map((i) => i.code);
}

const ORG = newOrganizationId();
const AGENT: FieldTemplate = ok(templateFromPreset(ISAAR_CPF_AGENT_PRESET, ORG));

const V2 = `<?xml version="1.0" encoding="UTF-8"?>
<eac xmlns="${EAC_CPF_2_NS}">
  <control maintenanceStatus="new" detailLevel="basic">
    <recordId>inv-0001</recordId>
    <maintenanceAgency><agencyName>Invented Archive</agencyName></maintenanceAgency>
    <maintenanceHistory>
      <maintenanceEvent maintenanceEventType="created">
        <agent agentType="human">An invented archivist</agent>
        <eventDateTime standardDateTime="2020-01-02">2 January 2020</eventDateTime>
      </maintenanceEvent>
    </maintenanceHistory>
    <sources><source><reference>Invented county records, 1900.</reference></source></sources>
    <conventionDeclaration><reference>DACS</reference></conventionDeclaration>
  </control>
  <cpfDescription>
    <identity>
      <entityType value="person"/>
      <nameEntry status="authorized"><part>Example, Jane</part><part>1880-1950</part></nameEntry>
      <nameEntry status="alternative"><part>Jane Q. Example</part></nameEntry>
      <identityId>http://id.loc.gov/authorities/names/n00000001</identityId>
      <identityId>local-77</identityId>
    </identity>
    <description>
      <occupations><occupation><term>Teacher</term></occupation></occupations>
      <places><place><placeName>Example Town</placeName></place></places>
      <existDates><dateRange><fromDate standardDate="1880">1880</fromDate><toDate standardDate="1950">1950</toDate></dateRange></existDates>
      <biogHist><p>Taught at an invented school.</p><p>Retired in 1945.</p></biogHist>
      <localDescriptions><localDescription><term>x</term></localDescription></localDescriptions>
    </description>
    <relations>
      <relation>
        <targetEntity targetType="person" valueURI="http://id.loc.gov/authorities/names/n00000002"><part>Example, Ann</part></targetEntity>
        <relationType>child</relationType>
      </relation>
      <relation>
        <targetEntity targetType="resource"><part>Some papers</part></targetEntity>
      </relation>
    </relations>
  </cpfDescription>
</eac>`;

const V1 = `<?xml version="1.0" encoding="UTF-8"?>
<eac-cpf xmlns="${EAC_CPF_1_NS}" xmlns:xlink="http://www.w3.org/1999/xlink">
  <control>
    <recordId>inv-0002</recordId>
    <maintenanceStatus>new</maintenanceStatus>
    <maintenanceAgency><agencyName>Invented Archive</agencyName></maintenanceAgency>
    <maintenanceHistory><maintenanceEvent><eventType>created</eventType><eventDateTime>2019</eventDateTime><agentType>human</agentType><agent>Archivist</agent></maintenanceEvent></maintenanceHistory>
  </control>
  <cpfDescription>
    <identity>
      <entityType>corporateBody</entityType>
      <nameEntry><part>Invented Railway Company</part><authorizedForm>DACS</authorizedForm></nameEntry>
      <nameEntryParallel>
        <nameEntry><part>Invented Railway Company</part></nameEntry>
        <nameEntry><part>Compañía de Ferrocarril Inventada</part></nameEntry>
        <authorizedForm>DACS</authorizedForm>
      </nameEntryParallel>
    </identity>
    <description>
      <existDates><dateRange><fromDate standardDate="1890">1890</fromDate><toDate>unknown</toDate></dateRange></existDates>
      <legalStatus><term>Corporation</term></legalStatus>
      <function><term>Railroads</term></function>
      <mandate><term>Charter of 1890</term></mandate>
      <structureOrGenealogy><p>Three divisions.</p></structureOrGenealogy>
    </description>
    <relations>
      <cpfRelation cpfRelationType="temporal-later" xlink:href="https://example.org/next"><relationEntry>Next Railway</relationEntry></cpfRelation>
      <resourceRelation resourceRelationType="creatorOf"><relationEntry>Records</relationEntry></resourceRelation>
    </relations>
  </cpfDescription>
</eac-cpf>`;

describe("readEacCpf", () => {
  it("reads EAC-CPF 2.0 into the model, reporting what it doesn't hold", () => {
    const read = ok(readEacCpf(V2));
    expect(read.version).toBe("2");
    expect(read.record).toMatchObject({
      recordId: "inv-0001",
      entityType: "person",
      authorizedName: "Example, Jane, 1880-1950",
      variantNames: ["Jane Q. Example"],
      identifierUris: ["http://id.loc.gov/authorities/names/n00000001"],
      identifiers: ["local-77"],
      existDates: "1880/1950",
      history: "Taught at an invented school.\n\nRetired in 1945.",
      places: ["Example Town"],
      functions: ["Teacher"],
      sources: ["Invented county records, 1900."],
      conventions: ["DACS"],
      detailLevel: "partial",
      relations: [
        {
          name: "Example, Ann",
          field: "children",
          href: "http://id.loc.gov/authorities/names/n00000002",
        },
      ],
    });
    expect(read.notices.map((n) => n.message).join(" ")).toMatch(/localDescriptions/);
    expect(read.notices.some((n) => n.message.includes("resource"))).toBe(true);
  });

  it("reads EAC-CPF 1.x, parallel names and relation types included", () => {
    const read = ok(readEacCpf(V1));
    expect(read.version).toBe("1");
    expect(read.record).toMatchObject({
      entityType: "organization",
      authorizedName: "Invented Railway Company",
      variantNames: [],
      parallelNames: ["Compañía de Ferrocarril Inventada"],
      // An end date with no standard form is unknown: EDTF's empty side.
      existDates: "1890/",
      legalStatus: "Corporation",
      functions: ["Railroads"],
      mandates: "Charter of 1890",
      structure: "Three divisions.",
      relations: [{ name: "Next Railway", field: "successors", href: "https://example.org/next" }],
    });
    expect(read.notices.some((n) => n.message.includes("resources"))).toBe(true);
  });

  it("refuses other formats, later versions and files without one description", () => {
    expect(
      codes(readEacCpf(`<eac xmlns="https://archivists.org/ns/eac/v3"><control/></eac>`)),
    ).toEqual(["unsupported_version"]);
    expect(codes(readEacCpf(`<ead xmlns="urn:isbn:1-931666-22-9"/>`))).toEqual([
      "unsupported_version",
    ]);
    expect(codes(readEacCpf(`<eac xmlns="${EAC_CPF_2_NS}"><control/></eac>`))).toEqual([
      "no_description",
    ]);
    expect(
      codes(
        readEacCpf(
          `<eac xmlns="${EAC_CPF_2_NS}"><control/><cpfDescription><identity><entityType value="robot"/></identity></cpfDescription></eac>`,
        ),
      ),
    ).toEqual(["unknown_entity_type"]);
    expect(
      codes(
        readEacCpf(
          `<eac xmlns="${EAC_CPF_2_NS}"><control/><cpfDescription><identity><entityType value="person"/></identity></cpfDescription></eac>`,
        ),
      ),
    ).toEqual(["no_name"]);
  });

  it("refuses entity attacks and oversize files, and fetches nothing", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE eac [<!ENTITY x SYSTEM "file:///etc/passwd">]><eac xmlns="${EAC_CPF_2_NS}">&x;</eac>`;
    expect(readEacCpf(xxe).ok).toBe(false);
    const laughs = `<?xml version="1.0"?><!DOCTYPE eac [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><eac xmlns="${EAC_CPF_2_NS}">&b;</eac>`;
    expect(readEacCpf(laughs).ok).toBe(false);
    expect(codes(readEacCpf(" ".repeat(5 * 1024 * 1024 + 1)))).toEqual(["too_large"]);
  });

  it("takes control and direction-changing characters out of what it reads", () => {
    const sneaky = V2.replace("Example, Jane", "Example‮, Jane");
    expect(ok(readEacCpf(sneaky)).record.authorizedName).not.toMatch(/‮/);
  });
});

describe("writeEacCpf", () => {
  const NOW = "2026-12-07T16:00:00.000Z";
  it.each(["1", "2"] as const)("round-trips a record through EAC-CPF %s", (version) => {
    const read = ok(readEacCpf(V2)).record;
    const text = writeEacCpf(read, { version, agencyName: "Invented & Co <Archive>", now: NOW });
    expect(text).toContain("Invented &amp; Co &lt;Archive&gt;");
    const again = ok(readEacCpf(text));
    expect(again.version).toBe(version);
    expect(again.record).toMatchObject({
      entityType: read.entityType,
      authorizedName: read.authorizedName,
      variantNames: read.variantNames,
      identifierUris: read.identifierUris,
      existDates: read.existDates,
      history: read.history,
      places: read.places,
      functions: read.functions,
      sources: read.sources,
      conventions: read.conventions,
      relations: read.relations.map((r) => ({
        name: r.name,
        field: r.field,
        ...(r.href === undefined ? {} : { href: r.href }),
      })),
    });
    // Nothing it wrote is reported as unknown.
    expect(again.notices.filter((n) => n.code === "not_imported")).toEqual([]);
  });

  it("escapes what it writes, so a value can't become markup", () => {
    const read = ok(readEacCpf(V1)).record;
    const text = writeEacCpf(
      { ...read, authorizedName: `</part><evil attr="x">&` },
      { version: "2", agencyName: "A", now: NOW },
    );
    expect(text).not.toContain("<evil");
    expect(ok(readEacCpf(text)).record.authorizedName).toBe(`</part><evil attr="x">&`);
  });
});

describe("mapping to and from agent records", () => {
  it("a 2.0 file becomes a draft that passes the agent preset", () => {
    const draft = eacCpfToAgentDraft(ok(readEacCpf(V2)), AGENT);
    expect(draft.title).toBe("Example, Jane, 1880-1950");
    expect(draft.agentType).toBe("person");
    expect(draft.fields).toMatchObject({
      variant_names: ["Jane Q. Example"],
      authority_uris: [{ url: "http://id.loc.gov/authorities/names/n00000001" }],
      dates_of_existence: "1880/1950",
      places: [{ label: "Example Town" }],
      functions: [{ label: "Teacher" }],
      level_of_detail: "partial",
      description_rules: "DACS",
    });
    expect(JSON.stringify(draft.fields.maintenance_notes)).toContain("inv-0001");
    expect(JSON.stringify(draft.fields.maintenance_notes)).toContain("local-77");
    expect(
      draft.notices.some(
        (n) => n.code === "relation_to_link" && n.message.includes("child Example, Ann"),
      ),
    ).toBe(true);
    const record = ok(
      validateRecord({
        kind: "agent",
        agentType: draft.agentType,
        id: newRecordId(),
        title: draft.title,
        organizationId: ORG,
        templateKey: AGENT.key,
        createdAt: "2026-12-07T16:00:00.000Z",
        updatedAt: "2026-12-07T16:00:00.000Z",
        fields: draft.fields,
      }),
    );
    expect(checkRecordAgainstTemplate(record, AGENT)).toEqual([]);
  });

  it("leaves out, with a notice, values the template would refuse, and flags deleted or repeated parts", () => {
    const long = "x".repeat(2000);
    const hostile = V2.replace(
      '<nameEntry status="alternative"><part>Jane Q. Example</part></nameEntry>',
      `<nameEntry status="alternative"><part>${long}</part></nameEntry>`,
    )
      .replace(
        "<identityId>local-77</identityId>",
        "<identityId>http://u:p@example.org\\x</identityId>",
      )
      .replace('maintenanceStatus="new"', 'maintenanceStatus="deleted"')
      .replace("</biogHist>", "</biogHist><biogHist><p>Second</p></biogHist>");
    const read = ok(readEacCpf(hostile));
    expect(read.notices.map((n) => n.code)).toEqual(
      expect.arrayContaining(["marked_deleted", "only_first"]),
    );
    const draft = eacCpfToAgentDraft(read, AGENT);
    // A variant name is cut to what a text field holds; a bad address is left out.
    expect((draft.fields.variant_names as string[])[0]?.length).toBe(1000);
    expect(JSON.stringify(draft.fields.authority_uris ?? [])).not.toContain("u:p@");
    expect(draft.notices.some((n) => n.code === "value_refused")).toBe(true);
    const record = ok(
      validateRecord({
        kind: "agent",
        agentType: draft.agentType,
        id: newRecordId(),
        title: draft.title,
        organizationId: ORG,
        templateKey: AGENT.key,
        createdAt: "2026-12-07T16:00:00.000Z",
        updatedAt: "2026-12-07T16:00:00.000Z",
        fields: draft.fields,
      }),
    );
    expect(checkRecordAgainstTemplate(record, AGENT)).toEqual([]);
  });

  it("reports what a smaller template has no field for", () => {
    const small: FieldTemplate = {
      ...AGENT,
      fields: AGENT.fields.filter((f) => f.key === "dates_of_existence"),
    };
    const draft = eacCpfToAgentDraft(ok(readEacCpf(V2)), small);
    expect(Object.keys(draft.fields)).toEqual(["dates_of_existence"]);
    expect(draft.notices.filter((n) => n.code === "no_field").length).toBeGreaterThan(5);
  });

  it("an export for the public holds public fields only, and relations to records it may name", () => {
    const other = newRecordId();
    const hidden = newRecordId();
    const record = {
      id: newRecordId(),
      title: "Example, Jane, 1880-1950",
      agentType: "person" as const,
      fields: {
        history: "Taught school.",
        dates_of_existence: "1880/1950",
        variant_names: ["Private maiden name"],
        places: [{ label: "Private street address" }],
        sources: "Private informant",
        predecessors: [{ recordId: other, label: "x" }],
        successors: [{ recordId: hidden, label: "Unpublished successor" }],
        children: [{ recordId: other, label: "Private child" }],
        authority_uris: [
          { url: "http://id.loc.gov/authorities/names/n1" },
          { url: "javascript:alert(1)" },
        ],
      },
    };
    const titleOf = (id: string) => (id === other ? "Published Other" : undefined);
    const pub = agentToEacCpf(record, AGENT, { publicOnly: true, titleOf });
    const text = writeEacCpf(pub, {
      version: "2",
      agencyName: "A",
      now: "2026-12-07T16:00:00.000Z",
    });
    expect(text).toContain("Taught school.");
    expect(text).not.toMatch(/Private|Unpublished|1880\/1950|<existDates|javascript/);
    expect(pub.relations).toEqual([{ name: "Published Other", field: "predecessors" }]);
    const staff = agentToEacCpf(record, AGENT, { publicOnly: false, titleOf });
    expect(staff.variantNames).toEqual(["Private maiden name"]);
    expect(staff.existDates).toBe("1880/1950");
    expect(staff.relations.map((r) => r.field)).toEqual(["children", "predecessors"]);
  });
});

describe("functions described in records of their own (S-635)", () => {
  const FUNCTION: FieldTemplate = ok(templateFromPreset(standardPreset("isdf-function"), ORG));
  const NOW = "2026-12-07T16:00:00.000Z";
  const agent = {
    id: newRecordId(),
    title: "Invented School Board",
    agentType: "organization" as const,
    fields: { functions: [{ label: "Road building" }, { label: "School administration" }] },
  };
  const schools = functionToEacCpf("School administration", {
    dates: "1880/..",
    description: "Ran the <invented> schools.\n\nHired teachers.",
    sources: "STAFF",
  });
  const model = agentToEacCpf(agent, AGENT, {
    publicOnly: false,
    titleOf: () => undefined,
    functions: [schools, functionToEacCpf("Fire watch", { dates: "1901~" })],
  });

  it.each(["1", "2"] as const)("go out as function elements in EAC-CPF %s and come back", (v) => {
    const text = writeEacCpf(model, { version: v, agencyName: "A", now: NOW });
    expect(text).not.toContain("STAFF");
    // term, then dates, then the note: the order EAC-CPF 2.0 prescribes.
    expect(text).toMatch(
      /<function>\s*<term>School administration<\/term>\s*<dateRange>\s*<fromDate standardDate="1880">1880<\/fromDate>\s*<\/dateRange>\s*<descriptiveNote>\s*<p>Ran the &lt;invented&gt; schools\.<\/p>\s*<p>Hired teachers\.<\/p>\s*<\/descriptiveNote>\s*<\/function>/,
    );
    expect(text.match(/<term>School administration/g)).toHaveLength(1);
    const { record, notices } = ok(readEacCpf(text));
    expect(record.functions).toEqual(["Road building"]);
    expect(record.describedFunctions).toEqual([schools, { term: "Fire watch", dates: "1901~" }]);
    expect(notices.filter((n) => n.code === "not_imported")).toEqual([]);
  });

  it("become drafts the function template passes, linked to the agent", () => {
    const read = ok(readEacCpf(writeEacCpf(model, { version: "2", agencyName: "A", now: NOW })));
    expect(isFunctionTemplate(FUNCTION)).toBe(true);
    expect(isFunctionTemplate(AGENT)).toBe(false);
    const drafts = eacCpfFunctionDrafts(read, FUNCTION, agent);
    expect(drafts.map((d) => d.title)).toEqual(["School administration", "Fire watch"]);
    expect(drafts[0]?.notices).toEqual([]);
    expect(drafts[0]?.fields).toEqual({
      carried_out_by: [{ recordId: agent.id, label: agent.title }],
      dates: "1880/..",
      description: "Ran the <invented> schools.\n\nHired teachers.",
    });
    for (const d of drafts) {
      const record = ok(
        validateRecord({
          kind: "event",
          id: newRecordId(),
          title: d.title,
          organizationId: ORG,
          templateKey: FUNCTION.key,
          createdAt: NOW,
          updatedAt: NOW,
          fields: d.fields,
        }),
      );
      // The link itself is the service's to check.
      expect(
        checkRecordAgainstTemplate(record, FUNCTION).filter((i) => i.path[1] !== "carried_out_by"),
      ).toEqual([]);
    }
    // The agent's own field then names only the others; without the records, all by name, said.
    const apart = eacCpfToAgentDraft(read, AGENT, { functionRecords: true });
    expect(apart.fields.functions).toEqual([{ label: "Road building" }]);
    const named = eacCpfToAgentDraft(read, AGENT);
    expect(named.fields.functions).toEqual([
      { label: "Road building" },
      { label: "School administration" },
      { label: "Fire watch" },
    ]);
    expect(named.notices.filter((n) => n.code === "function_details")).toHaveLength(2);
  });

  it("keep dates that aren't EDTF in the note, and only web addresses", () => {
    const file = V2.replace(
      "<occupations>",
      `<functions>
        <function valueURI="https://example.org/f"><term>Ferries</term><date>before the war</date></function>
        <function valueURI="javascript:alert(1)"><term>Mail</term></function>
      </functions><occupations>`,
    );
    const { record } = ok(readEacCpf(file));
    expect(record.describedFunctions).toEqual([
      { term: "Ferries", note: "Dates: before the war", href: "https://example.org/f" },
    ]);
    expect(record.functions).toEqual(["Mail", "Teacher"]);
    const [ferries] = eacCpfFunctionDrafts(ok(readEacCpf(file)), FUNCTION, agent);
    expect(ferries?.fields.maintenance_notes).toContain("https://example.org/f");
  });
});

export type { EacCpfRead };

describe("what a file says of a person is kept (S-1813)", () => {
  const v2 = (description: string, relations = "") =>
    `<eac xmlns="${EAC_CPF_2_NS}"><control><recordId>x</recordId></control><cpfDescription><identity><entityType value="person"/><nameEntry status="authorized"><part>Invented, Ada</part></nameEntry></identity><description>${description}</description>${relations}</cpfDescription></eac>`;

  it("joins marked words to the punctuation around them", () => {
    const read = ok(
      readEacCpf(
        v2(
          `<biogHist><p>She wrote <span>Bayou Days</span>, a novel<reference>1</reference>.</p></biogHist>`,
        ),
      ),
    );
    expect(read.record.history).toBe("She wrote Bayou Days, a novel1.");
  });

  it("reads back an approximate date Oculus wrote", () => {
    const xml = writeEacCpf(
      {
        ...ok(readEacCpf(v2("<existDates><date standardDate='1880'>1880</date></existDates>")))
          .record,
        existDates: "1880~/1950",
      },
      { version: "2", agencyName: "Invented Archive", now: "2026-12-07T00:00:00Z" },
    );
    expect(ok(readEacCpf(xml)).record.existDates).toBe("1880~/1950");
  });

  it("keeps the words of a date it can only half read", () => {
    const draft = eacCpfToAgentDraft(
      ok(
        readEacCpf(
          v2(
            `<existDates><dateRange><fromDate>before the flood</fromDate><toDate standardDate="1950">1950</toDate></dateRange></existDates>`,
          ),
        ),
      ),
      AGENT,
    );
    expect(draft.fields.dates_of_existence).toBe("/1950");
    expect(draft.fields.history).toContain("before the flood");
  });

  it("says that a place's or a relation's dates and notes aren't read", () => {
    const read = ok(
      readEacCpf(
        v2(
          `<places><place><placeName>Example Town</placeName><dateRange><fromDate standardDate="1900">1900</fromDate></dateRange></place></places>`,
          `<relations><relation><targetEntity targetType="person"><part>Invented, Bo</part></targetEntity><relationType>spouse</relationType><dateRange><fromDate standardDate="1901">1901</fromDate></dateRange></relation></relations>`,
        ),
      ),
    );
    const said = read.notices.map((n) => n.message).join(" ");
    expect(said).toMatch(/place/);
    expect(said).toMatch(/relation/);
    // It isn't mistaken for a second date of existence.
    expect(said).not.toMatch(/dates of existence/);
  });
});
