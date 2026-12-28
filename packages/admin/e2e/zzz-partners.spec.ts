// Partner collections (T-216) in a real browser against the built admin and a
// throwaway database: a manager adds a partner, can't turn it on without its
// written permission, records that and turns it on; visitors at phone and
// desktop width find its records apart from the site's own; turned off, they
// are gone. No partner is asked anything here: what would have been collected
// is written straight to the database. Every name is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openDatabase, sql } from "@oculus/db";
import { accessible, collectErrors, openSeedSite, seed, signInRoot } from "./helpers";

test.describe.configure({ timeout: 180_000 });
const SHOTS = join("test-results", "partners");
const WIDTHS = [
  ["phone", 375],
  ["desktop", 1280],
] as const;
const NAME = "Invented Bay Library";
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a partner's records are shown only with its permission, apart and credited", async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const site = new URL(page.url()).origin.replace("localhost", "127.0.0.1");

  await page.goto(`/sites/${siteId}/settings`);
  await page.getByRole("link", { name: "Partner collections" }).click();
  await expect(page.getByText("No partners yet.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Add a partner" }).click();
  await page.getByLabel("Partner's name").fill(NAME);
  await page.getByLabel("Partner's website").fill("https://bay.example.org");
  await page.getByLabel("About the partner").fill("Photographs and maps of an invented bay.");
  await page.getByLabel("Credit line").fill(`Courtesy of the ${NAME}`);
  // An address that isn't one is said where it is.
  await page.getByLabel("OAI-PMH address").fill("http://records.example.org/oai");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("it starts with https://", { exact: false }).first()).toBeVisible();
  await page.getByLabel("OAI-PMH address").fill("https://records.example.org/oai");
  await accessible(page, "Adding a partner");
  await page.screenshot({ path: join(SHOTS, "form.png"), fullPage: true });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`${NAME} is saved.`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Turn on ${NAME}` })).toBeDisabled();

  await page.getByRole("button", { name: `Change ${NAME}` }).click();
  await page.getByLabel("Who gave it").fill("A. Reader, Director");
  await page.getByLabel("Date given").fill("2026-12-03");
  await page.getByLabel("Which document, and where it is kept").fill("Letter, Partners folder");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: `Turn on ${NAME}` }).click();
  await expect(page.getByText(`${NAME} is on.`, { exact: false })).toBeVisible();

  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    await db.execute(sql`
      INSERT INTO public.partner_records
        (organization_id, partner_id, source_hash, source_id, title, url, details, words, seen_run)
      SELECT p.organization_id, p.id, encode(sha256(convert_to(n::text, 'UTF8')), 'hex'),
             'oai:bay:' || n, 'Shrimp boats at the invented dock, no. ' || n,
             'https://records.example.org/items/' || n,
             jsonb_build_object('creators', jsonb_build_array('Ada Invented'),
               'dates', jsonb_build_array((1900 + n)::text),
               'types', jsonb_build_array('Photograph'),
               'description', 'A row of boats tied up at the dock after a morning on the bay.',
               'rights', jsonb_build_array('No known copyright')),
             to_tsvector('pg_catalog.simple', 'shrimp boats at the invented dock ' || n),
             gen_random_uuid()
      FROM public.partners p, generate_series(1, 30) n WHERE p.name = ${NAME}`);
    await db.execute(sql`
      UPDATE public.partners SET finished_at = clock_timestamp(), run_id = NULL, problem = NULL,
        next_at = clock_timestamp() + interval '7 days' WHERE name = ${NAME}`);
  } finally {
    await db.close();
  }
  for (const [size, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await expect(page.getByText("30 records.", { exact: false })).toBeVisible();
    expect(await fits(page), `staff, ${size}`).toBe(true);
    await accessible(page, `Partner collections (${size})`);
    await page.screenshot({ path: join(SHOTS, `staff-${size}.png`), fullPage: true });

    const context = await browser.newContext({ viewport: { width, height: 850 } });
    const visitor = await context.newPage();
    const said = collectErrors(visitor);
    await visitor.goto(`${site}/partners`);
    await expect(visitor.getByRole("heading", { name: "Partner collections" })).toBeVisible();
    expect(await fits(visitor), `partners, ${size}`).toBe(true);
    await accessible(visitor, `Partner collections for visitors (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `partners-${size}.png`), fullPage: true });
    await visitor.getByLabel("Search all the partner collections").fill("shrimp dock");
    await visitor.keyboard.press("Enter");
    await expect(visitor.getByRole("heading", { name: "30 records" })).toBeVisible();
    await expect(visitor.getByText(`Courtesy of the ${NAME}`).first()).toBeVisible();
    expect(
      await visitor
        .getByRole("link", { name: /^See “Shrimp boats/ })
        .first()
        .getAttribute("href"),
    ).toMatch(/^https:\/\/records\.example\.org\/items\//);
    expect(await fits(visitor), `found, ${size}`).toBe(true);
    await accessible(visitor, `What partners have (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `found-${size}.png`) });
    expect(said).toEqual([]);
    await context.close();
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: `Turn off ${NAME}` }).click();
  await expect(
    page.getByText("Visitors no longer see its records.", { exact: false }),
  ).toBeVisible();
  expect((await page.request.get(`${site}/partners`)).status()).toBe(404);
  expect(errors).toEqual([]);
});
