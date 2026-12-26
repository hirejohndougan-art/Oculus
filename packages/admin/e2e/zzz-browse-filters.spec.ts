// Browse's filters (S-1060) in a real browser against a throwaway database,
// at desktop and phone width and with scripts off: opened, chosen, changed
// and taken off, with Siteimprove Alfa's rules; and in the admin, a part of
// the page that moves and can't be removed. Every value is invented.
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

test.describe.configure({ timeout: 150_000 });
const SHOTS = join("test-results", "browse-filters");
const LONG = "Railroads, depots and the invented towns along the Galveston, Houston and Marsh line";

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

test("visitors narrow Browse by type, decade and subject, without a script", async ({
  page,
  browser,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const site = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const once = { "if-none-match": "*" };
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/filtered_object",
    {
      template: {
        key: "filtered_object",
        label: "Filtered object",
        appliesTo: ["object"],
        fields: [
          field("rights", "Rights statement", "rights"),
          field("made", "Made", "text"),
          field("topic", "Topic", "text", { repeatable: true }),
        ],
      },
    },
    once,
  );
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/filtered_object/dublin-core",
    {
      mapping: {
        template: "filtered_object",
        entries: [
          { field: "rights", term: "rights" },
          { field: "made", term: "date" },
          { field: "topic", term: "subject" },
        ],
      },
    },
    once,
  );
  const make = async (title: string, made: string, topic: string[], shown = true) => {
    const { record } = (await ask(page, siteId, "POST", "/api/records", {
      record: {
        kind: "object",
        title,
        templateKey: "filtered_object",
        fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" }, made, topic },
      },
    })) as { record: { id: string } };
    if (shown) {
      await ask(
        page,
        siteId,
        "POST",
        `/api/records/${record.id}/publish`,
        {},
        { "if-match": '"v1"' },
      );
    }
  };
  await make("An invented signal lamp", "1931", ["Signals", LONG]);
  await make("An invented signal flag", "1948", ["Signals"]);
  await make("An invented ticket punch", "1948", [LONG]);
  await make("An invented unseen ledger", "1899", ["Unseen debts"], false);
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

  for (const [name, width, height] of [
    ["desktop", 1280, 900],
    ["phone", 375, 800],
  ] as const) {
    // Alfa needs scripts in the page; the visitor's own page has none.
    const still = await browser.newContext({
      viewport: { width, height },
      javaScriptEnabled: false,
    });
    const visitor = await still.newPage();
    await visitor.goto(`${site}/browse`);
    const filters = visitor.getByRole("region", { name: "Filter the records" });
    await expect(filters).toBeVisible();
    await expect(filters).not.toContainText("Unseen debts");
    const top = async (of: typeof filters) => (await of.boundingBox())?.y ?? 0;
    expect(await top(filters)).toBeLessThan(await top(visitor.locator(".home-cards").first()));
    // One open at a time, by keyboard.
    const subject = filters.locator("summary", { hasText: "Subject" });
    await filters.locator("summary", { hasText: "Decade" }).click();
    await expect(filters.getByRole("link", { name: "1940s" })).toBeVisible();
    await subject.focus();
    await visitor.keyboard.press("Enter");
    await expect(filters.getByRole("link", { name: "Signals" })).toBeVisible();
    await expect(filters.getByRole("link", { name: "1940s" })).toBeHidden();
    await visitor.screenshot({ path: join(SHOTS, `${name}-open.png`) });
    await filters.getByRole("link", { name: "Signals" }).click();
    await expect(visitor).toHaveURL(/\/browse\?subject=Signals$/);
    await expect(visitor).toHaveTitle(/Subject: Signals/);
    const cards = visitor.locator(".home-cards li");
    await expect(cards).toHaveCount(2);
    await expect(filters.getByText("2 records")).toBeVisible();
    await filters.locator("summary", { hasText: "Decade" }).click();
    await filters.getByRole("link", { name: "1930s" }).click();
    await expect(visitor).toHaveURL(/\/browse\?decade=1930&subject=Signals$/);
    await expect(cards).toHaveCount(1);
    await filters.getByRole("link", { name: "Remove Subject: Signals" }).click();
    await expect(visitor).toHaveURL(/\/browse\?decade=1930$/);
    await filters.getByRole("link", { name: "Remove Decade: 1930s" }).click();
    await expect(visitor).toHaveURL(/\/browse$/);
    await still.close();

    const context = await browser.newContext({ viewport: { width, height } });
    const seen = await context.newPage();
    await seen.goto(`${site}/browse?subject=${encodeURIComponent(LONG)}`);
    await expect(seen.locator(".home-cards li")).toHaveCount(2);
    for (const fold of ["Type", "Decade", "Subject"]) {
      await seen.locator(".browse-choices summary", { hasText: fold }).click();
      expect(await fits(seen), `${name}, ${fold}`).toBe(true);
    }
    await withoutFooterHeading(seen);
    await accessible(seen, `Browse narrowed, ${name}`);
    await seen.screenshot({ path: join(SHOTS, `${name}-narrowed.png`), fullPage: true });
    // Nothing has it: said so, the same for what is there and unseen.
    const none = await seen.goto(`${site}/browse?subject=Unseen%20debts`);
    expect(none?.status()).toBe(404);
    await expect(seen.getByText("Nothing matches these limits")).toBeVisible();
    await expect(seen.locator(".browse-choices")).toHaveCount(0);
    await withoutFooterHeading(seen);
    await accessible(seen, `Browse with nothing found, ${name}`);
    await context.close();
  }

  // In the admin: a part with a lock, moved but never removed.
  await page.goto(`/sites/${siteId}/design/pages`);
  await page.getByRole("link", { name: "Arrange Browse", exact: true }).click();
  await page.getByRole("button", { name: "Filters", exact: false }).first().click();
  await expect(page.getByText("This page always keeps it.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove this element" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Move Filters down" })).toBeVisible();
});
