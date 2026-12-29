// The full map (S-3120, D-1490) on real public hosts: every public place and
// item with a position, none hidden or unpublished, a blurred one only as an
// estimate, a record placed by a link only staff see never named at its pin,
// the page a pin opens, and the page gone where a site hides it. Every name is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertTemplateVersion } from "@oculus/db";
import { pngOf } from "../../service/src/images.fixtures.js";
import { makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { liveMapAssets } from "./live-map.js";
import { FILE_NAME_HEADER } from "./staff-api.js";
import { INC, actorOf, hideStandardPages, makeAs, ok, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
let depot = "";
let photo = "";
let pump = "";
let grove = "";
let grotto = "";
let draft = "";
let kept = "";
const root = () => ({ organizationId: h.w.a, actor: actorOf(h.w.root) });
const field = (key: string, kind: string, extra: object = {}) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});
const body = async (url: string): Promise<string> => {
  const reply = await h.get("a1", url);
  expect(reply.statusCode, url).toBe(200);
  return reply.body.replaceAll(/\s+/g, " ").replaceAll(/ (?=>)/g, "");
};
const place = (title: string, at: [number, number] | null, fields: object = {}) =>
  makeAs(h.w, h.w.a, h.w.a1, {
    kind: "place",
    title,
    templateKey: "t-place",
    ...(at === null ? {} : { coordinates: { lat: at[0], lng: at[1] } }),
    fields,
  });
let pixels = 0;
async function picture(title: string, fields: object = {}): Promise<string> {
  const id = await makeAs(h.w, h.w.a, h.w.a1, {
    kind: "digital_asset",
    mediaType: "image/png",
    title,
    templateKey: "t-picture",
    fields: { rights: { uri: INC }, ...fields },
  });
  pixels += 1;
  const sent = await h.staff(
    h.w.root,
    "POST",
    `/api/records/${id}/files`,
    pngOf(30 + pixels, 20, new Uint8Array([pixels])),
    {
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: "private-name.png",
    },
  );
  expect([200, 201], sent.body).toContain(sent.statusCode);
  await publishAs(h.w, h.w.a, id);
  return id;
}

