// Printing records over HTTP (S-557): a sheet with the picture, place and
// accession the person may see, a copy to hand out without staff details, a
// set's records the person can't see left out and counted, and one asked for
// by ID refused. Every person, place and record here is invented.
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertTemplateVersion } from "@oculus/db";
import {
  INC,
  actorOf,
  field,
  makeAs,
  makeObject,
  objectDraft,
  ok,
  publishAs,
} from "./staff-api.fixtures.js";
import {
  codesOf,
  makeStaffCaller,
  type PersonName,
  type StaffCaller,
} from "./staff-caller.fixtures.js";

let c: StaffCaller;
const ids = { lamp: "", kettle: "", far: "" };
const root = () => ({ organizationId: c.w.a, actor: actorOf(c.w.root) });

/** The words drawn in a PDF. */
async function printed(as: PersonName, body: unknown) {
  const made = await c.call("POST", "/api/record-sheets", as, body);
  const raw = Buffer.from(made.raw).toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const bytes = Buffer.from(m[1] ?? "", "latin1");
    let text: string;
    try {
      text = inflateSync(bytes).toString("latin1");
    } catch {
      text = "";
    }
    for (const h of text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      out.push(new TextDecoder("windows-1252").decode(Buffer.from(h[1] ?? "", "hex")));
    }
  }
  return { ...made, text: out.join("\n") };
}

beforeAll(async () => {
  c = await makeStaffCaller({ rateLimits: { ead: 1_000 } }, { files: true });
  const { w } = c;
  ids.lamp = await makeAs(w, w.a, w.a1, objectDraft("Invented lamp"));
  ids.kettle = (await makeObject(w, w.a, w.a1, "Invented kettle")).id;
  ids.far = (await makeObject(w, w.a, w.a2, "Invented far clock")).id;
  await c.picture(ids.lamp, "The lamp from the front");
  const shelf = ok(
    await w.service.saveStorageLocation(
      root(),
      null,
      { siteId: w.a1, kind: "storage", name: "Invented vault", level: 0 },
      { expectedVersion: 0 },
    ),
  ).location.id;
  ok(
    await w.service.recordMove(root(), {
      recordId: ids.lamp,
      locationId: shelf,
      movedOn: "2026-01-02",
      reason: "placement",
    }),
  );
}, 120_000);

afterAll(async () => {
  await c.close();
});

describe("printing records", () => {
  it("prints a sheet with its fields, place and picture", async () => {
    const made = await printed("reader", { layout: "sheet", recordIds: [ids.lamp] });
    expect(made.status).toBe(200);
    expect(made.headers["content-disposition"]).toContain("records.pdf");
    expect(made.text).toContain("Invented lamp");
    expect(made.text).toContain("Place: Invented vault");
    expect(made.text).toContain("note: Tin.");
    expect(made.text).toContain("secret: Back room.");
    expect(Buffer.from(made.raw).toString("latin1")).toContain("/DCTDecode");
  });

  it("leaves staff details out of a copy to hand out", async () => {
    for (const layout of ["sheet", "card", "list"]) {
      const made = await printed("reader", {
        layout,
        recordIds: [ids.lamp],
        staffDetails: false,
      });
      expect(made.text).toContain("Tin.");
      expect(made.text).not.toContain("Back room");
      expect(made.text).not.toContain("vault");
    }
  });

  it("names in it only the linked records the public may know of (S-1826)", async () => {
    const { w } = c;
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-s1826",
        organizationId: w.a,
        label: "Linked thing",
        appliesTo: ["object"],
        fields: [
          field("rights", "rights"),
          field("related", "record_link", { label: "Related", repeatable: true }),
        ],
      }),
    );
    const shown = await makeAs(w, w.a, w.a1, objectDraft("Invented shown clock"));
    await publishAs(w, w.a, shown);
    const from = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "Invented linked chair",
      templateKey: "t-s1826",
      fields: {
        rights: { uri: INC },
        related: [
          { recordId: shown, label: "Invented shown clock" },
          { recordId: ids.kettle, label: "Invented hidden kettle" },
        ],
      },
    });
    const print = (staffDetails: boolean) =>
      printed("reader", { layout: "sheet", recordIds: [from], staffDetails });
    const out = await print(false);
    expect(out.text).toContain("Invented shown clock");
    expect(out.text).not.toContain("hidden kettle");
    expect((await print(true)).text).toContain("Invented hidden kettle");
  });

  it("refuses a record the person can't see, and leaves one out of a set", async () => {
    const far = { layout: "card", recordIds: [ids.lamp, ids.far] };
    expect((await printed("cataloger", far)).status).toBe(404);
    expect((await printed("stranger", { layout: "card", recordIds: [ids.lamp] })).status).toBe(404);
    expect((await printed("donor", { layout: "card", recordIds: [ids.lamp] })).status).toBe(404);
    const id = "77777777-7777-4777-8777-777777777777";
    ok(
      await c.service.saveRecordSet({ ...root(), siteId: c.w.a1 }, id, {
        name: "Kitchen things",
        shared: true,
        contents: { recordIds: [ids.lamp, ids.kettle, ids.far] },
        expectedVersion: 0,
      }),
    );
    const made = await printed("cataloger", { layout: "list", setId: id });
    expect(made.text).toContain("1 more isn't printed here");
    expect(made.text).toContain("Kitchen things");
    expect(made.text).toContain("Invented kettle");
    expect(made.text).not.toContain("far clock");
    expect((await printed("other", { layout: "list", setId: id })).status).toBe(404);
  });

  it("refuses a request it doesn't understand", async () => {
    const codes = async (body: unknown) =>
      codesOf(await c.call("POST", "/api/record-sheets", "reader", body));
    expect(await codes({ layout: "poster", recordIds: [ids.lamp] })).toEqual(["invalid_choice"]);
    expect(await codes({ layout: "card" })).toEqual(["invalid_list"]);
    expect(await codes({ layout: "card", recordIds: [ids.lamp, ids.lamp] })).toEqual([
      "invalid_list",
    ]);
    expect(await codes({ layout: "card", recordIds: [ids.lamp], money: true })).toEqual([
      "invalid_request",
    ]);
  });
});
