// "People and places", Collections, Subjects and Browse (S-2900 to S-2930) on
// real public hosts: what each lists and counts, and that nothing a draft, a
// withdrawn, held or marked record, another site's, or a link only staff see
// holds is ever listed, counted, lettered or named, whatever the last
// background pass left behind. Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  insertTemplateVersion,
  publicTermCountsForStaff,
  sql,
  writeOaiStamps,
  writePublicSearchDocuments,
} from "@oculus/db";
import { publicRecordsWithName } from "@oculus/db/public-lists";
import { pngOf } from "../../service/src/images.fixtures.js";
import { HOSTS, makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { FILE_NAME_HEADER } from "./staff-api.js";
import { INC, actorOf, makeAs, ok, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
const ids: Record<string, string> = {};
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
const tidy = (html: string) => html.replaceAll(/\s+/g, " ").replaceAll(/ (?=>)/g, "");
const main = (html: string) =>
  tidy(html.slice(html.indexOf('<main id="main"'), html.indexOf("</main>")));
const body = async (url: string, host: "a1" | "a2" = "a1"): Promise<string> => {
  const reply = await h.get(host, url);
  expect(reply.statusCode, url).toBe(200);
  return main(reply.body);
};
const status = async (url: string) => (await h.get("a1", url)).statusCode;
/** Each name of a list with what is under it: `["Quill, Imogen | 1866 to 1934 · 3 records"]`. */
const listed = (page: string) =>
  [
    ...(/<ul class="name-list">.*?<\/ul>/.exec(page)?.[0] ?? "").matchAll(
      /<a href="[^"]*">([^<]*)<\/a>(?:<small>([^<]*)<\/small>)?/g,
    ),
  ].map((m) => `${m[1] ?? ""}${m[2] === undefined ? "" : ` | ${m[2]}`}`);
const tabs = (page: string) =>
  [...(/<ul class="list-tabs">.*?<\/ul>/.exec(page)?.[0] ?? "").matchAll(/>([^<>]+)<\/a>/g)].map(
    (m) => (m[1] ?? "").trim(),
  );
const letters = (page: string) =>
  [...(/<ul class="letter-bar">.*?<\/ul>/.exec(page)?.[0] ?? "").matchAll(/>([^<>]+)<\/a>/g)].map(
    (m) => (m[1] ?? "").trim(),
  );
const cards = (page: string) =>
  [
    ...(/<ul class="home-cards">.*?<\/ul>/.exec(page)?.[0] ?? "").matchAll(
      /<span class="home-card-title">([^<]*)</g,
    ),
  ].map((m) => m[1]);

/** What the background pass writes, from what is public now. */
async function pass(site = h.w.a1, host: keyof typeof HOSTS = "a1"): Promise<void> {
  const counted = await publicTermCountsForStaff(h.w.db, h.w.a, site, {
    baseUrl: `${HOSTS[host]}/records/`,
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  await writeOaiStamps(h.w.db, h.w.a, site, counted.value.fingerprints);
  await writePublicSearchDocuments(h.w.db, h.w.a, site, counted.value.searchDocuments);
}

async function make(
  key: string,
  draft: Record<string, unknown>,
  { publish = true, site = h.w.a1 } = {},
): Promise<string> {
  const id = await makeAs(h.w, h.w.a, site, draft);
  if (publish) await publishAs(h.w, h.w.a, id);
  return (ids[key] = id);
}
const agent = (title: string, agentType = "person") => ({
  kind: "agent",
  agentType,
  title,
  templateKey: "t-name",
  fields: {},
});
const place = (title: string, fields: object = {}) => ({
  kind: "place",
  title,
  templateKey: "t-spot",
  fields,
});
const item = (title: string, fields: object = {}, more: object = {}) => ({
  kind: "object",
  title,
  templateKey: "t-thing",
  fields: { rights: { uri: INC }, ...fields },
  ...more,
});
const link = (key: string) => ({ recordId: ids[key] ?? "", label: "there" });
let pixels = 0;
/** A published picture of its own, or of what it stands for. */
async function picture(key: string, title: string, represents?: string, fields = {}) {
  const id = await makeAs(h.w, h.w.a, h.w.a1, {
    kind: "digital_asset",
    mediaType: "image/png",
    title,
    templateKey: "t-scan",
    ...(represents === undefined ? {} : { represents }),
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
  return (ids[key] = id);
}

beforeAll(async () => {
  h = await makeExhibitHosts(undefined, true);
  const { w } = h;
  const subject = field("subjects", "text", { repeatable: true });
  const things = [
    field("rights", "rights"),
    subject,
    field("made", "text"),
    field("who", "record_link", { recordKinds: ["agent"], repeatable: true }),
    field("where", "record_link", { recordKinds: ["place"] }),
    field("staff_who", "record_link", { recordKinds: ["agent"], visibility: "staff" }),
    field("staff_subject", "text", { visibility: "staff" }),
  ];
  const thingTerms = [
    { field: "rights", term: "rights" },
    { field: "subjects", term: "subject" },
    { field: "made", term: "date" },
    { field: "who", term: "contributor" },
    { field: "where", term: "spatial" },
  ];
  for (const [key, appliesTo, fields, entries] of [
    [
      "t-name",
      ["agent"],
      [
        field("description", "long_text"),
        field("kin", "record_link", { recordKinds: ["agent"] }),
        field("address", "text", { visibility: "staff" }),
      ],
      [
        { field: "description", term: "description" },
        { field: "kin", term: "relation" },
      ],
    ],
    [
      "t-spot",
      ["place"],
      [field("description", "long_text"), field("opened", "date")],
      [{ field: "description", term: "description" }],
    ],
    ["t-thing", ["object"], things, thingTerms],
    ["t-happening", ["event"], things, thingTerms],
    ["t-scan", ["digital_asset"], things, thingTerms],
    [
      "t-set",
      ["archival_unit"],
      [field("rights", "rights"), field("description", "long_text")],
      [
        { field: "rights", term: "rights" },
        { field: "description", term: "description" },
      ],
    ],
  ] as const) {
    ok(
      await insertTemplateVersion(w.db, {
        organizationId: w.a,
        key,
        label: key,
        appliesTo: [...appliesTo],
        fields: [...fields],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        root(),
        key,
        { entries: [...entries] },
        {
          expectedVersion: 0,
        },
      ),
    );
  }
  await make("quill", agent("Quill, Imogen, 1866-1934"));
  await make("jack", agent("Quill, Jack, Jr."));
  await make("elan", agent("Élan, Zoë"));
  await make("quills", agent("Quill family", "family"));
  await make("mill", agent("Rope Mill Company", "organization"));
  await make("cafe", place("Fern's Cafe", { opened: "1922" }));
  // Everything a visitor must never hear of.
  await make("draft", agent("Xanadu, Draft"), { publish: false });
  await make("withdrawn", agent("Yonder, Withdrawn"));
  await make("elsewhere", agent("Zed, Elsewhere"), { site: w.a2 });
  await make("held", agent("Vault, Held"));
  const unit = (title: string, level: string, more: object = {}) => ({
    kind: "archival_unit",
    level,
    title,
    templateKey: "t-set",
    fields: { rights: { uri: INC }, description: `Words of ${title}.` },
    ...more,
  });
  await make("papers", unit("Quill papers", "fonds"));
  await make("series", unit("Letters", "series", { parentId: ids.papers }));
  await make("empty", unit("Atlas collection", "collection"));
  await make("draftSet", unit("Secret collection", "collection"), { publish: false });
  await make(
    "letter",
    item(
      "A letter from Imogen",
      {
        subjects: [
          "Railroad stations--Texas--Dickinson--1960-1970",
          "Railroad stations--Texas",
          "Quill, Imogen, 1866-1934",
        ],
        who: [link("quill")],
        made: "1901",
      },
      { parentId: ids.series },
    ),
  );
  await make(
    "ledger",
    item(
      "A ledger",
      {
        subjects: ["Railroad stations--Texas--League City", "Ledgers"],
        who: [link("mill"), link("quill")],
      },
      { parentId: ids.papers },
    ),
  );
  await make("menu", item("A menu", { subjects: ["Fern's Cafe", "Ledgers"], where: link("cafe") }));
  await make("typed", item("Only typed", { subjects: ["Quill, Imogen, 1866-1934"] }));
  await make("staffLink", item("Linked by staff", { staff_who: link("jack") }));
  await make(
    "draftItem",
    item("A draft thing", {
      subjects: ["Secret drafts", "Quill, Jack, Jr.", "Railroad stations--Texas--Hidden Town"],
      who: [link("jack")],
    }),
    { publish: false },
  );
  await make("gone", item("A gone thing", { subjects: ["Gone things"], who: [link("jack")] }), {});
  const happening = (title: string, fields: object) => ({
    kind: "event",
    title,
    templateKey: "t-happening",
    fields: { rights: { uri: INC }, ...fields },
  });
  await make(
    "picnic",
    happening("Rope mill picnic", { made: "1952", who: [link("quill")], where: link("cafe") }),
  );
  await make("fair", happening("Rope mill fair", { made: "1931" }));
  await make("draftEvent", happening("Rope mill Secret meeting", { made: "1952" }), {
    publish: false,
  });
  await picture("portrait", "Portrait of Imogen", ids.quill);
  await picture("menuScan", "Scan of the menu", ids.menu);
  await picture("station", "The station", undefined, {
    subjects: ["Railroad stations", "Ledgers"],
    who: [link("quill")],
    where: link("cafe"),
  });
  await pass();
  await pass(w.a2, "a2");
  // After the pass: the index still has these three.
  for (const key of ["withdrawn", "gone"]) {
    const id = ids[key] ?? "";
    const [row] = await w.db.rows<{ version: number }>(
      sql`SELECT version FROM public.records WHERE id = ${id}::uuid`,
    );
    ok(await w.service.withdraw(root(), id as never, { expectedVersion: row?.version ?? 0 }));
  }
  await w.db.execute(sql`
    INSERT INTO public.record_nagpra_marks (organization_id, record_id, category, set_by)
    VALUES (${w.a}::uuid, ${ids.held ?? ""}::uuid, 'sacred_object', ${w.root}::uuid)`);
}, 240_000);
afterAll(() => h.close());

const HIDDEN =
  /Xanadu|Yonder|Zed, |Vault|Secret|draft thing|gone thing|Gone things|Hidden Town|Linked by staff/;

describe("People and places (S-2900)", () => {
  it("has a tab for each kind with how many there are, and the letters of the one open", async () => {
    const page = await body("/people");
    expect(page).toContain("<h1>People and places</h1>");
    expect(tabs(page)).toEqual(["People (3)", "Families (1)", "Organizations (1)", "Places (1)"]);
    expect(letters(page)).toEqual(["E", "Q"]);
    expect(listed(page)).toEqual(["Élan, Zoë"]);
    expect(tabs(await body("/places"))).toEqual(tabs(page));
  });

  it("lists a letter's names with their years and the records that name them", async () => {
    expect(listed(await body("/people?letter=Q"))).toEqual([
      // By link, by link and heading, by heading alone, in a picture and at an event: five.
      "Quill, Imogen | 1866 to 1934 · 5 records",
      "Quill, Jack, Jr.",
    ]);
    expect(listed(await body("/people?list=families"))).toEqual(["Quill family"]);
    expect(listed(await body("/people?list=organizations"))).toEqual([
      "Rope Mill Company | 1 record",
    ]);
    const places = await body("/places");
    expect(listed(places)).toEqual(["Fern&#39;s Cafe | Opened 1922 · 3 records"]);
    expect(places).toContain('href="/places?view=map"');
  });

  it("starts with those it has a picture of, and says their names as people do", async () => {
    const page = await body("/people");
    const first = /<ul class="picture-cards">.*?<\/ul>/.exec(page)?.[0] ?? "";
    expect(first).toContain("<b>Imogen Quill, 1866-1934</b>".replace(", 1866-1934", ""));
    expect(first).toContain("<small>1866 to 1934</small>");
    expect(first.match(/<li>/g)).toHaveLength(1);
    // No icon, silhouette or empty frame for the rest.
    expect(page).not.toContain("artifact-icons");
  });

  it("finds any of them by part of a name, whatever its case, order or accents", async () => {
    expect(listed(await body("/people?q=quill"))).toEqual([
      "Quill family | Family",
      "Quill, Imogen | 1866 to 1934 · 5 records",
      "Quill, Jack, Jr.",
    ]);
    expect(listed(await body("/people?q=imogen+quill"))).toHaveLength(1);
    expect(listed(await body("/people?q=zoe"))).toEqual(["Élan, Zoë"]);
    expect(listed(await body("/people?q=cafe"))).toEqual([
      "Fern&#39;s Cafe | Opened 1922 · 3 records · Place",
    ]);
    const none = await body("/people?q=%3Cb%3Enobody");
    expect(none).toContain("Nothing by that name");
    expect(none).not.toContain("<b>nobody");
    expect(await body("/people?q=...")).toContain("Nothing by that name");
  });

  it("never names, counts, letters or finds what isn't public now", async () => {
    for (const url of ["/people", "/people?letter=Q", "/people?list=families", "/places"]) {
      expect(await body(url), url).not.toMatch(HIDDEN);
    }
    for (const q of ["xanadu", "yonder", "zed", "vault", "draft", "elsewhere"]) {
      const page = await body(`/people?q=${q}`);
      expect(listed(page), q).toEqual([]);
      expect(page, q).toContain("0 found for");
    }
    for (const letter of ["X", "Y", "Z", "V"]) {
      expect(await status(`/people?letter=${letter}`), letter).toBe(404);
    }
    // A staff-only link, a draft's and a withdrawn record's name nobody.
    expect(listed(await body("/people?q=jack"))).toEqual(["Quill, Jack, Jr."]);
    // The other site's list has its own person alone.
    expect(tabs(await body("/people", "a2"))[0]).toBe("People (1)");
  });

  it("keeps the old addresses working, and has no page our links don't make", async () => {
    expect((await h.get("a1", "/people?before=x")).statusCode).toBe(404);
    for (const bad of [
      "page=0",
      "page=99",
      "page=x",
      "list=x",
      "list=places",
      "letter=QU",
      "list=a&list=b",
      "q=%00",
      "letter=Q&page=2",
    ]) {
      expect(await status(`/people?${bad}`), bad).toBe(404);
    }
    expect(await status("/places?list=people")).toBe(404);
  });
});

describe("Browse (S-2930)", () => {
  it("lists items only, those with a picture first, and says where the rest are", async () => {
    const page = await body("/browse");
    const shown = cards(page);
    expect(new Set(shown.slice(0, 2))).toEqual(new Set(["The station", "A menu"]));
    expect([...shown].sort()).toEqual([
      "A ledger",
      "A letter from Imogen",
      "A menu",
      "Linked by staff",
      "Only typed",
      "Rope mill fair",
      "Rope mill picnic",
      "The station",
    ]);
    expect(page).toContain('<a href="/collections">Collections</a>');
    expect(page).toContain('<a href="/people">People and places</a>');
    expect(page).not.toMatch(/Quill papers|Rope Mill|gone thing/);
  });

  it("counts items only in its filters", async () => {
    const page = await body("/browse?subject=Ledgers");
    expect(cards(page)).toHaveLength(3);
    expect(page).toMatch(/<strong>3 records<\/strong>/);
    expect(cards(page).at(-1)).toBe("A ledger");
  });

  it("leaves every kind to Search", async () => {
    expect(await body("/search?q=quill")).toMatch(/Quill papers/);
    expect(await body("/search?q=imogen")).toContain(`/records/${ids.quill ?? ""}`);
  });
});

describe("the Collections page (S-2930)", () => {
  it("lists every public collection with its picture, words and how many items are in it", async () => {
    const page = await body("/collections");
    expect(page).toContain("<h1>Collections</h1>");
    expect(page.indexOf("Atlas collection")).toBeLessThan(page.indexOf("Quill papers"));
    expect(page).toContain("Words of Quill papers.");
    // The letter in its series and the ledger; not the series itself.
    expect(page).toContain("2 items");
    expect(page).toContain("0 items");
    expect(page).not.toMatch(HIDDEN);
    expect(page).not.toContain(">Letters<");
  });

  it("is searched, and shown as a list", async () => {
    expect(await body("/collections?q=ATLAS")).not.toContain("Quill papers");
    expect(await body("/collections?q=secret")).toContain("No collection by that name");
    expect(listed(await body("/collections?view=list"))).toEqual([
      "Atlas collection | 0 items",
      "Quill papers | 2 items",
    ]);
    for (const bad of ["page=2", "page=x", "view=x", "q=a&q=b", "q=%00"]) {
      expect(await status(`/collections?${bad}`), bad).toBe(404);
    }
  });

  it("leads to the site's own live Collections page when it has one, never both", async () => {
    await h.pages(h.w.a2, [
      h.page("/our-collections", "Our Collections", [{ type: "collections" }]),
    ]);
    const reply = await h.get("a2", "/collections?q=x");
    expect([reply.statusCode, reply.headers.location]).toEqual([302, "/our-collections"]);
  });
});

describe("Subjects (S-2920)", () => {
  const heads = (page: string) =>
    [
      ...page.matchAll(
        /<li> ?<a href="\/subjects\?subject=[^"]*">([^<]*)<\/a><small>([^<]*)<\/small>/g,
      ),
    ].map((m) => `${m[1] ?? ""} | ${m[2] ?? ""}`);

  it("has a page for a subject: its records, each heading under its first part, once", async () => {
    const page = await body("/subjects?subject=Railroad%20stations");
    expect(page).toContain("<h1>Railroad stations</h1>");
    expect(page).toContain("3 records");
    expect(cards(page)[0]).toBe("The station");
    expect([...cards(page)].sort()).toEqual(["A ledger", "A letter from Imogen", "The station"]);
    expect(page).not.toMatch(HIDDEN);
  });

  it("narrows it by where and when, each choice with its count", async () => {
    const page = await body("/subjects?subject=Railroad%20stations");
    expect(page).toMatch(/>Dickinson \(1\)</);
    expect(page).toMatch(/>League City \(1\)</);
    expect(page).toMatch(/>1960 to 1970 \(1\)</);
    const there = await body("/subjects?subject=Railroad%20stations&where=League%20City");
    expect(cards(there)).toEqual(["A ledger"]);
    expect(there).toContain("Show all of them");
    expect(there).not.toMatch(/>1960 to 1970 \(/);
    expect(await status("/subjects?subject=Railroad%20stations&where=Hidden%20Town")).toBe(404);
    expect(
      await status("/subjects?subject=Railroad%20stations&where=League%20City&when=1960-1970"),
    ).toBe(404);
  });

  it("names the people and places in its records, and the subjects found with it", async () => {
    const page = await body("/subjects?subject=Railroad%20stations");
    const names = /id="subject-names".*?<\/section>/.exec(page)?.[0] ?? "";
    expect(listed(names)[0]).toBe("Quill, Imogen | 1866 to 1934 · 3 records");
    expect(names).toContain("Rope Mill Company");
    expect(names).toContain("Fern&#39;s Cafe");
    const beside = /id="subject-beside".*?<\/section>/.exec(page)?.[0] ?? "";
    expect(listed(beside)).toEqual(["Ledgers"]);
  });

  it("has no page for a subject only hidden records have, and leads a whole heading to its first part", async () => {
    for (const s of ["Secret%20drafts", "Gone%20things", "Nothing%20at%20all", ""]) {
      expect(await status(`/subjects?subject=${s}`), s).toBe(404);
    }
    const whole = await h.get("a1", "/subjects?subject=Railroad%20stations--Texas");
    expect([whole.statusCode, whole.headers.location]).toEqual([
      302,
      "/subjects?subject=Railroad%20stations",
    ]);
  });

  it("lists every subject, plain text ones too, without what isn't public now", async () => {
    // Its counts come from the background pass, made as the server starts.
    await expect.poll(() => status("/subjects")).toBe(200);
    const draw = (query: Record<string, string>) =>
      body(`/subjects?${new URLSearchParams(query).toString()}`);
    const page = await draw({});
    expect(letters(page)).toEqual(["F", "L", "Q", "R"]);
    expect(page).not.toMatch(HIDDEN);
    expect(heads(await draw({ letter: "R" }))).toEqual(["Railroad stations | 3 records"]);
    expect(heads(await draw({ q: "league" }))).toEqual(["Railroad stations | 3 records"]);
    expect(await draw({ q: "secret" })).toContain("No subject by that name");
    expect(await draw({ q: "hidden" })).toContain("No subject by that name");
  });
});

describe("a name's page as a card (S-2910)", () => {
  const card = (page: string) =>
    /<div class="name-card">.*?<section|<div class="name-card">.*/.exec(page)?.[0] ?? "";
  const frame = (page: string) => /<div class="name-frame">.*?<\/div>/.exec(page)?.[0] ?? "";
  const beside = (page: string) => /<div class="beside-lists">.*?<\/div>/.exec(page)?.[0] ?? "";
  const fileOf = async (id: string) =>
    (
      await h.w.db.rows<{ id: string }>(
        sql`SELECT id::text AS id FROM public.stored_files WHERE record_id = ${id}::uuid`,
      )
    )[0]?.id ?? "";

  it("says the name as people do, its years, and every record that names it once", async () => {
    const page = await body(`/records/${ids.quill ?? ""}`);
    expect(page).toContain("<h1>Imogen Quill</h1>");
    expect(card(page)).toContain('<p class="name-years">1866 to 1934</p>');
    expect(page).toContain("In our collection (5)");
    expect([...cards(page)].sort()).toEqual([
      "A ledger",
      "A letter from Imogen",
      "Only typed",
      "Rope mill picnic",
      "The station",
    ]);
    expect(beside(page)).toContain("Rope Mill Company");
    expect(beside(page)).toContain("Fern&#39;s Cafe");
    expect(beside(page)).toContain("/subjects?subject=Railroad%20stations");
    expect(page).toMatch(/Do you know more about Imogen\?/);
    expect(page).not.toMatch(/this item/i);
    expect(page).not.toMatch(HIDDEN);
  });

  it("shows the main picture in the frame, by the part staff chose", async () => {
    const at = `/records/${ids.quill ?? ""}`;
    expect(frame(await body(at))).toContain(`/site/images/${ids.portrait ?? ""}/`);
    const fileId = await fileOf(ids.portrait ?? "");
    const put = await h.staff(h.w.root, "PUT", `/api/authorities/${ids.quill ?? ""}/main-picture`, {
      fileId,
      part: { x: 0.25, y: 0, w: 0.5, h: 0.5 },
    });
    expect(put.statusCode, put.body).toBeLessThan(300);
    expect(frame(await body(at))).toContain('viewBox="2500 0 5000 5000"');
  });

  it("has the same card with the frame empty, with no word, icon or outline in it", async () => {
    const page = await body(`/records/${ids.jack ?? ""}`);
    expect(card(page)).toContain("<h1>Jack Quill Jr.</h1>");
    expect(frame(page)).toBe('<div class="name-frame"></div>');
    expect(card(page)).not.toMatch(/<svg|<img|artifact-icons/);
  });

  it("shows a place with no photo the drawing that fits it, and says so (S-3140)", async () => {
    const page = await body(`/records/${ids.cafe ?? ""}`);
    expect(page).toContain("/site/artifact-icons/general-store.svg");
    expect(page).toContain("<span>No photo yet</span>");
  });

  it("never shows, counts or names what only staff see", async () => {
    // Jack: a staff-only link, a draft and a withdrawn record link to him, and a draft's subject is his name.
    const page = await body(`/records/${ids.jack ?? ""}`);
    expect(page).not.toMatch(HIDDEN);
    expect(page).not.toContain("In our collection");
    expect(beside(page)).toBe("");
    // A staff-only tag on a public photo gives him no picture, on his card or the list.
    await h.w.db.execute(sql`
      INSERT INTO public.photo_tags (organization_id, id, file_id, x, y, w, h, person_id,
        staff_only, version)
      VALUES (${h.w.a}::uuid, ${crypto.randomUUID()}::uuid,
        ${await fileOf(ids.station ?? "")}::uuid, 0.1, 0.1, 0.2, 0.2,
        ${ids.jack ?? ""}::uuid, true, 1)`);
    expect(frame(await body(`/records/${ids.jack ?? ""}`))).toBe('<div class="name-frame"></div>');
    expect(await body("/people")).not.toContain("Jack Quill");
    for (const key of ["draft", "withdrawn", "held", "elsewhere"]) {
      expect(await status(`/records/${ids[key] ?? ""}`), key).toBe(404);
    }
  });

  it("still has its own facts when more records name it than are read at once (S-2042)", async () => {
    // Those with a picture are read first, and the name itself has none.
    const most = { most: 1 };
    const { a, a1 } = h.w;
    const found = await publicRecordsWithName(h.w.db, a, a1, ids.cafe ?? "", most);
    expect(found?.ids).toHaveLength(1);
  });

  it("lists all of them on pages, the old numbered addresses with them", async () => {
    const all = await body(`/records/${ids.quill ?? ""}?view=list`);
    expect(cards(all)).toHaveLength(5);
    expect(all).toContain("Back to the card");
    expect(await body(`/records/${ids.quill ?? ""}?page=2`)).toContain("No more records.");
  });

  it("finds a record newer than the background pass, by a link its public output has", async () => {
    await make("late", item("A late find", { who: [link("elan")] }));
    await make("lateStaff", item("A late staff find", { staff_who: link("elan") }));
    const page = await body(`/records/${ids.elan ?? ""}`);
    expect(cards(page)).toEqual(["A late find"]);
    expect(page).toContain("In our collection (1)");
  });

  it("puts a place's photos by year on its page, and keeps the list of the rest", async () => {
    const page = await body(`/records/${ids.cafe ?? ""}`);
    expect(page).toContain("<h1>Fern&#39;s Cafe</h1>");
    expect(page).toContain('href="/places">Back to People and places');
    expect(page).toContain("The station");
    expect(page.match(/>A menu</g)).toHaveLength(1);
    expect(page).not.toMatch(HIDDEN);
  });
});

describe("one search for people, places, dates and events (T-218)", () => {
  const found = (page: string) =>
    /<section class="found-kinds".*?(?=<div class="quick"|<nav |<p> ?<a href="\/search|$)/.exec(
      page,
    )?.[0] ?? "";
  const group = (page: string, kind: string) =>
    new RegExp(`<h3 id="found-${kind}">.*?</section>`).exec(page)?.[0] ?? "";
  const linksIn = (part: string) =>
    [...part.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((m) => m[2] ?? "");

  it("groups what the words name by kind, above the records found", async () => {
    const page = await body("/search?q=rope+mill");
    expect(linksIn(group(page, "people"))[0]).toBe("Rope Mill Company");
    expect(linksIn(group(page, "events"))).toEqual(
      expect.arrayContaining(["Rope mill picnic", "Rope mill fair"]),
    );
    expect(page.indexOf('id="found-kinds"')).toBeLessThan(page.indexOf('class="home-cards"'));
    // Every kind is still in the records found.
    expect(cards(page)).toEqual(expect.arrayContaining(["Rope mill picnic", "Rope Mill Company"]));
    expect(page).not.toMatch(HIDDEN);
  });

  it("links each to what it is found with: an event to its people and place, a person to places", async () => {
    const events = group(await body("/search?q=picnic"), "events");
    expect(events).toContain("Quill, Imogen");
    expect(events).toContain("Fern&#39;s Cafe");
    expect(group(await body("/search?q=imogen"), "people")).toContain("Fern&#39;s Cafe");
    expect(group(await body("/search?q=cafe"), "places")).toContain("Quill, Imogen");
  });

  it("reads a year, a decade or a span among the words as a date", async () => {
    const page = await body("/search?q=rope+mill+1950s");
    expect(linksIn(group(page, "events"))[0]).toBe("Rope mill picnic");
    expect(group(page, "events")).not.toContain("Rope mill fair");
    expect(group(page, "dates")).toContain(
      'href="/search?q=rope%20mill&amp;from=1950&amp;to=1959">1950 to 1959<',
    );
    const year = await body("/search?q=1931");
    expect(linksIn(group(year, "events"))).toEqual(["Rope mill fair"]);
    expect(group(year, "dates")).toContain('href="/places?view=map&amp;year=1931"');
  });

  it("says who and where the records found are about when the words name nobody", async () => {
    const page = await body("/search?q=ledger");
    expect(group(page, "beside")).toContain("Rope Mill Company");
    expect(group(page, "beside")).toContain("In 1 of the records found");
  });

  it("shows everything of one kind on a page of its own", async () => {
    const page = await body("/search?q=rope+mill&kind=events");
    expect(page).toContain("Rope mill picnic");
    expect(page).toContain("Back to everything found");
    expect(cards(page)).toEqual([]);
    for (const bad of ["kind=x", "kind=events&type=Image", "kind=events&format=csv"]) {
      expect(await status(`/search?q=rope&${bad}`), bad).toBe(404);
    }
    expect(await status("/search?kind=events")).toBe(404);
  });

  it("never names, counts or links what isn't public now", async () => {
    for (const q of [
      "secret",
      "xanadu",
      "yonder",
      "vault",
      "zed",
      "gone",
      "draft",
      "hidden",
      "1952",
    ]) {
      const page = await body(`/search?q=${q}`);
      const part = found(page);
      expect(part, q).not.toMatch(HIDDEN);
      for (const key of ["draft", "withdrawn", "held", "elsewhere", "gone", "draftEvent"]) {
        expect(page, `${q}, ${key}`).not.toContain(ids[key] ?? "none");
      }
    }
    // A staff-only link: Jack is found with nothing.
    const jack = group(await body("/search?q=jack"), "people");
    expect(linksIn(jack)).toEqual(["Quill, Jack, Jr."]);
    // The draft event of 1952 isn't in the year's count.
    expect(group(await body("/search?q=rope+mill+1952"), "dates")).toContain("1 record<");
  });

  it("leaves a narrowed search as it was", async () => {
    expect(await body("/search?q=rope&type=x")).not.toContain('id="found-kinds"');
    expect(await body("/search?q=rope&in=title")).not.toContain('id="found-kinds"');
  });
});
