// T-144b3 (D-545): the PREMIS 3.0 writer, every document checked against
// the Library of Congress's PREMIS 3.0 schema.
import { describe, expect, it } from "vitest";
import { PREMIS_EVENT_TYPES, writePremis, type PremisDocument } from "./premis.js";
import { premisSchemaProblems } from "./premis.schema.fixtures.js";

const A = "a".repeat(64);
const B = "b".repeat(64);
const USER = "user:11111111-1111-4111-8111-111111111111";

const FULL: PremisDocument = {
  objects: [
    {
      sha256: A,
      bytes: 123_456,
      originalName: "Invented letter, 1902.tif",
      format: { name: "Tagged Image File Format", version: "6", puid: "fmt/353" },
    },
    { sha256: B, bytes: 9, mediaType: "application/octet-stream" },
  ],
  events: [
    {
      id: "attach:1",
      type: "ingestion",
      at: "2026-12-01T10:00:00.123Z",
      outcome: "success",
      detail: "Attached to a record.",
      agents: [
        { id: USER, role: "implementer" },
        { id: "software:oculus", role: "executing program" },
      ],
      objects: [{ sha256: A, role: "outcome" }],
    },
    {
      id: "fixity:9",
      type: "fixity check",
      at: "2026-12-02T10:00:00+00:00",
      outcome: "failure",
      outcomeNote: "mismatch",
      agents: [{ id: "software:oculus" }],
      objects: [{ sha256: A }],
    },
    {
      id: "noted",
      type: "validation",
      at: "2026-12-03T10:00:00Z",
      outcomeNote: "Only a note.",
      agents: [],
      objects: [{ sha256: B }],
    },
    {
      id: "migrate:1",
      type: "migration",
      at: "2026-12-04T10:00:00Z",
      outcome: "success",
      agents: [{ id: "software:oculus" }],
      objects: [
        { sha256: B, role: "source" },
        { sha256: A, role: "outcome" },
      ],
    },
  ],
  agents: [
    { id: USER, name: "Bea Invented", type: "person" },
    { id: "software:oculus", name: "Oculus", type: "software", version: "1.0" },
  ],
};

describe("writePremis (T-144b3)", () => {
  it("writes documents the PREMIS 3.0 schema accepts", async () => {
    const files = [
      writePremis(FULL),
      writePremis({ objects: [{ sha256: A, bytes: 0 }], events: [], agents: [] }),
      writePremis({
        objects: [
          { sha256: A, bytes: 1, format: { name: "Plain text", version: null, puid: null } },
        ],
        events: PREMIS_EVENT_TYPES.map((type, i) => ({
          id: `e${String(i)}`,
          type,
          at: "2026-12-14T00:00:00Z",
          outcome: "error" as const,
          agents: [],
          objects: [{ sha256: A }],
        })),
        agents: [],
      }),
      // Text that needs escaping, and characters XML can't hold at all.
      writePremis({
        objects: [{ sha256: A, bytes: 1, originalName: 'a <b> & \u0001 "c" \ud800.txt' }],
        events: [
          {
            id: "x&<y>",
            type: "virus check",
            at: "2026-12-14T00:00:00Z",
            outcome: "failure",
            outcomeNote: "Eicar-Test-Signature </eventOutcomeDetailNote><x>",
            agents: [{ id: "software:clamav" }],
            objects: [{ sha256: A }],
          },
        ],
        agents: [{ id: "software:clamav", name: "ClamAV \u0007", type: "software" }],
      }),
    ];
    expect(await premisSchemaProblems(files)).toEqual([]);
    // And the check itself bites: an event before its object, or no size type.
    const broken = writePremis(FULL);
    const reordered = broken.replace(
      /( {2}<object [\s\S]*?<\/object>\n)([\s\S]*?<\/event>\n)/,
      "$2$1",
    );
    expect(reordered).not.toBe(broken);
    expect(await premisSchemaProblems([reordered])).not.toEqual([]);
    expect(
      await premisSchemaProblems([broken.replace("<size>123456</size>", "<size>big</size>")]),
    ).not.toEqual([]);
  }, 60_000);

  it("puts the content's SHA-256, size, format and PRONOM key where PREMIS expects them", () => {
    const xml = writePremis(FULL);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<premis ')).toBe(true);
    expect(xml).toContain('version="3.0"');
    expect(xml).toContain(
      `<fixity><messageDigestAlgorithm>SHA-256</messageDigestAlgorithm><messageDigest>${A}</messageDigest>`,
    );
    expect(xml).toContain("<size>123456</size>");
    expect(xml).toContain(
      "<formatRegistry><formatRegistryName>PRONOM</formatRegistryName><formatRegistryKey>fmt/353</formatRegistryKey>",
    );
    expect(xml).toContain("<formatName>application/octet-stream</formatName>");
    expect(xml).toContain("<eventType>fixity check</eventType>");
    expect(xml).toContain("<linkingAgentRole>implementer</linkingAgentRole>");
    expect(xml.indexOf("<object ")).toBeLessThan(xml.indexOf("<event>"));
    expect(xml.indexOf("<event>")).toBeLessThan(xml.indexOf("<agent>"));
  });

  it("escapes markup and drops characters XML can't hold", () => {
    const xml = writePremis({
      objects: [{ sha256: A, bytes: 1, originalName: "<script>&\u0000￾" }],
      events: [],
      agents: [],
    });
    expect(xml).toContain("<originalName>&lt;script&gt;&amp;</originalName>");
    expect(xml).not.toContain("\u0000");
  });

  it("refuses input no caller should give", () => {
    const one = { sha256: A, bytes: 1 };
    const event = {
      id: "e",
      type: "ingestion" as const,
      at: "2026-12-14T00:00:00Z",
      agents: [],
      objects: [{ sha256: A }],
    };
    const bad: PremisDocument[] = [
      { objects: [], events: [], agents: [] },
      { objects: [{ sha256: "A".repeat(64), bytes: 1 }], events: [], agents: [] },
      { objects: [{ sha256: A, bytes: -1 }], events: [], agents: [] },
      { objects: [one, one], events: [], agents: [] },
      { objects: [one], events: [{ ...event, type: "eating" as never }], agents: [] },
      { objects: [one], events: [{ ...event, at: "yesterday" }], agents: [] },
      { objects: [one], events: [{ ...event, at: "2026-13-45T00:00:00Z" }], agents: [] },
      { objects: [one], events: [event, event], agents: [] },
      { objects: [one], events: [{ ...event, objects: [{ sha256: B }] }], agents: [] },
      { objects: [one], events: [{ ...event, agents: [{ id: "nobody" }] }], agents: [] },
      { objects: [one], events: [{ ...event, outcome: "maybe" as never }], agents: [] },
      {
        objects: [one],
        events: [],
        agents: [
          { id: "x", type: "software" },
          { id: "x", type: "software" },
        ],
      },
    ];
    for (const document of bad) expect(() => writePremis(document)).toThrow(TypeError);
  });
});