beforeAll(async () => {
  h = await makeExhibitHosts();
  const { w } = h;
  for (const template of [
    {
      key: "t-place",
      appliesTo: ["place"],
      fields: [
        field("description", "long_text"),
        field("opened", "date"),
        field("location_certainty", "list", {
          options: ["exact", "approximate"].map((value) => ({ value, label: value })),
          visibility: "staff",
        }),
      ],
    },
    {
      key: "t-picture",
      appliesTo: ["digital_asset"],
      fields: [
        field("rights", "rights"),
        field("place_link", "record_link", { recordKinds: ["place"] }),
        field("staff_place", "record_link", { recordKinds: ["place"], visibility: "staff" }),
      ],
    },
  ]) {
    ok(
      await insertTemplateVersion(w.db, { organizationId: w.a, label: template.key, ...template }),
    );
  }
  ok(
    await w.service.saveDublinCoreMapping(
      root(),
      "t-picture",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "place_link", term: "spatial" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  ok(
    await w.service.saveDublinCoreMapping(
      root(),
      "t-place",
      { entries: [{ field: "description", term: "description" }] },
      { expectedVersion: 0 },
    ),
  );
  depot = await place("Invented depot", [29.46, -95.05], {
    opened: "1902",
    location_certainty: "exact",
  });
  const nowhere = await place("Place with no position", null);
  for (const id of [depot, nowhere]) await publishAs(w, w.a, id);
  draft = await place("Unpublished parlor", [29.4604, -95.05]);
  const there = { recordId: depot, label: "there" };
  photo = await picture("Crowd at the depot", { place_link: there });
  kept = await picture("Kept to staff", { staff_place: there });
  pump = await picture("A plain pump");
  grove = await picture("A blurred grove");
  grotto = await picture("A hidden grotto");
  for (const [id, precision] of [
    [pump, "exact"],
    [grove, "blurred"],
    [grotto, "hidden"],
  ] as const) {
    ok(
      await w.service.setRecordPosition(root(), id as never, {
        position: { latitude: 29.4633, longitude: -95.0533, precision },
      }),
    );
  }
}, 180_000);
afterAll(() => h.close());

describe("the full map (S-3120)", () => {
  it("lists every public place and item with a position, and pins them", async () => {
    const page = await body("/map");
    expect(page).toContain("<h1>Map</h1>");
    expect(page).toMatch(
      new RegExp(`<li data-at="29.46,-95.05" data-id="${depot}" data-kind="place">`),
    );
    expect(page).toMatch(/Invented depot<\/a> <span class="muted">opened 1902<\/span>/);
    expect(page).toContain(`data-at="29.4633,-95.0533" data-id="${pump}" data-kind="item">`);
    expect(page).toContain('<svg class="map"');
    const reply = await h.get("a1", "/map");
    expect(reply.headers["content-security-policy"]).toMatch(
      /img-src 'self' https:\/\/tile\.openstreetmap\.org/,
    );
  });

  it("names nothing hidden, unpublished or without a position, and blurs what is blurred", async () => {
    const page = await body("/map");
    for (const kept of ["hidden grotto", "Unpublished parlor", "no position", "Kept to staff"]) {
      expect(page).not.toContain(kept);
    }
    expect(page).toContain(
      `data-at="29.465,-95.055" data-id="${grove}" data-kind="item" data-approximate="">`,
    );
    // Placed by its link alone: found at its place's pin.
    expect(page).not.toContain("Crowd at the depot");
  });

  it("shows what is at a pin, by public links only", async () => {
    const page = await body(`/map?at=${depot}`);
    const at = /<div data-at-pin>.*?<\/div>/.exec(page)?.[0] ?? "";
    expect(at).toContain("Crowd at the depot");
    expect(at).toContain(`/site/images/${photo}/`);
    expect(at).toContain(`<a href="/records/${depot}">See everything about Invented depot</a>`);
    expect(page).not.toContain("Kept to staff");
    expect(await body(`/map?at=${pump}`)).toContain("A plain pump");
  });

  it("answers anything without a public pin as a page that isn't there", async () => {
    for (const bad of [grotto, draft, photo, "x", "", `${depot}&at=${pump}`]) {
      expect((await h.get("a1", `/map?at=${bad}`)).statusCode, bad).toBe(404);
    }
    expect((await h.get("a2", `/map?at=${depot}`)).statusCode).toBe(404);
    const other = await h.get("a2", "/map");
    expect(other.statusCode).toBe(200);
    expect(other.body).toContain("Nothing here has a place on the map yet.");
    expect(other.body).not.toContain("Invented depot");
  });

  it("names some records of a records map, by public positions and links only (S-3121)", async () => {
    const staffOnly = kept;
    const page = await body(`/map?here=${photo},${pump},${grotto},${staffOnly},${draft}`);
    const at = /<div data-at-pin>.*?<\/ul>/.exec(page)?.[0] ?? "";
    expect(at).toContain("Crowd at the depot");
    expect(at).toContain("A plain pump");
    for (const secret of ["hidden grotto", "Kept to staff", "Unpublished parlor"]) {
      expect(page).not.toContain(secret);
    }
    for (const bad of [
      grotto,
      staffOnly,
      "x",
      "",
      `${pump}&here=${photo}`,
      `${pump}&at=${pump}`,
      Array.from({ length: 13 }, () => pump).join(","),
    ]) {
      expect((await h.get("a1", `/map?here=${bad}`)).statusCode, bad).toBe(404);
    }
    expect((await h.get("a2", `/map?here=${pump}`)).statusCode).toBe(404);
  });

  it("moves where the build made its script, and leads there from the smaller maps", async () => {
    const page = await body("/map");
    if (liveMapAssets() === null) expect(page).not.toContain("data-live-map");
    else {
      expect(page).toContain("data-live-map=");
      expect(page).toMatch(/<script src="\/site\/live-map\.js\?v=/);
      expect((await h.get("a1", "/site/live-map.js", "*/*")).statusCode).toBe(200);
      expect((await h.get("a1", "/site/live-map.css", "*/*")).statusCode).toBe(200);
    }
    for (const url of ["/places?view=map", `/records/${depot}`]) {
      expect(await body(url), url).toContain('<a href="/map" data-live-from>Open the full map</a>');
    }
  });

  it("isn't there, nor linked, where the site hides it", async () => {
    await hideStandardPages(h.w, ["map"]);
    expect((await h.get("a1", "/map")).statusCode).toBe(404);
    expect((await h.get("a1", `/map?at=${depot}`)).statusCode).toBe(404);
    expect(await body("/places?view=map")).not.toContain('href="/map"');
    await hideStandardPages(h.w, []);
  });
});
