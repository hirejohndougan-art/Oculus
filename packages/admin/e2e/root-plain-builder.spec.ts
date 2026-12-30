// The page, header and footer builders laid out plainly (S-2970) in a real
// browser: a part is clicked and changed, moved and added between two, a
// page is added and one the site has swapped in, the header's own choices,
// and every tool still there. Every value is invented; all of it is erased.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, eraseExhibit, makeExhibit, signInRoot } from "./helpers";

test.describe.configure({ timeout: 180_000 });

const SHOTS = join("test-results", "plain-builder");
const SPARE = "5c1f4c1e-3b5d-4e7f-8a9b-000000002970";
const canvasOf = (page: Page) => page.frameLocator("iframe.bpb-frame");
const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `${name}.png`), scale: "css" });

test("a page is built part by part, with a plain header and footer", async ({ page }) => {
  const errors = collectErrors(page);
  page.setDefaultTimeout(15_000);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 860 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const design = `/sites/${siteId}/design`;
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      {
        id: SPARE,
        title: "Invented strawberry farming",
        address: "/invented-farming",
        blocks: [],
        blueprint: { v: 1, elements: [] },
      },
    ],
    versions: { [SPARE]: 0 },
  });
  const exhibit = await makeExhibit(page, siteId, "Invented strawberry season");

  // The opening page, from the exhibit.
  await page.getByRole("link", { name: "Open the builder" }).click();
  const canvas = canvasOf(page);
  const bar = page.getByRole("banner");
  const places = page.getByRole("navigation", { name: "The other pages" });
  const panel = page.locator(".pl-panel");
  const saved = () => expect(bar.getByText(/^Saved by itself, /)).toBeVisible();
  await expect(canvas.getByRole("heading", { name: "In this exhibit" })).toBeVisible();
  await expect(places.getByRole("link", { name: "Opening page" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // The header and footer visitors see are round the page.
  await expect(canvas.locator(".bpbc-around header")).toContainText("Invented strawberry season");
  await expect(canvas.locator(".bpbc-around footer")).toBeVisible();
  await shot(page, "opening");
  await accessible(page, "The plain builder, an opening page");

  // Its name in the menu.
  await panel.getByRole("textbox", { name: "Name in the menu" }).fill("Welcome");
  await panel.getByRole("textbox", { name: "Name of the page" }).focus();
  await expect(panel.getByText("Saved in the menu.")).toBeVisible();

  // Something added between the two it starts with, then turned, moved and undone.
  const here = canvas.getByRole("button", { name: "Add something here" });
  await expect(here).toHaveCount(2);
  await here.first().click();
  await expect(page.getByRole("heading", { name: "What do you want to add?" })).toBeVisible();
  await accessible(page, "What do you want to add?");
  await shot(page, "add");
  await page.getByRole("button", { name: /^Photo with words/ }).click();
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Photo with words");
  await expect(here).toHaveCount(3);
  await panel.getByRole("button", { name: "Right", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Right", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await canvas.getByText("[Say what this photo shows").click();
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Photo with words");
  await saved();
  // Said on a tablet too (S-1918).
  await page.setViewportSize({ width: 820, height: 1180 });
  await saved();
  await shot(page, "tablet");
  await page.setViewportSize({ width: 1280, height: 860 });
  await shot(page, "part");
  await accessible(page, "The plain builder, a part of the page");
  const read = () =>
    canvas.locator(".bpb-widget").evaluateAll((all) => all.map((e) => e.getAttribute("data-id")));
  const before = await read();
  await panel.getByRole("button", { name: "Move down" }).click();
  await expect.poll(read).not.toEqual(before);
  await bar.getByRole("button", { name: "Undo" }).click();
  await expect.poll(read).toEqual(before);

  // What the page always keeps can't be deleted here either.
  await canvas.getByRole("heading", { name: "In this exhibit" }).click();
  await expect(panel.getByRole("button", { name: "Delete" })).toBeDisabled();
  await panel.getByRole("button", { name: "More settings: spacing, colors" }).click();
  await expect(panel.getByRole("tab", { name: "Advanced" })).toBeVisible();
  await panel.getByRole("button", { name: "Fewer settings" }).click();

  // On a phone, as a visitor, and with every tool.
  await bar.getByRole("button", { name: "Phone" }).click();
  await shot(page, "phone-view");
  await bar.getByRole("button", { name: "Computer" }).click();
  await bar.getByRole("button", { name: "See it as a visitor" }).click();
  await expect(here).toHaveCount(0);
  await expect(places).toHaveCount(0);
  await shot(page, "visitor");
  await bar.getByRole("button", { name: "Back to building" }).click();
  await bar.getByRole("button", { name: "All tools" }).click();
  await expect(page.getByRole("tab", { name: "Review" })).toBeVisible();
  await expect(here).toHaveCount(0);
  await page.getByRole("button", { name: "Fewer tools" }).click();

  // A page added from here opens in the builder.
  await places.getByRole("button", { name: "Add a page" }).click();
  await places.getByRole("textbox", { name: "What is the page called?" }).fill("Picking day");
  await places.getByRole("button", { name: "Add it" }).click();
  await expect(places.getByRole("link", { name: "Picking day" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await here.click();
  await page.getByRole("button", { name: "Show everything" }).click();
  await panel.getByRole("button", { name: "Accordion", exact: true }).click();
  await saved();
  await expect(here).toHaveCount(1);

  // The header's own choices.
  await places.getByRole("link", { name: /^Header/ }).click();
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Header");
  await panel.getByRole("radio", { name: "Cream" }).check();
  await panel.getByRole("checkbox", { name: "Search box" }).check();
  await panel.getByRole("button", { name: "Medium" }).click();
  await saved();
  await expect(canvas.getByText("Welcome")).toBeVisible();
  await shot(page, "header");
  // At its real size: smaller, a menu's links are smaller too.
  await page.setViewportSize({ width: 1640, height: 860 });
  await accessible(page, "The plain builder, a header");

  // The footer is the whole site's, and says so.
  await places.getByRole("link", { name: /^Footer/ }).click();
  await expect(panel.getByText(/^This footer belongs to the whole site/)).toBeVisible();
  await expect(places.getByRole("link", { name: "Picking day" })).toBeVisible();
  await shot(page, "footer");
  // The checker can't see a footer's ground, which the canvas's own stylesheets give it: both
  // colors are read from the page, and are far enough apart to read (WCAG 1.4.3).
  const [ink, ground] = await canvas.locator("footer.site-footer").evaluate((footer) => {
    const light = (color: string): number => {
      const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? []).map((n) => {
        const c = Number(n) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const words = footer.querySelector(".bpb-widget") ?? footer;
    return [
      light(window.getComputedStyle(words).color),
      light(window.getComputedStyle(footer).backgroundColor),
    ];
  });
  expect((Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05)).toBeGreaterThan(4.5);
  await page.setViewportSize({ width: 1280, height: 860 });

  // A page the site has becomes the opening page, and keeps its address.
  await places.getByRole("link", { name: "Opening page" }).click();
  await panel.getByRole("button", { name: "Choose a page" }).click();
  await panel.getByRole("searchbox", { name: "Find a page" }).fill("strawberry farming");
  await expect(panel.getByRole("combobox", { name: "Which page?" })).toHaveValue(SPARE);
  await shot(page, "swap");
  await panel.getByRole("button", { name: "Swap it in" }).click();
  await expect(page).toHaveURL(new RegExp(`/pages/${SPARE}/builder$`));
  await expect(places.getByRole("link", { name: "Opening page" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(places.getByRole("link", { name: "Invented strawberry season" })).toBeVisible();
  await expect(panel.getByRole("textbox", { name: "Name in the menu" })).toHaveValue("Welcome");
  await bar.getByRole("link", { name: "Leave" }).click();
  await expect(page).toHaveURL(new RegExp(`${exhibit}/overview$`));

  // On a small screen nothing is wider than it.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${design}/pages/${SPARE}/builder`);
  await expect(places).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, "small");
  await page.setViewportSize({ width: 1280, height: 860 });
  await eraseExhibit(page, siteId, "Invented strawberry season", "drafts");
  expect(errors).toEqual([]);
});
