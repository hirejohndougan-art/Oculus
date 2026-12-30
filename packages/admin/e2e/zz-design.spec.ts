// Design as a whole (S-2800) in a real browser against a throwaway database:
// its tabs in one row on a computer and all in sight on a phone, Start here,
// the thin line, and the page of changes, where one is undone by itself and
// the rest go live. Every name is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openDatabase, sql } from "@oculus/db";
import { accessible, ask, collectErrors, gradientPng, publish, seed, signInRoot } from "./helpers";

const SHOTS = join("test-results", "design");
const id = (n: number) => `d5e4f3a2-1b2c-4d3e-8f40-0000000000${String(n).padStart(2, "0")}`;
const SIZES = [
  ["computer", 1280, 900],
  ["phone", 390, 844],
] as const;

/** The seed's own site: another test may have made a second. */
const siteOf = (page: Page) =>
  page.evaluate(async (name) => {
    const me = (await (await fetch("/api/me")).json()) as {
      sites: { siteId: string; siteName: string }[];
    };
    return me.sites.find((s) => s.siteName === name)?.siteId ?? "";
  }, seed().siteName);

async function look(page: Page, name: string) {
  for (const [size, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect([name, size, over <= 0]).toEqual([name, size, true]);
    await accessible(page, `Design: ${name} (${size})`);
    await page.screenshot({ path: join(SHOTS, `${name}-${size}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("Design starts with a picture of the site, and each change is undone by itself", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  const siteId = await siteOf(page);
  const design = `/sites/${siteId}/design`;
  const pagesOf = `/api/sites/${siteId}/design/pages`;
  const text = (words: string) => [{ type: "text", paragraphs: [words] }];
  const HOURS = { id: id(1), title: "Invented hours", address: "/invented-hours" };
  const NOTICE = { id: id(2), title: "Invented notice", address: "/invented-notice", draft: true };

  // A picture of the site's own, for the drawing.
  const picture = gradientPng(640, 320).toString("base64");
  await ask(page, siteId, "POST", `/api/sites/${siteId}/media?description=Depot`, picture);

  // Drafts earlier tests left would be told of too.
  const left = (await ask(page, siteId, "GET", `/api/sites/${siteId}/design`, undefined)) as {
    draft: { tag: string };
  };
  if (left.draft.tag !== "d")
    await ask(page, siteId, "DELETE", `/api/sites/${siteId}/design/draft`, undefined, {
      "if-match": `"${left.draft.tag}"`,
    });
  await ask(page, siteId, "PUT", pagesOf, {
    pages: [{ ...HOURS, blocks: text("Open on Tuesdays.") }],
    versions: { [HOURS.id]: 0 },
  });
  await page.goto(design);
  await expect(page).toHaveURL(/\/design\/start$/);
  await publish(page);
  await expect(page.getByText("Everything is live")).toBeVisible();

  // One row: every tab is as high up as the first.
  const tabs = page.getByRole("navigation", { name: "Design" }).getByRole("link");
  await expect(tabs).toHaveCount(13);
  const tops = await tabs.evaluateAll((all) => all.map((a) => a.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  await look(page, "start");

  await ask(page, siteId, "PUT", pagesOf, {
    pages: [
      { ...HOURS, title: "Invented new hours", blocks: text("Open on Fridays.") },
      { ...NOTICE, blocks: text("Words to come.") },
    ],
    versions: { [HOURS.id]: 1, [NOTICE.id]: 0 },
  });
  await page.reload();
  await expect(page.getByText("2 changes not live yet")).toBeVisible();
  await page.getByRole("link", { name: "See them" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Changes not live yet" })).toBeVisible();
  await expect(page.getByText("Invented new hours")).toBeVisible();
  await expect(page.getByLabel("Date", { exact: true })).toBeVisible();
  await look(page, "changes");

  await page.getByRole("button", { name: "Undo it: Invented notice" }).click();
  await expect(page.getByRole("button", { name: "Keep it" })).toBeFocused();
  await page.getByRole("button", { name: "Delete it" }).click();
  await expect(page.getByText("1 change not live yet")).toBeVisible();
  await expect(page.getByText("Invented notice")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo it: Invented new hours" }).click();
  await page.getByRole("button", { name: "Undo it", exact: true }).click();
  await expect(page.getByText("Everything is live")).toBeVisible();
  const kept = (await ask(
    page,
    siteId,
    "GET",
    `/api/sites/${siteId}/pages/${HOURS.id}`,
    undefined,
  )) as {
    page: { name: string };
  };
  expect(kept.page.name).toBe("Invented hours");
  expect(errors).toEqual([]);
});

test("News is cards and Events a calendar with a list under it", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  const siteId = await siteOf(page);
  const at = (rest: string) => `/api/sites/${siteId}/${rest}`;
  const { media } = (await ask(
    page,
    siteId,
    "POST",
    at("media?description=An%20invented%20depot"),
    gradientPng(600, 400).toString("base64"),
  )) as { media: { id: string } };
  const post = (title: string, slug: string, date: string, state: string, more: object = {}) =>
    ask(page, siteId, "POST", at("news"), {
      title,
      slug,
      date,
      paragraphs: ["Invented words about it."],
      state,
      ...more,
    });
  await post("The invented depot is online", "depot", "2026-01-27", "published", {
    mediaId: media.id,
  });
  await post("Help us name these faces", "faces", "2026-01-20", "draft");
  await post("Strawberry season", "strawberries", "2999-03-01", "published");
  await page.goto(`/sites/${siteId}/design/news`);
  await expect(page.getByRole("group", { name: /^Post: / })).toHaveCount(3);
  await expect(page.getByText(/^Goes live by itself March 1, 2999/)).toBeVisible();
  await look(page, "news");
  await page.getByRole("button", { name: "Edit Strawberry season" }).click();
  await expect(page.getByRole("radio", { name: "An invented depot" })).toBeVisible();
  await look(page, "news-edit");
  // Leaving with something typed asks first, and staying keeps it (S-1947).
  const title = page.getByRole("textbox", { name: /^Title/ });
  await title.fill("Strawberry season again");
  await page.getByRole("link", { name: "Menus", exact: true }).click();
  await expect(page.getByRole("region", { name: "Leave without saving?" })).toBeVisible();
  await look(page, "news-leave");
  await page.getByRole("button", { name: "Stay here" }).click();
  await expect(title).toHaveValue("Strawberry season again");
  await page.getByRole("link", { name: "Menus", exact: true }).click();
  await page.getByRole("button", { name: "Leave and lose my changes" }).click();
  await expect(page).toHaveURL(/\/design\/menus$/);

  const now = new Date();
  const time = (day: number, hour: number, month = 0) =>
    new Date(now.getFullYear(), now.getMonth() + month, day, hour).toISOString();
  const event = (title: string, startsAt: string, endsAt: string, state = "published") =>
    ask(page, siteId, "POST", at("events"), { title, startsAt, endsAt, paragraphs: [], state });
  await event("Board meeting", time(2, 17), time(2, 18));
  await event("Photo scanning days", time(14, 10), time(16, 15));
  await event("Research day", time(5, 10, 2), time(5, 12, 2), "draft");
  await page.goto(`/sites/${siteId}/design/events`);
  await expect(page.getByRole("button", { name: /^Edit Photo scanning days, / })).toHaveCount(3);
  await look(page, "events");
  await page
    .getByRole("button", { name: /^Edit Board meeting, / })
    .first()
    .press("Enter");
  await expect(page.getByRole("textbox", { name: /Title/ })).toHaveValue("Board meeting");
  await look(page, "events-edit");
  expect(errors).toEqual([]);
});

test("Google shows how the site looks when listed and shared, and Old links what people tried", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  const siteId = await siteOf(page);
  await ask(
    page,
    siteId,
    "POST",
    `/api/sites/${siteId}/media?description=An%20invented%20square`,
    gradientPng(1200, 630).toString("base64"),
  );
  await page.goto(`/sites/${siteId}/design/search`);
  await page
    .getByRole("textbox", { name: /Your site in one or two sentences/ })
    .fill("Invented photographs, maps and papers of a town that never was.");
  await page.getByRole("button", { name: "Choose a picture" }).click();
  await page.getByRole("radio", { name: "An invented square" }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved. The public site uses these now.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "How it looks on Facebook" }).locator("img"),
  ).toBeVisible();
  await look(page, "google");
  await page.getByRole("button", { name: "Set it up" }).click();
  await page.getByRole("button", { name: "Change these" }).click();
  const listed = page.getByRole("switch", { name: /Let Google list this site/ });
  await listed.click();
  await expect(listed).toHaveAttribute("aria-checked", "false");
  await look(page, "google-open");

  // What visitors tried lately, written straight to the database.
  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    for (const [address, count] of [
      ["/s/archive/item-set/12", 14],
      ["/exhibit/depot", 3],
    ] as const)
      await db.execute(sql`
        INSERT INTO public.usage_counts (organization_id, site_id, day, kind, subject, count)
        SELECT organization_id, id, current_date, 'missed', ${address}, ${count}
        FROM public.sites WHERE id = ${siteId}::uuid`);
  } finally {
    await db.close();
  }
  await page.goto(`/sites/${siteId}/design/redirects`);
  const add = page.getByRole("form", { name: "Add one" });
  await add.getByRole("textbox", { name: /old address/ }).fill("/s/archive/page/find");
  await add.getByRole("textbox", { name: /Send them to/ }).fill("brow");
  await add.getByRole("button", { name: "Browse" }).click();
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Saved: /s/archive/page/find now goes to /browse.")).toBeVisible();
  await expect(page.getByText("14 times in the last 30 days")).toBeVisible();
  await page.getByRole("button", { name: "Ignore: /exhibit/depot" }).click();
  await expect(page.getByText("/exhibit/depot is left out of this list.")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await look(page, "old-links");
  await page.getByRole("button", { name: "Send them somewhere: /s/archive/item-set/12" }).click();
  await look(page, "old-links-send");
  expect(errors).toEqual([]);
});
