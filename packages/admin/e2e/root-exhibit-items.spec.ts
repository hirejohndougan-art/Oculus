// Items in exhibits, and copies, in a real browser at desktop and phone width
// (T-207i, T-207k, T-207n): a record's public page says which published
// exhibits it is seen in; unpublishing it first says where it is used; once
// it is gone the bell says so and the exhibit's Overview names it; and a page
// and an exhibit are copied as drafts. Every value is invented; all of it is
// taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openDatabase, sql } from "@oculus/db";
import { createService } from "@oculus/service";
import {
  accessible,
  ask,
  collectErrors,
  openSeedSite,
  seed,
  signInRoot,
  throwAway,
} from "./helpers";

test.describe.configure({ timeout: 180_000 });

const SHOTS = join("test-results", "exhibit-items");
const uuid = (n: number) => `e3a2f4c1-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;

const fits = async (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** A published record on the seed's site, made straight in the throwaway database. */
async function publishedRecord(title: string): Promise<string> {
  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    const service = createService(db);
    const [who] = await db.rows<{ org: string; site: string; root: string }>(sql`
      SELECT s.organization_id::text AS org, s.id::text AS site,
             (SELECT id::text FROM public.users WHERE email = ${seed().rootEmail}) AS root
      FROM public.sites s WHERE s.name = ${seed().siteName}`);
    const as = {
      organizationId: who?.org,
      actor: `user:${who?.root ?? ""}`,
      siteId: who?.site,
    } as never;
    const made = await service.createRecord(as, {
      kind: "object",
      title,
      templateKey: "object",
      fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
    });
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const { id } = made.value.record;
    const out = await service.publish(as, id, { expectedVersion: 1 });
    if (!out.ok) throw new Error(JSON.stringify(out.issues));
    // A count of notifications is kept five minutes.
    await db.execute(sql`DELETE FROM public.notification_people`);
    return id;
  } finally {
    await db.close();
  }
}

test("an exhibit's items and copies (T-207i, T-207k, T-207n)", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  const lamp = await publishedRecord("Invented signal lantern");
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const design = `/sites/${siteId}/design`;
  const made = (n: number, title: string, address: string, blocks: object[] = []) => ({
    id: uuid(n),
    title,
    address,
    blocks: [{ type: "text", paragraphs: [`Invented words about ${title}.`] }, ...blocks],
  });
  const uses = { type: "featured", recordId: lamp, description: "An invented lantern" };
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      made(1, "Signals of the line", "/exhibits/signals"),
      made(2, "Lantern room", "/exhibits/signals/lantern-room", [uses]),
      made(3, "Lantern notes", "/lantern-notes", [uses]),
    ],
    exhibits: [
      { id: uuid(9), title: "Signals of the line", coverPageId: uuid(1), pageIds: [uuid(2)] },
    ],
    versions: Object.fromEntries([1, 2, 3, 9].map((n) => [uuid(n), 0])),
  });
  await page.goto(`${design}/exhibits/${uuid(9)}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();

  // Its own page says where it is seen, by itself.
  const visitor = await browser.newPage();
  for (const [name, width] of WIDTHS) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.goto(`${publicSite}/records/${lamp}`);
    // A tab beside the others (S-2500).
    await visitor.getByRole("heading", { level: 2, name: "Seen in" }).click();
    const seen = visitor.locator("#item-panel-seen");
    await expect(seen.getByRole("link", { name: "Signals of the line" })).toHaveAttribute(
      "href",
      "/exhibits/signals",
    );
    await expect(seen.getByRole("link")).toHaveCount(1);
    expect(await fits(visitor)).toBeLessThanOrEqual(0);
    await accessible(visitor, `A record seen in an exhibit (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `seen-in-${name}.png`), fullPage: true });
  }

  // Unpublishing says first which pages and exhibits use it.
  for (const [name, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/sites/${siteId}/records/${lamp}`);
    await page.getByRole("button", { name: "Unpublish", exact: true }).click();
    const asked = page.getByRole("region", { name: /^Unpublish it/ });
    await expect(asked.getByRole("listitem")).toHaveText([
      'The page "Lantern room" of the exhibit "Signals of the line"',
      'The page "Lantern notes" (not published yet)',
    ]);
    expect(await fits(page)).toBeLessThanOrEqual(0);
    await accessible(page, `Before a used record is unpublished (${name})`);
    await page.screenshot({ path: join(SHOTS, `unpublish-${name}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: "Unpublish it", exact: true }).click();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
  await visitor.goto(`${publicSite}/exhibits/signals/lantern-room`);
  await expect(visitor.getByRole("heading", { level: 1, name: "Lantern room" })).toBeVisible();
  await expect(visitor.getByText("Invented signal lantern")).toHaveCount(0);
  await visitor.close();

  // The bell tells the exhibit's editors, and leads to what is missing.
  await page.goto("/notifications");
  const notice = page.getByRole("link", {
    name: /Visitors no longer see 1 item in the exhibit "Signals of the line"/,
  });
  await notice.first().click();
  await expect(page).toHaveURL(new RegExp(`/exhibits/${uuid(9)}/overview$`));
  for (const [name, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const gone = page.getByText("Visitors no longer see 1 item of this exhibit:").locator("..");
    await expect(gone.getByRole("listitem")).toContainText("Invented signal lantern");
    await expect(gone.getByRole("link", { name: "Lantern room" })).toBeVisible();
    expect(await fits(page)).toBeLessThanOrEqual(0);
    await accessible(page, `An exhibit with an item visitors no longer see (${name})`);
    await page.screenshot({ path: join(SHOTS, `gone-${name}.png`), fullPage: true });
  }

  // A page of it is copied into it, and the exhibit as a whole.
  await page.goto(`${design}/exhibits/${uuid(9)}/pages`);
  await page.getByRole("button", { name: "Copy Lantern room" }).click();
  await expect(page.getByText(/^Copied as a draft: "Copy of Lantern room"/)).toBeVisible();
  const others = page.getByRole("list", { name: "Other pages, in order" });
  await expect(others.getByRole("listitem")).toHaveCount(2);
  for (const [name, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page)).toBeLessThanOrEqual(0);
    await accessible(page, `An exhibit's pages after a copy (${name})`);
    await page.screenshot({ path: join(SHOTS, `copied-page-${name}.png`), fullPage: true });
    await page.goto(`${design}/exhibits`);
    await expect(
      page.getByRole("button", { name: "Copy Signals of the line" }).first(),
    ).toBeVisible();
    expect(await fits(page)).toBeLessThanOrEqual(0);
    await accessible(page, `The exhibits' list with Copy (${name})`);
    await page.goto(`${design}/exhibits/${uuid(9)}/pages`);
    await expect(others.getByRole("listitem")).toHaveCount(2);
  }
  await page.goto(`${design}/exhibits`);
  await page.getByRole("button", { name: "Copy Signals of the line" }).click();
  await expect(page.locator(".pl-name")).toHaveText("Copy of Signals of the line");
  await page.goto(`${design}/exhibits?show=drafts`);
  const copied = await page
    .getByRole("link", { name: "Copy of Signals of the line", exact: true })
    .getAttribute("href");
  const copy = /exhibits\/([0-9a-f-]{36})$/.exec(copied ?? "")?.[1] ?? "";
  expect(copy).not.toBe("");
  const hidden = await page.request.get(`${publicSite}/exhibits/signals-copy`, {
    headers: { accept: "text/html" },
  });
  expect(hidden.status()).toBe(404);

  // A page of the site's own, copied from the list of pages.
  await page.goto(`${design}/pages`);
  await page.getByRole("button", { name: "More for Lantern notes" }).click();
  await page.getByRole("button", { name: "Copy Lantern notes" }).click();
  await expect(page.getByText(/at \/lantern-notes-copy\./)).toBeVisible();
  await expect(page.getByRole("group", { name: "Page: Copy of Lantern notes" })).toBeVisible();
  await accessible(page, "The pages' list after a copy");
  await page.screenshot({ path: join(SHOTS, "copied-in-pages.png"), fullPage: true });

  // All of it off again: the copy was never published, the exhibit is.
  for (const id of [copy, uuid(9)]) {
    await page.goto(`${design}/exhibits/${id}/publish`);
    if (id !== copy) {
      await page.getByRole("button", { name: "Take it down" }).click();
      await page.getByRole("button", { name: "Take it down now" }).click();
      await expect(page.getByText("This exhibit isn't published yet.")).toBeVisible();
    }
    await throwAway(page, siteId);
  }
  const left = (await page.evaluate(
    async (path) => (await (await fetch(path)).json()) as unknown,
    `/api/sites/${siteId}/pages?kind=page&find=lantern&limit=50`,
  )) as { parts: { id: string; version: number }[] };
  expect(left.parts).toHaveLength(2);
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    remove: left.parts.map((p) => p.id),
    versions: Object.fromEntries(left.parts.map((p) => [p.id, p.version])),
  });
  expect(errors).toEqual([]);
});
