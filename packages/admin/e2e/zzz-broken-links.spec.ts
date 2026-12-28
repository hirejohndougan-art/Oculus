// Last of all: it replaces the main menu, which the others look for.
// Runs after the others: it publishes the whole design, drafts of theirs included.
// Design › Broken links (T-209c) in a real browser against a throwaway
// database: a menu's link that failed twice is listed with the way to mend it,
// a check can be asked for, and it is gone once the link is taken out, at
// desktop and phone width. Nothing outside is asked here: what the check
// found is written straight to the database. Every address is invented.
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { openDatabase, sql } from "@oculus/db";
import { accessible, ask, collectErrors, seed, signInRoot } from "./helpers";

const GONE = "https://gone.invented-society.net/old-railroad-page";

test("a broken link is listed, a check asked for, and it goes when mended", async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  // By its name: another test may have made a second site.
  const { siteName } = seed();
  const siteId = await page.evaluate(async (name) => {
    const me = (await (await fetch("/api/me")).json()) as {
      sites: { siteId: string; siteName: string }[];
    };
    return me.sites.find((s) => s.siteName === name)?.siteId ?? "";
  }, siteName);
  expect(siteId).toMatch(/^[0-9a-f-]{36}$/);
  const shots = join("test-results", "broken-links");
  mkdirSync(shots, { recursive: true });
  const tab = `/sites/${siteId}/design/broken-links`;
  const menus = `/api/sites/${siteId}/design/menus`;
  const publish = async (main: object[]) => {
    const draft = (await ask(page, siteId, "PUT", menus, { main, footer: [] }, fresh)) as object;
    expect(draft).toBeTruthy();
    await page.goto(`/sites/${siteId}/design/menus`);
    await published();
  };
  const published = async () => {
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const anyway = page.getByRole("button", { name: "Publish anyway" });
    const done = page.getByText("Published. The public site shows", { exact: false });
    await expect(anyway.or(done)).toBeVisible();
    if (await anyway.isVisible()) await anyway.click();
    await expect(done).toBeVisible();
  };
  const fresh = { "if-none-match": "*" };
  const homeLink = { label: "Home", link: { type: "home" } };

  await page.goto(tab);
  await expect(page.getByRole("region", { name: "Broken links" })).toBeVisible();
  await publish([homeLink, { label: "Old railroad page", link: { type: "url", url: GONE } }]);
  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    const hash = createHash("sha256").update(`url ${GONE}`).digest("hex");
    await db.execute(sql`
      INSERT INTO public.site_link_sweeps (organization_id, site_id, started_at, finished_at)
      SELECT organization_id, id, clock_timestamp(), clock_timestamp()
      FROM public.sites WHERE id = ${siteId}::uuid
      ON CONFLICT (organization_id, site_id) DO UPDATE
        SET finished_at = clock_timestamp(), started_at = clock_timestamp()`);
    await db.execute(sql`
      INSERT INTO public.site_links
        (organization_id, site_id, place, kind, target, target_hash, label, sweep)
      SELECT organization_id, id, 'menu/main', 'url', ${GONE}, ${hash}, 'Old railroad page',
             clock_timestamp()
      FROM public.sites WHERE id = ${siteId}::uuid`);
    await db.execute(sql`
      INSERT INTO public.site_link_checks
        (organization_id, site_id, target_hash, url, next_at, checked_at, failures, problem,
         failed_since)
      SELECT organization_id, id, ${hash}, ${GONE}, clock_timestamp() + interval '7 days',
             clock_timestamp(), 2, 'not_found', clock_timestamp()
      FROM public.sites WHERE id = ${siteId}::uuid`);
  } finally {
    await db.close();
  }

  for (const [size, width, height] of [
    ["", 1280, 900],
    ["-phone", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(tab);
    await expect(page.getByText(GONE)).toBeVisible();
    await expect(page.getByText('The site answered "page not found" twice.')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await accessible(page, `Broken links${size}`);
    await page.screenshot({ path: join(shots, `list${size}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Check again now" }).click();
  await expect(page.getByText(/A check is under way/)).toBeVisible();
  await page.getByRole("link", { name: "the main menu" }).click();
  await expect(page).toHaveURL(/\/design\/menus$/);

  // Taken off where it is listed (S-2860): in the draft, then published. The list lets go of it at once.
  await page.goto(tab);
  await page.getByRole("button", { name: "Take the link off" }).click();
  await expect(page.getByText("Fixed in your changes.", { exact: false })).toBeVisible();
  await accessible(page, "Broken links, fixed in the draft");
  await page.screenshot({ path: join(shots, "fixed.png"), fullPage: true });
  const drafted = (await ask(page, siteId, "GET", `/api/sites/${siteId}/design`, undefined)) as {
    draft: { menus: { menus: { main: { label: string }[] } } };
  };
  expect(drafted.draft.menus.menus.main.map((m) => m.label)).toEqual(["Home"]);
  await published();
  await page.goto(tab);
  await expect(
    page.getByText("No broken links found.").or(page.getByText(/checked yet/)),
  ).toBeVisible();
  await expect(page.getByText(GONE)).toHaveCount(0);
  expect(errors).toEqual([]);
});
