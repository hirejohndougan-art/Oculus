// Design's Theme, Colors, Header and footer, Item pages and Menus (S-2820,
// S-2830) in a real browser against a throwaway database: each fits a
// computer and a phone and shows what it does, and a theme tried on is seen
// by its editor alone. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, gradientPng, openSeedSite, signInRoot } from "./helpers";

const SHOTS = join("test-results", "results");

test("each of Design's look screens shows its result, and a theme is tried on alone", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const design = `/sites/${siteId}/design`;
  const look = async (name: string) => {
    for (const [size, width, height] of [
      ["computer", 1280, 900],
      ["phone", 390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect([name, size, over <= 0]).toEqual([name, size, true]);
      await accessible(page, `Design: ${name} (${size})`);
      await page.screenshot({ path: join(SHOTS, `${name}-${size}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  };

  // The looks to choose from: some starters, and one the site has.
  const { starters } = (await ask(page, siteId, "GET", "/api/themes/starters", undefined)) as {
    starters: { key: string }[];
  };
  for (const { key } of starters.slice(0, 5))
    await ask(page, siteId, "POST", `/api/themes/starters/${key}`, {});
  await page.goto(`${design}/themes`);
  const see = page.getByRole("button", { name: /^See it on my site: / });
  await expect(see.first()).toBeVisible();
  const name = ((await see.first().getAttribute("aria-label")) ?? "").slice(
    "See it on my site: ".length,
  );
  await look("theme");

  // Seen on the real site by this browser, and by nobody else.
  const [tab] = await Promise.all([page.context().waitForEvent("page"), see.first().click()]);
  await expect(tab.getByText(`This is ${name}. Only you see it.`)).toBeVisible();
  const styles = (html: string) => /\/site\.css\?v=[0-9a-f]+/.exec(html)?.[0];
  const plain = await (await fetch(`${publicSite}/`, { headers: { accept: "text/html" } })).text();
  expect(plain).not.toContain("Only you see it");
  expect(styles(await tab.content())).not.toBe(styles(plain));
  await tab.setViewportSize({ width: 1280, height: 900 });
  await tab.screenshot({ path: join(SHOTS, "tried-on.png") });
  await tab.getByRole("button", { name: "Stop trying it" }).click();
  await expect(tab.getByText(/Only you see it/)).toHaveCount(0);
  expect(styles(await tab.content())).toBe(styles(plain));
  await tab.close();

  // The site takes one, for the screens that change it.
  await page.getByRole("button", { name: `Apply ${name}` }).click();
  const anyway = page.getByRole("button", { name: "Apply anyway" });
  const done = page.getByText(`The public site now uses ${name}.`);
  await expect(anyway.or(done)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible();
  await look("theme-now");

  await page.goto(`${design}/theme-settings`);
  await expect(page.getByText("These colors are easy to read.")).toBeVisible();
  await look("colors");
  const main = page.getByRole("region", { name: "Colors", exact: true });
  const words = await main.getByLabel(/^Headings/).inputValue();
  await main.getByLabel(/^Page/).fill(words);
  await expect(page.getByText(/^Some words would be hard to read/)).toBeVisible();
  await accessible(page, "Design, colors that are hard to read");
  await page.screenshot({ path: join(SHOTS, "colors-hard.png"), fullPage: true });
  await page.getByRole("button", { name: "Make them easy to read" }).click();
  await expect(page.getByText("These colors are easy to read.")).toBeVisible();
  await page.getByRole("button", { name: "Show every color and font" }).click();
  await look("colors-every");

  await page.goto(`${design}/headers-footers`);
  await page.getByRole("textbox", { name: "What it says" }).fill("Closed Sunday, July 4");
  await look("header-footer");
  await page.getByRole("button", { name: "Turn it off" }).click();
  await expect(page.getByRole("textbox", { name: "What it says" })).toHaveValue("");

  await page.goto(`${design}/page-templates`);
  await expect(page.getByRole("region", { name: /^What visitors see/ })).toBeVisible();
  await page.getByRole("button", { name: "Pictures above the details" }).click();
  await look("item-pages");

  // A menu like a real one, saved as it is made.
  const picture = gradientPng(640, 320).toString("base64");
  await ask(page, siteId, "POST", `/api/sites/${siteId}/media?description=Depot`, picture);
  await page.goto(`${design}/menus`);
  await page.getByRole("button", { name: "Add another menu" }).click();
  await page.getByRole("button", { name: "Parts of the archive" }).click();
  for (const part of ["Home", "Search", "Browse", "People", "Places"])
    await page.getByRole("button", { name: `Add ${part}`, exact: true }).click();
  await page.getByRole("button", { name: "A heading with a list under it" }).click();
  await page.getByRole("button", { name: "Add a heading" }).click();
  await page.getByRole("textbox", { name: "Name in the menu" }).fill("Research");
  await page.getByRole("button", { name: "Move up" }).click();
  await page.getByRole("button", { name: "Move up" }).click();
  await page.getByRole("button", { name: "Close Research" }).click();
  for (const under of ["People", "Places"]) {
    await page.getByRole("button", { name: `Move ${under}`, exact: true }).focus();
    await page.keyboard.press("ArrowRight");
  }
  await expect(page.getByText("Places is now under Research, 2 of 2.")).toBeVisible();
  await expect(page.getByText("Saved. Publish to show it.")).toBeVisible();
  await page.getByRole("button", { name: "Pages you made" }).click();
  await page
    .getByRole("region", { name: "What visitors see" })
    .getByRole("button", { name: "Research" })
    .click();
  await look("menus");
  await page.getByRole("button", { name: "Edit Browse" }).click();
  await look("menus-edit");
  await page.getByRole("button", { name: /^Remove this menu/ }).click();
  await expect(page.getByText("Saved. Publish to show it.")).toBeVisible();
  // Nothing of it is left waiting for the tests that follow.
  await expect(page.getByRole("button", { name: /^Second menu/ })).toHaveCount(0);
  await page.goto(`${design}/start`);
  const { draft } = (await ask(page, siteId, "GET", `/api/sites/${siteId}/design`, undefined)) as {
    draft: { tag: string };
  };
  await ask(page, siteId, "DELETE", `/api/sites/${siteId}/design/draft`, undefined, {
    "if-match": `"${draft.tag}"`,
  });
  expect(errors).toEqual([]);
});
