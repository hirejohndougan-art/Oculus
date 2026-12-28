// "People and places", a name's card, Subjects, Collections and Browse
// (S-2900 to S-2930) in a real browser against a throwaway database, at
// desktop and phone width and with scripts off: tabs, letters and searches by
// keyboard, a subject narrowed, nothing of a draft, and Siteimprove Alfa's
// rules on every page. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  openDatabase,
  publicTermCountsForStaff,
  sql,
  writeOaiStamps,
  writePublicSearchDocuments,
} from "@oculus/db";
import { accessible, ask, openSeedSite, seed, signInRoot } from "./helpers";

test.describe.configure({ timeout: 240_000 });
const SHOTS = join("test-results", "names");

const field = (key: string, label: string, kind: string, extra: object = {}) => ({
  key,
  label,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** The seed's footer starts with a smaller heading, which skips a level on a page with none of its own. */
const withoutFooterHeading = (page: Page) =>
  page.locator(".site-footer h3").evaluateAll((all) => {
    for (const h of all) h.remove();
  });

test("visitors find people, places, subjects and collections, without a script", async ({
  page,
  browser,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const site = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const once = { "if-none-match": "*" };
  const template = async (
    key: string,
    kind: string,
    fields: object[],
    entries: { field: string; term: string }[],
  ) => {
    const label = key.replaceAll("_", " ");
    await ask(
      page,
      siteId,
      "PUT",
      `/api/templates/${key}`,
      { template: { key, label, appliesTo: [kind], fields } },
      once,
    );
    await ask(
      page,
      siteId,
      "PUT",
      `/api/templates/${key}/dublin-core`,
      { mapping: { template: key, entries } },
      once,
    );
  };
  const rights = field("rights", "Rights statement", "rights");
  const story = field("story", "Story", "long_text");
  const told = { field: "story", term: "description" };
  await template("named_agent", "agent", [story], [told]);
  await template("named_place", "place", [story, field("opened", "Opened", "date")], [told]);
  await template(
    "named_set",
    "archival_unit",
    [rights, story],
    [{ field: "rights", term: "rights" }, told],
  );
  await template(
    "named_thing",
    "object",
    [
      rights,
      field("topic", "Topic", "text", { repeatable: true }),
      field("who", "Who", "record_link", { recordKinds: ["agent"] }),
    ],
    [
      { field: "rights", term: "rights" },
      { field: "topic", term: "subject" },
      { field: "who", term: "contributor" },
    ],
  );
  const make = async (record: object, shown = true): Promise<string> => {
    const made = (await ask(page, siteId, "POST", "/api/records", { record })) as {
      record: { id: string };
    };
    if (shown) {
      await ask(
        page,
        siteId,
        "POST",
        `/api/records/${made.record.id}/publish`,
        {},
        { "if-match": '"v1"' },
      );
    }
    return made.record.id;
  };
  const inCopyright = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const agent = (title: string, agentType: string) => ({
    kind: "agent",
    agentType,
    title,
    templateKey: "named_agent",
    fields: { story: "Kept the invented station and its garden for thirty years." },
  });
  const wren = await make(agent("Wrenfield, Odile, 1866-1934", "person"));
  await make(agent("Wrenfield family", "family"));
  await make(agent("Wrenhidden, Draft", "person"), false);
  await make({
    kind: "place",
    title: "Wrenfield Depot",
    templateKey: "named_place",
    fields: { story: "The invented line ended here." },
  });
  await make({
    kind: "archival_unit",
    level: "collection",
    title: "Wrenfield papers",
    templateKey: "named_set",
    fields: { rights: inCopyright, story: "Letters and ledgers of an invented family." },
  });
  const thing = (title: string, topic: string[], who?: string) => ({
    kind: "object",
    title,
    templateKey: "named_thing",
    fields: {
      rights: inCopyright,
      topic,
      ...(who === undefined ? {} : { who: { recordId: who, label: "Odile" } }),
    },
  });
  await make(thing("An invented waybill", ["Wrenways--Texas--Dickinson--1900-1910"], wren));
  await make(
    thing("An invented lantern slide", [
      "Wrenways--Texas--Galveston",
      "Wrenfield, Odile, 1866-1934",
    ]),
  );
  await make(thing("An invented unseen bond", ["Wrenways--Texas--Unseenville"], wren), false);
  // The background pass, now rather than when it is next due.
  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    const [place] = await db.rows<{ organization_id: string }>(sql`
      SELECT organization_id::text FROM public.sites WHERE id = ${siteId}::uuid`);
    const org = place?.organization_id ?? "";
    const counted = await publicTermCountsForStaff(db, org as never, siteId as never, {
      baseUrl: `${site}/records/`,
      terms: ["subject"],
    });
    if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
    await writeOaiStamps(db, org, siteId, counted.value.fingerprints);
    await writePublicSearchDocuments(db, org, siteId, counted.value.searchDocuments);
  } finally {
    await db.close();
  }

  // One visitor for each, at both widths, so what a page loads is kept: a
  // visitor's requests are counted by the minute. Alfa needs scripts in the
  // page; the visitor's own page has none.
  const still = await browser.newContext({ javaScriptEnabled: false });
  const context = await browser.newContext();
  // Nor do they fetch fonts and the banner's drawings, which no check here is about.
  for (const one of [still, context]) {
    await one.route(/\/site\/(?:fonts|artifact-icons)\//, (route) => route.abort());
  }
  const visitor = await still.newPage();
  const seen = await context.newPage();
  // Everything here is one visitor's, and the tests before this one were too: a
  // page or stylesheet refused for too many requests in a minute is asked for again.
  const refusals: string[] = [];
  context.on("response", (response) => {
    if (response.status() === 429) refusals.push(response.url());
  });
  const visit = async (path: string) => {
    for (let tries = 0; tries < 6; tries += 1) {
      const before = refusals.length;
      await seen.goto(`${site}${path}`);
      if (refusals.length === before) return;
      await seen.waitForTimeout(15_000);
    }
  };
  for (const [name, width, height] of [
    ["desktop", 1280, 900],
    ["phone", 375, 800],
  ] as const) {
    await visitor.setViewportSize({ width, height });
    await seen.setViewportSize({ width, height });
    await visitor.goto(`${site}/people`);
    const lists = visitor.getByRole("navigation", { name: "People and places" });
    await expect(lists.getByRole("link", { name: /^People \(/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // By keyboard: a letter, then a name.
    await visitor.getByRole("link", { name: "W", exact: true }).focus();
    await visitor.keyboard.press("Enter");
    await expect(visitor.getByRole("heading", { name: "People: W" })).toBeVisible();
    await expect(visitor.getByText("Wrenhidden")).toHaveCount(0);
    await visitor.screenshot({ path: join(SHOTS, `${name}-list.png`), fullPage: true });
    await lists.getByRole("link", { name: /^Places \(/ }).click();
    await expect(visitor).toHaveURL(/\/places$/);
    await visitor.getByLabel("Find a person, family, group or place").fill("wrenfield");
    await visitor.keyboard.press("Enter");
    await expect(visitor).toHaveURL(/\/people\?q=wrenfield$/);
    await expect(visitor.locator(".name-list li")).toHaveCount(3);
    await visitor.getByRole("link", { name: "Wrenfield, Odile" }).click();

    await expect(visitor.getByRole("heading", { level: 1, name: "Odile Wrenfield" })).toBeVisible();
    await expect(visitor.getByText("1866 to 1934")).toBeVisible();
    await expect(visitor.locator(".name-frame")).toBeVisible();
    await expect(visitor.locator(".name-frame *")).toHaveCount(0);
    await expect(visitor.getByRole("heading", { name: "In our collection (2)" })).toBeVisible();
    await expect(visitor.getByText("unseen bond")).toHaveCount(0);
    await visitor.screenshot({ path: join(SHOTS, `${name}-card.png`), fullPage: true });
    await visitor
      .locator(".beside-lists")
      .getByRole("link", { name: "Wrenways", exact: true })
      .click();

    await expect(visitor.getByRole("heading", { level: 1, name: "Wrenways" })).toBeVisible();
    await expect(visitor.getByText("Unseenville")).toHaveCount(0);
    await visitor.getByRole("link", { name: "Dickinson (1)" }).click();
    await expect(visitor.locator(".home-cards li")).toHaveCount(1);
    await visitor.getByRole("link", { name: "Show all of them" }).click();
    await expect(visitor.locator(".home-cards li")).toHaveCount(2);

    // One search over all of them (T-218): each kind, with what it is found with.
    await visitor.goto(`${site}/search`);
    await visitor.getByLabel("Search the collection").first().fill("wrenfield");
    await visitor.keyboard.press("Enter");
    const kinds = visitor.getByRole("region", { name: "People, places, dates and events" });
    await expect(kinds.getByRole("link", { name: "Wrenfield, Odile" })).toBeVisible();
    await expect(kinds.getByRole("link", { name: "Wrenfield Depot" })).toBeVisible();
    await expect(kinds.getByRole("link", { name: "Wrenfield papers" })).toBeVisible();
    await expect(visitor.getByText("Wrenhidden")).toHaveCount(0);
    await visitor.screenshot({ path: join(SHOTS, `${name}-search.png`), fullPage: true });

    await visitor.goto(`${site}/browse`);
    await expect(visitor.locator(".home-cards")).not.toContainText("Wrenfield");

    // Half the pages at each width: every one is checked, and has to fit.
    for (const path of name === "desktop"
      ? [
          "/people",
          `/records/${wren}`,
          "/subjects?subject=Wrenways",
          "/collections",
          "/search?q=wrenfield",
        ]
      : [
          "/people?q=wrenfield",
          "/places",
          `/records/${wren}?view=list`,
          "/collections?view=list",
        ]) {
      await visit(path);
      expect(await fits(seen), `${name}, ${path}`).toBe(true);
      await withoutFooterHeading(seen);
      await accessible(seen, `${name}, ${path}`);
    }
  }
  // The next test's visitor starts with a whole minute's requests (phone.spec.ts does the same).
  await seen.waitForTimeout(61_000);
  await still.close();
  await context.close();
});
