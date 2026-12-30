// The builder's screen (S-2970, S-3240) in a real browser: one panel on the
// left with its tabs, elements dragged and clicked onto the page, a part
// changed and moved, a page added and one the site has swapped in, the
// exhibit's details and windows, the header's own choices, and every tool
// still there. Every value is invented; all of it is erased.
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
  await makeExhibit(page, siteId, "Invented strawberry season");

  /**
   * Checked with the page at its real size: smaller, its links are smaller
   * too. The page, and what is beside it, are checked in turn with the other set
   * aside: the checker takes places inside the frame as if they were the
   * window's, so a link of the page would seem to lie on a button beside it.
   */
  const checked = async (screen: string) => {
    await page.setViewportSize({ width: 1640, height: 860 });
    for (const aside of [".pl-panel :not(h1, :has(h1))", ".bpb-stage"]) {
      const put = (value: string) =>
        page.locator(aside).evaluateAll((all, display) => {
          for (const one of all) (one as HTMLElement).style.display = display;
        }, value);
      await put("none");
      await accessible(page, screen);
      await put("");
    }
    await page.setViewportSize({ width: 1280, height: 860 });
  };

  // The opening page, from the list of exhibits: it opens on what can be added.
  await page.goto(`${design}/exhibits?show=drafts`);
  await page.getByRole("link", { name: "Invented strawberry season", exact: true }).click();
  await expect(page).toHaveURL(/\/pages\/[0-9a-f-]{36}\/builder$/);
  const canvas = canvasOf(page);
  const bar = page.getByRole("banner").filter({ has: page.locator(".pl-name") });
  const tabs = page.getByRole("navigation", { name: "What to work on" });
  const tab = (name: string) => tabs.getByRole("button", { name, exact: true });
  const places = page.getByRole("navigation", { name: "Pages", exact: true });
  const panel = page.locator(".pl-panel");
  const saved = () => expect(bar.getByText(/^Saved by itself, /)).toBeVisible();
  await expect(canvas.getByRole("heading", { name: "In this exhibit" })).toBeVisible();
  await expect(tab("Elements")).toHaveAttribute("aria-current", "true");
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Add to the page");
  await expect(panel).toHaveCount(1);
  // The header and footer visitors see are round the page.
  await expect(canvas.locator(".bpbc-around header")).toContainText("Invented strawberry season");
  await expect(canvas.locator(".bpbc-around footer")).toBeVisible();
  await shot(page, "opening");
  await checked("The builder, an opening page");

  // The panel is on the left, the page beside it, and nothing on the right.
  const [left, stage] = await Promise.all([
    panel.boundingBox(),
    page.locator(".bpb-stage").boundingBox(),
  ]);
  expect(left?.x).toBe(0);
  expect(stage?.x).toBeGreaterThanOrEqual(left?.width ?? 1000);
  expect(Math.round((stage?.x ?? 0) + (stage?.width ?? 0))).toBe(1280);

  // Its name in the menu.
  await tab("Pages").click();
  await expect(places.getByRole("link", { name: "Opening page" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await panel.getByRole("textbox", { name: "Name in the menu" }).fill("Welcome");
  await panel.getByRole("textbox", { name: "Name of the page" }).focus();
  await expect(panel.getByText("Saved in the menu.")).toBeVisible();
  await shot(page, "pages");
  await checked("The builder, the pages");

  // Something dragged above the last part, then turned, moved and undone.
  await tab("Elements").click();
  const read = () =>
    canvas.locator(".bpb-widget").evaluateAll((all) => all.map((e) => e.getAttribute("data-id")));
  const start = await read();
  const parts = canvas.locator("#bpb-root .bpb-widget");
  await panel
    .getByRole("button", { name: "Photo with words" })
    .dragTo(parts.last(), { targetPosition: { x: 40, y: 3 } });
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Photo with words");
  await expect.poll(async () => (await read()).length).toBe(start.length + 2);
  expect((await read()).at(-1)).toBe(start.at(-1));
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
  await checked("The builder, a part of the page");
  const before = await read();
  await panel.getByRole("button", { name: "Move down" }).click();
  await expect.poll(read).not.toEqual(before);
  await bar.getByRole("button", { name: "Undo" }).click();
  await expect.poll(read).toEqual(before);

  // What the page always keeps can't be deleted here either.
  await canvas.getByRole("heading", { name: "In this exhibit" }).click();
  await expect(panel.getByRole("button", { name: "Delete" })).toBeDisabled();
  await panel.getByRole("button", { name: "More choices: size, spacing, colors" }).click();
  await expect(panel.getByRole("tab", { name: "Advanced" })).toBeVisible();
  await panel.getByRole("button", { name: "Fewer choices" }).click();
  await panel.getByRole("button", { name: "Back to elements" }).click();
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Add to the page");

  // As a visitor, on a phone too.
  await bar.getByRole("button", { name: "See it as a visitor" }).click();
  await expect(panel).toHaveCount(0);
  await expect(tabs).toHaveCount(0);
  await expect(canvas.getByText("Drag something here to add it")).toBeHidden();
  await shot(page, "visitor");
  await bar.getByRole("button", { name: "Phone" }).click();
  await shot(page, "phone-view");
  await bar.getByRole("button", { name: "Back to building" }).click();

  // Every other tool is still there.
  await panel.getByRole("button", { name: /^More tools/ }).click();
  await checked("The builder, more tools");
  await shot(page, "tools");
  await panel.getByRole("button", { name: "Structure", exact: true }).click();
  await expect(page.locator(".bpb-navigator")).toBeVisible();
  await page.locator(".bpb-navigator").getByRole("button", { name: "Close" }).click();
  await panel.getByRole("button", { name: /^More tools/ }).click();
  await panel.getByRole("button", { name: "History", exact: true }).click();
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("History");

  // A page added from here opens in the builder, and one is found and put at its end.
  await tab("Pages").click();
  await places.getByRole("button", { name: "Add a page" }).click();
  await places.getByRole("textbox", { name: "What is the page called?" }).fill("Picking day");
  await places.getByRole("button", { name: "Add it" }).click();
  await expect(tab("Elements")).toHaveAttribute("aria-current", "true");
  await expect(canvas.getByText("Drag something here to add it")).toBeVisible();
  await tab("Pages").click();
  await expect(places.getByRole("link", { name: "Picking day" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await tab("Elements").click();
  await panel.getByRole("searchbox", { name: "Find something to add" }).fill("accord");
  await expect(panel.locator(".pl-elements li")).toHaveCount(2);
  await panel.getByRole("button", { name: "Accordion", exact: true }).click();
  await saved();
  await expect(canvas.locator("#bpb-root .bpb-widget")).toHaveCount(1);

  // The exhibit's own details, beside the page, and its other forms in a window over it.
  await tab("Details").click();
  await panel.getByRole("textbox", { name: "Description" }).fill("Berries by the carload.");
  await expect(panel.getByText(/^Saved by itself, /)).toBeVisible();
  await shot(page, "details");
  await checked("The builder, an exhibit's details");
  await panel.getByRole("button", { name: /^Its card/ }).click();
  await expect(page.getByRole("dialog", { name: "Its card" })).toBeVisible();
  await shot(page, "card");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await bar.getByRole("button", { name: "Publish", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish this exhibit" });
  await expect(publish.getByText(/^Still has words in/)).toBeVisible();
  await expect(publish.getByRole("button", { name: "Publish the exhibit" })).toBeVisible();
  await shot(page, "publish");
  await accessible(page, "The builder, publishing an exhibit", { modal: true });
  await publish.getByRole("button", { name: "Close" }).click();
  await expect(publish).toHaveCount(0);

  // The header's own choices, with the page still under it.
  await tab("Look").click();
  await expect(page).toHaveURL(/\/header\/builder\?page=/);
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Top of the page");
  await panel.getByRole("radio", { name: "Cream" }).check();
  await panel.getByRole("checkbox", { name: "Search box" }).check();
  await panel.getByRole("button", { name: "Medium" }).click();
  await saved();
  await expect(canvas.locator("#bpb-root").getByText("Welcome")).toBeVisible();
  await expect(canvas.locator(".bpbc-seen")).toBeVisible();
  await expect(canvas.locator(".bpbc-seen h1")).toHaveText("Picking day");
  // It reaches both sides, as visitors see it.
  const wide = await canvas
    .locator("#bpb-root")
    .evaluate((root) => [
      root.getBoundingClientRect().width,
      root.ownerDocument.documentElement.clientWidth,
    ]);
  expect(wide[0]).toBe(wide[1]);
  await shot(page, "header");
  await checked("The builder, a header");
  await page.setViewportSize({ width: 1640, height: 860 });
  // Another tab there goes back to the page it was opened from.
  await tab("Pages").click();
  await expect(places.getByRole("link", { name: "Picking day" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await tab("Look").click();

  // The footer is the whole site's, and says so.
  await panel.getByRole("button", { name: "Bottom of the page" }).click();
  await expect(panel.getByText(/^This footer belongs to the whole site/)).toBeVisible();
  // It is published by itself, not with the exhibit it was opened from.
  await expect(bar.getByRole("button", { name: "Save draft" })).toBeVisible();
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
  await tab("Pages").click();
  await places.getByRole("link", { name: "Opening page" }).click();
  await tab("Pages").click();
  await panel.getByRole("button", { name: "Choose a page" }).click();
  await panel.getByRole("searchbox", { name: "Find a page" }).fill("strawberry farming");
  await expect(panel.getByRole("combobox", { name: "Which page?" })).toHaveValue(SPARE);
  await shot(page, "swap");
  await panel.getByRole("button", { name: "Swap it in" }).click();
  await expect(page).toHaveURL(new RegExp(`/pages/${SPARE}/builder`));
  await tab("Pages").click();
  await expect(places.getByRole("link", { name: "Opening page" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(places.getByRole("link", { name: "Invented strawberry season" })).toBeVisible();
  await expect(panel.getByRole("textbox", { name: "Name in the menu" })).toHaveValue("Welcome");
  await bar.getByRole("link", { name: "All exhibits" }).click();
  await expect(page).toHaveURL(new RegExp(`${design}/exhibits$`));

  // On a small screen nothing is wider than it.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${design}/pages/${SPARE}/builder`);
  await expect(panel).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, "small");
  await page.setViewportSize({ width: 1280, height: 860 });
  await eraseExhibit(page, siteId, "Invented strawberry season", "drafts");
  expect(errors).toEqual([]);
});
