// Design as a whole (S-2800) in a real browser against a throwaway database:
// its tabs in one row on a computer and all in sight on a phone, Start here,
// the thin line, and the page of changes, where one is undone by itself and
// the rest go live. Every name is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, gradientPng, publish, seed, signInRoot } from "./helpers";

const SHOTS = join("test-results", "design");
const id = (n: number) => `d5e4f3a2-1b2c-4d3e-8f40-0000000000${String(n).padStart(2, "0")}`;
const SIZES = [
  ["computer", 1280, 900],
  ["phone", 390, 844],
] as const;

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
  const siteId = await page.evaluate(async (name) => {
    const me = (await (await fetch("/api/me")).json()) as {
      sites: { siteId: string; siteName: string }[];
    };
    return me.sites.find((s) => s.siteName === name)?.siteId ?? "";
  }, seed().siteName);
  const design = `/sites/${siteId}/design`;
  const pagesOf = `/api/sites/${siteId}/design/pages`;
  const text = (words: string) => [{ type: "text", paragraphs: [words] }];
  const HOURS = { id: id(1), title: "Invented hours", address: "/invented-hours" };
  const NOTICE = { id: id(2), title: "Invented notice", address: "/invented-notice", draft: true };

  // A picture of the site's own, for the drawing.
  const picture = gradientPng(640, 320).toString("base64");
  await ask(page, siteId, "POST", `/api/sites/${siteId}/media?description=Depot`, picture);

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
