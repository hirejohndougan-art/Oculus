// Place pages, what is near a place and the map by year (T-211 to T-213,
// D-1201), on real public hosts: dates and photos in order with undated ones
// apart, people, exhibits, distances that say "about" for an estimate, no
// hidden position, a blurred one only to about a kilometer, no link only
// staff see, and places without dates listed, never dropped. Every name is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertTemplateVersion } from "@oculus/db";
import { pngOf } from "../../service/src/images.fixtures.js";
import { makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { liveMapAssets } from "./live-map.js";
import { distanceWords, inYear, metersBetween } from "./public-places.js";
import { FILE_NAME_HEADER } from "./staff-api.js";
import { INC, actorOf, makeAs, ok, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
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
/** A section of a page, by its heading's ID. */
const section = (page: string, id: string): string =>
  new RegExp(`<h2 id="${id}">.*?</section>`).exec(page)?.[0] ?? "";

async function place(
  title: string,
  at: [number, number] | null,
  fields: object = {},
  publish = true,
): Promise<string> {
  const id = await makeAs(h.w, h.w.a, h.w.a1, {
    kind: "place",
    title,
    templateKey: "t-place",
    ...(at === null ? {} : { coordinates: { lat: at[0], lng: at[1] } }),
    fields,
  });
  if (publish) await publishAs(h.w, h.w.a, id);
  return id;
}
let pixels = 0;
async function photo(title: string, fields: object): Promise<string> {
  const id = await makeAs(h.w, h.w.a, h.w.a1, {
    kind: "digital_asset",
    mediaType: "image/png",
    title,
    templateKey: "t-dated",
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
const at = (id: string) => ({ recordId: id, label: "there" });

let cafe = "";
let mill = "";
let town = "";
let person = "";
let photos: Record<string, string> = {};

beforeAll(async () => {
  h = await makeExhibitHosts();
  const { w } = h;
  const list = (key: string, values: readonly string[]) =>
    field(key, "list", { options: values.map((value) => ({ value, label: value })) });
  for (const template of [
    {
      key: "t-place",
      appliesTo: ["place"],
      fields: [
        field("description", "long_text"),
        field("part_of", "record_link", { recordKinds: ["place"], repeatable: true }),
        field("opened", "date"),
        field("closed", "date"),
        list("standing", ["standing", "moved", "gone", "unknown"]),
        field("moved", "date", { repeatable: true }),
        { ...list("location_certainty", ["exact", "approximate", "area"]), visibility: "staff" },
      ],
    },
    { key: "t-person", appliesTo: ["agent"], fields: [field("description", "long_text")] },
    {
      key: "t-dated",
      appliesTo: ["digital_asset"],
      fields: [
        field("rights", "rights"),
        field("made", "text"),
        field("place_link", "record_link", { recordKinds: ["place"] }),
        field("staff_place", "record_link", { recordKinds: ["place"], visibility: "staff" }),
        field("who", "record_link", { recordKinds: ["agent"] }),
      ],
    },
  ]) {
    ok(
      await insertTemplateVersion(w.db, { organizationId: w.a, label: template.key, ...template }),
    );
  }
  for (const [template, entries] of [
    [
      "t-place",
      [
        { field: "description", term: "description" },
        { field: "part_of", term: "isPartOf" },
      ],
    ],
    ["t-person", [{ field: "description", term: "description" }]],
    [
      "t-dated",
      [
        { field: "rights", term: "rights" },
        { field: "made", term: "date" },
        { field: "place_link", term: "spatial" },
        { field: "who", term: "contributor" },
      ],
    ],
  ] as const) {
    ok(
      await w.service.saveDublinCoreMapping(root(), template, { entries }, { expectedVersion: 0 }),
    );
  }
  cafe = await place("Fern's Cafe", [29.46, -95.05], {
    opened: "1922",
    closed: "1948~",
    standing: "gone",
    location_certainty: "exact",
  });
  // About 220 meters north, its position an estimate.
  mill = await place("Rope Mill", [29.462, -95.05], { opened: "1910", standing: "standing" });
  town = await place("Inventedville", [29.4601, -95.0501], { location_certainty: "area" });
  await place("Draft Place", [29.4604, -95.05], { opened: "1900" }, false);
  await place("Old Depot", [29.4701, -95.05], {
    opened: "1880",
    moved: ["1975"],
    standing: "moved",
    location_certainty: "exact",
  });
  person = await makeAs(w, w.a, w.a1, {
    kind: "agent",
    agentType: "person",
    title: "Quill, Imogen",
    templateKey: "t-person",
    fields: {},
  });
  await publishAs(w, w.a, person);
  photos = {
    late: await photo("Cafe in the forties", { made: "1941", place_link: at(cafe) }),
    early: await photo("Cafe opening day", {
      made: "1922-05",
      place_link: at(cafe),
      who: at(person),
    }),
    circa: await photo("Cafe counter", { made: "circa 1935", place_link: at(cafe) }),
    undated: await photo("Cafe someday", { place_link: at(cafe) }),
    staffOnly: await photo("Kept to staff", { made: "1930", staff_place: at(cafe) }),
    mill: await photo("Mill workers", { made: "1912", place_link: at(mill) }),
    millStaff: await photo("Mill secret", { made: "1913", staff_place: at(mill) }),
  };
  for (const [id, precision] of [
    [await photo("A hidden grotto", {}), "hidden"],
    [await photo("A blurred grove", {}), "blurred"],
    [await photo("A plain pump", {}), "exact"],
  ] as const) {
    ok(
      await w.service.setRecordPosition(root(), id as never, {
        position: { latitude: 29.4603, longitude: -95.05, precision },
      }),
    );
  }
  await h.exhibit(w.a1, "Cafes of Inventedville", [
    h.page("/exhibits/cafes", "Cafes", [
      { type: "featured", recordId: photos.early, description: "Opening day" },
    ]),
    h.page("/exhibits/cafes/two", "More cafes"),
  ]);
}, 180_000);
afterAll(() => h.close());

describe("a place's page (T-212)", () => {
  it("shows its dates, what became of it and how sure its position is", async () => {
    const page = await body(`/records/${cafe}`);
    expect(page).toMatch(/<dt>Opened<\/dt> <dd>1922<\/dd>/);
    expect(page).toMatch(/<dt>Closed<\/dt> <dd>[^<]*1948<\/dd>/);
    expect(page).toContain("<dd>Gone</dd>");
    expect(page).toContain("<dd>Exact</dd>");
    expect(await body(`/records/${mill}`)).toContain("<dd>Approximate</dd>");
    expect(await body(`/records/${town}`)).toContain("<dd>An area, not one spot</dd>");
  });

  it("puts photos in date order, undated ones last, and lists none twice", async () => {
    const page = await body(`/records/${cafe}`);
    const shown = section(page, "place-photos");
    const order = [
      "Cafe opening day",
      "Cafe counter",
      "Cafe in the forties",
      "Date not known",
      "Cafe someday",
    ];
    const found = order.map((t) => shown.indexOf(t));
    expect(found).toEqual([...found].sort((a, b) => a - b));
    expect(found).not.toContain(-1);
    expect(page).not.toContain('id="item-naming"');
    expect(page).not.toContain("Kept to staff");
  });

  it("names the people and exhibits its photos lead to", async () => {
    const page = await body(`/records/${cafe}`);
    expect(section(page, "place-people")).toContain(
      `<a href="/records/${person}">Quill, Imogen</a>`,
    );
    expect(section(page, "place-stories")).toContain('href="/exhibits/cafes"');
  });

  it("allows its map's tiles, and leaves another name's page as it was", async () => {
    const reply = await h.get("a1", `/records/${cafe}`);
    expect(reply.headers["content-security-policy"]).toMatch(/img-src 'self' https:/);
    const other = await h.get("a1", `/records/${person}`);
    expect(other.body).not.toMatch(/place-photos|place-map/);
    expect(other.headers["content-security-policy"]).not.toMatch(/img-src 'self' https:/);
  });
});

describe("nearby (T-213)", () => {
  it("lists places by distance, says about for an estimate", async () => {
    const near = section(await body(`/records/${cafe}`), "place-nearby");
    expect(near).toMatch(/Rope Mill<\/a> <span class="muted">about 7\d0 ft \(220 m\)/);
    expect(near).toMatch(/Old Depot<\/a> <span class="muted">0\.7 mi \(1\.1 km\)/);
    expect(near).not.toMatch(/Draft Place|Inventedville</);
  });

  it("shows nearby pictures only where a public link places them", async () => {
    const near = section(await body(`/records/${cafe}`), "place-nearby");
    expect(near).toContain("Mill workers");
    expect(near).not.toContain("Mill secret");
    expect(near).not.toContain("Cafe counter");
    // A hidden position is said nowhere; a blurred one never closer than a kilometer.
    expect(near).not.toContain("hidden grotto");
    expect(near).toMatch(/A blurred grove<\/span>.*?<span class="muted">about [\d.]+ mi \(1 km\)/);
    expect(near).toMatch(/A plain pump<\/span>.*?<span class="muted">100 ft \(30 m\)/);
  });

  it("says distances in words", () => {
    expect(distanceWords(4, {})).toBe("50 ft (10 m)");
    expect(distanceWords(1609.344, {})).toBe("1 mi (1.6 km)");
    expect(distanceWords(120, { blurred: true })).toBe("about 0.6 mi (1 km)");
    expect(metersBetween({ lat: 0, lng: 179.999 }, { lat: 0, lng: -179.999 })).toBeLessThan(250);
  });
});

describe("the map by year (T-211)", () => {
  it("is certain only when the dates are", () => {
    const h1 = { opened: "1902", closed: "1931" };
    expect(inYear(h1, 1901).was).toBe("not");
    expect(inYear(h1, 1902).was).toBe("there");
    expect(inYear(h1, 1931).was).toBe("there");
    expect(inYear(h1, 1932).was).toBe("not");
    expect(inYear({ opened: "1902~" }, 1899).was).toBe("maybe");
    expect(inYear({ opened: "1902~" }, 1890).was).toBe("not");
    expect(inYear({ opened: "1902" }, 1950).was).toBe("maybe");
    expect(inYear({ opened: "1902", standing: "standing" }, 1950).was).toBe("there");
    expect(inYear({ closed: "1931" }, 1920).was).toBe("maybe");
    expect(inYear({ closed: "1931" }, 1940).was).toBe("not");
    expect(inYear({ standing: "standing" }, 1950).was).toBe("unknown");
    expect(inYear(undefined, 1950).was).toBe("unknown");
    expect(inYear({ opened: "1902", moved: ["1975"] }, 1950).moved).toBe(true);
    expect(inYear({ opened: "1902", moved: ["1975"] }, 1980).moved).toBeUndefined();
    expect(inYear({ opened: "1902", standing: "moved" }, 1980).moved).toBe(true);
  });

  it("shows the places of a year, and lists apart those with no dates", async () => {
    const page = await body("/places?view=map&year=1925");
    const [, there = "", maybe = "", unknown = ""] = page.split(
      /<h2> ?(?:There in|May have been there in|Dates not known)/,
    );
    expect(there).toMatch(/Fern&#39;s Cafe/);
    expect(there).toMatch(/Rope Mill/);
    expect(maybe).toContain("Old Depot");
    expect(maybe).toContain("moved at some time, so not on this map");
    expect(unknown).toMatch(/Inventedville/);
    expect(page).toContain("1925: 2 there, 1 may have been there, 1 with no dates");
    // Only the two that stood there are pinned, one marked as an estimate.
    expect(page).toContain("<title>Rope Mill (approximate location)</title>");
    expect(page).toContain("<title>Fern&#39;s Cafe</title>");
    expect(page).not.toContain("<title>Old Depot</title>");
    expect(page).not.toContain("Draft Place");
    expect(await body("/places?view=map&year=1960")).not.toContain("Fern&#39;s Cafe");
  });

  it("has a year box and button that work without the slider", async () => {
    const page = await body("/places?view=map");
    expect(page).toContain('type="number" inputmode="numeric" min="1880"');
    expect(page).toContain('<button type="submit">Show</button>');
    expect(page).toContain("4 places, from every year");
    expect(page).toMatch(/<script src="\/site\/year-map\.js\?v=/);
    expect((await h.get("a1", "/site/year-map.js", "*/*")).statusCode).toBe(200);
    for (const bad of [
      "view=globe",
      "view=map&year=soon",
      "view=map&year=9999",
      "view=map&year=0",
    ]) {
      expect((await h.get("a1", `/places?${bad}`)).statusCode, bad).toBe(404);
    }
  });

  it("says so where no place has a date, and gives another site nothing of this one's", async () => {
    const reply = await h.get("a2", "/places?view=map");
    expect(reply.body).toContain("No place here has an opening or closing date yet.");
    expect(reply.body).not.toContain("Rope Mill");
  });
});

describe("a tour (T-214)", () => {
  const ROUTE = "29.46000,-95.05000;29.46100,-95.05100;29.46200,-95.05000";
  const tour = (by: string, more: object = {}) => ({
    type: "map",
    heading: "Around Inventedville",
    places: [mill, cafe, town].map((recordId) => ({ recordId })),
    tour: { by, ...more },
  });

  it("numbers the stops in order, draws the line and links directions", async () => {
    await h.exhibit(h.w.a1, "A walk", [
      h.page("/exhibits/walk", "A walk", [tour("walking", { route: ROUTE })]),
      h.page("/exhibits/walk/two", "A drive", [tour("driving")]),
    ]);
    const page = await body("/exhibits/walk");
    const stops = [
      ...page.matchAll(/<li id="page-map-1-stop-(\d)"[^>]*> <a href="\/records\/([^"]+)"/g),
    ];
    expect(stops.map((s) => [s[1], s[2]])).toEqual([
      ["1", mill],
      ["2", cafe],
      ["3", town],
    ]);
    expect(page).toMatch(/Walking tour · 3 stops · about 950 ft \(290 m\)/);
    expect(page.match(/<polyline/g)).toHaveLength(2);
    expect(page).toMatch(/points="\d+,\d+ \d+,\d+ \d+,\d+"/);
    expect(page).toContain("<title>Stop 1: Rope Mill (approximate location)</title>");
    expect(page).toContain(
      "https://www.google.com/maps/dir/?api=1&amp;destination=29.460000%2C-95.050000&amp;travelmode=walking",
    );
    // Its stops, numbered, and its line for the map that moves (S-3121).
    expect(page).toMatch(/data-at="29\.462,-95\.05" data-approximate="" data-number="1"/);
    if (liveMapAssets() !== null) expect(page).toContain("&quot;route&quot;:[[");
    // Without scripts there is no button that does nothing.
    expect(page).toContain("data-tour-me hidden");
    // No line is made up between the stops of one nobody drew.
    const drive = await body("/exhibits/walk/two");
    expect(drive).not.toContain("<polyline");
    expect(drive).toContain("travelmode=driving");
    expect(drive).toContain("Driving tour · 3 stops<");
  });

  it("asks where the phone is only on its page's button, and sends nothing", async () => {
    const reply = await h.get("a1", "/exhibits/walk");
    expect(reply.headers["content-security-policy"]).toContain("script-src 'self'");
    const script = (await h.get("a1", "/site/tour.js", "*/*")).body;
    expect(script).toContain("watchPosition");
    expect(script).not.toMatch(
      /fetch|XMLHttpRequest|sendBeacon|localStorage|cookie|history|getCurrentPosition/,
    );
    expect(script.indexOf("watchPosition")).toBeGreaterThan(script.indexOf('"click"'));
  });
});

// Last: the map by year counts the places above.
describe("where a place is (T-210j)", () => {
  it("says where it is at the top, linked to the larger place, and never names one that isn't public", async () => {
    const county = await place("Invented County", null);
    const secret = await place("Secret County", null, {}, false);
    const shop = await place("Hat Shop", null, {
      part_of: [
        { recordId: county, label: "Invented <County>" },
        { recordId: secret, label: "Secret County" },
      ],
    });
    const page = await body(`/records/${shop}`);
    const facts = /<dl class="item-facts place-facts">.*?<\/dl>/.exec(page)?.[0] ?? "";
    expect(facts).toMatch(
      new RegExp(
        `<dt>Located in</dt> <dd><a href="[^"]*/records/${county}">Invented &lt;County&gt;</a></dd>`,
      ),
    );
    expect(page).not.toContain("Secret County");
    // A place that is in none has no such line.
    expect(await body(`/records/${county}`)).not.toContain("Located in");
  });
});
