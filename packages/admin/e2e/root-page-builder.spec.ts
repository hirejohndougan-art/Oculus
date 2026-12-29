// Blueprint's editor (T-199c) in a real browser against the built admin and
// a throwaway database: a page opens in it with its own content on the
// canvas; a heading is added, worded, coloured and saved; opened again it is
// still there; the header opens too, with only what a header holds. No CSP
// refusal or script error may happen on the way (D-634: the canvas has the
// admin's own strict policy).
import { expect, test, type Page } from "@playwright/test";
import {
  allTools,
  accessible,
  collectErrors,
  openItems,
  seed,
  signInRoot,
  uploadIn,
} from "./helpers";

/** A small plain picture. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAADwAAAAoCAIAAAAt2Q6oAAAAn0lEQVR4nNXCgWYCAABF0fed73MyM5lkkmRmMpmZZJJkrkwmSfqkvuMeJx2gmz6gmz6imz6hmw7RTZ/RTUfopmN00xd00wm66RTddIZuOkc3fUU3fUM3fUc3XaCbfqCbLtFNP9FNv9BNv9FNV+ima3TTH3TTDbrpFt10h266Rzf9RTcF3fSAbvqHbnpEN/1HNz2hm57RTS/opld00xu6d2PSclH0j3rrAAAAAElFTkSuQmCC";

const shot = async (page: Page, name: string) => {
  const folder = process.env.OCULUS_E2E_SHOTS;
  if (folder !== undefined) await page.screenshot({ path: `${folder}/${name}.png` });
};

test.describe.configure({ timeout: 120_000 });

test("a page is opened, changed and saved in the page builder", async ({ page }) => {
  const { pageId, siteName } = seed();
  const errors = collectErrors(page);
  await allTools(page);
  await signInRoot(page);
  await openItems(page, siteName);
  const href = await page.locator('a[href^="/sites/"]').first().getAttribute("href");
  const site = /^\/sites\/([^/]+)/.exec(href ?? "")?.[1] ?? "";
  const address = `/sites/${site}/design/pages/${pageId}/builder`;
  // The one search finds the public page and opens it here (T-204g).
  await page.getByRole("searchbox", { name: "Search everything" }).fill("about");
  const found = page.getByRole("list", { name: "Public site pages" }).getByRole("link").first();
  await expect(found).toContainText("Public page, still a draft");
  await found.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${address}$`));
  const canvas = page.frameLocator("iframe.bpb-frame");
  await expect(canvas.getByRole("heading", { name: "Opening hours, invented" })).toBeVisible();

  // Add a heading, word it and give it one of the theme's colours.
  await canvas.getByRole("heading", { name: "Opening hours, invented" }).click();
  await shot(page, "1-selected");
  const editor = page.locator("#bpb-editor");
  await editor.getByRole("button", { name: "Widgets", exact: true }).first().click();
  await editor.getByRole("button", { name: "Heading", exact: true }).first().click();
  await shot(page, "3-added");
  const words = editor.locator("textarea").first();
  await words.fill("Visit the invented archive");
  await expect(canvas.getByRole("heading", { name: "Visit the invented archive" })).toBeVisible();
  await shot(page, "4-worded");
  await editor.getByRole("button", { name: "Save draft" }).first().click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await shot(page, "5-saved");

  // Opened again, the draft holds it.
  await page.goto(address);
  await expect(canvas.getByRole("heading", { name: "Visit the invented archive" })).toBeVisible();

  // A colour of the theme's, from the Style tab.
  await canvas.getByRole("heading", { name: "Visit the invented archive" }).click();
  await editor.getByRole("tab", { name: "Style", exact: true }).click();
  await editor.getByRole("button", { name: "Choose color" }).first().click();
  await editor
    .getByRole("button", { name: /Accent/ })
    .first()
    .click();
  await shot(page, "6-colour");

  // A picture, added to the site and chosen, from the picker.
  await editor.getByRole("button", { name: "Widgets", exact: true }).first().click();
  await editor.getByRole("button", { name: "Image", exact: true }).first().click();
  await editor.getByRole("button", { name: "Choose file" }).first().click();
  const picker = page.getByRole("dialog");
  await shot(page, "7-picker");
  await uploadIn(
    picker,
    { name: "bridge.png", buffer: Buffer.from(PNG, "base64") },
    "An invented bridge",
  );
  const picture = canvas.locator(".bpb-widget img").first();
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await shot(page, "8-picture");

  // Formatted text, typed on the canvas.
  await editor.getByRole("button", { name: "Widgets", exact: true }).first().click();
  await editor.getByRole("button", { name: "Text Editor", exact: true }).first().click();
  await editor.locator(".bpb-rte__area").fill("Open every invented Tuesday.");
  await expect(canvas.getByText("Open every invented Tuesday.")).toBeVisible();

  // By keyboard only: the chosen picture moves among its neighbours, and Undo puts it back.
  const order = () =>
    canvas.locator(".bpb-widget").evaluateAll((all) => all.map((e) => e.getAttribute("data-id")));
  const placed = await order();
  await picture.click();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(order).not.toEqual(placed);
  await page.keyboard.press("Control+z");
  await expect.poll(order).toEqual(placed);

  // Oculus's own check of what is on the canvas.
  await editor.locator(".bpb-rb-tab", { hasText: "Review" }).click();
  await editor.getByRole("button", { name: "Accessibility" }).first().click();
  await expect(editor.locator(".bpb-a11y__sum")).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, "8b-check");

  // The accent is too faint for words on this theme: found at its heading, and not published.
  await expect(editor.locator(".bpb-a11y__item", { hasText: "contrast" })).toHaveCount(1);
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  const stopped = editor.getByRole("alertdialog").or(editor.getByRole("dialog"));
  await expect(stopped).toContainText("contrast");
  await shot(page, "8c-stopped");
  await expect(stopped.getByRole("button", { name: /anyway/i })).toHaveCount(0);
  await stopped.getByRole("button", { name: /Go back/ }).click();
  await canvas.getByRole("heading", { name: "Visit the invented archive" }).click();
  await editor.getByRole("tab", { name: "Style", exact: true }).click();
  await editor
    .getByRole("button", { name: /Choose color/ })
    .first()
    .click();
  await editor.getByRole("button", { name: "Links", exact: true }).first().click();

  // Published: anything the check finds is asked about first.
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(
    editor.getByText("Saved and live").or(editor.getByRole("button", { name: /anyway/i })),
  ).toBeVisible();
  await shot(page, "9-publish");
  const anyway = editor.getByRole("button", { name: /anyway/i });
  for (let i = 0; i < 3 && (await anyway.isVisible()); i += 1) {
    await anyway.click();
    await page.waitForTimeout(1500);
  }
  await expect(
    editor
      .getByText("Published", { exact: true })
      .or(editor.getByRole("button", { name: "Update", exact: true }))
      .first(),
  ).toBeVisible();
  await shot(page, "a-live");

  // An own widget of Oculus's, drawn by the server as the public page draws it.
  await editor.getByRole("button", { name: "Widgets", exact: true }).first().click();
  await editor.getByRole("button", { name: "Form", exact: true }).first().click();
  await expect(canvas.getByLabel(/Your name/i).first()).toBeVisible();
  await shot(page, "b-form");
  await editor.getByRole("button", { name: /^Undo/ }).first().click();

  // The header opened in place, and the way back to the page as it was left (F41).
  await editor.locator(".bpb-rb-tab", { hasText: "Page" }).click();
  await editor.getByRole("button", { name: "Header", exact: true }).click();
  await expect(canvas.getByText("Since 1909, invented")).toBeVisible();
  await editor.locator(".bpb-rb-tab", { hasText: "Header and footer" }).click();
  await shot(page, "b2-header-in-place");
  await editor.getByRole("button", { name: "Back to the page" }).click();
  await expect(canvas.getByRole("heading", { name: "Visit the invented archive" })).toBeVisible();

  // What was published beside what is here now: drawn with the page's styles, each change outlined (F41).
  await editor.locator(".bpb-rb-tab", { hasText: "Review" }).click();
  await editor.getByRole("button", { name: "History", exact: true }).click();
  await editor.getByRole("tab", { name: "Revisions" }).click();
  await editor
    .getByRole("button", { name: /^Compare the revision/ })
    .first()
    .click();
  const versions = page.getByRole("dialog", { name: "Compare versions" });
  const then = versions.locator("iframe").first().contentFrame();
  const drawn = then.getByRole("heading", { name: "Visit the invented archive" });
  await expect(drawn).toBeVisible();
  expect(await drawn.evaluate((h) => getComputedStyle(h).color)).toBe(
    await canvas
      .getByRole("heading", { name: "Visit the invented archive" })
      .evaluate((h) => getComputedStyle(h).color),
  );
  await shot(page, "b3-compare");
  await versions.getByRole("button", { name: "Close" }).click();

  // What visitors get is what the canvas showed.
  const visitor = await page.context().newPage();
  const visitorErrors = collectErrors(visitor);
  await visitor.goto(`${new URL(page.url()).origin.replace("localhost", "127.0.0.1")}/about`);
  await expect(visitor.getByRole("heading", { name: "Visit the invented archive" })).toBeVisible();
  await expect(visitor.getByText("Open every invented Tuesday.")).toBeVisible();
  await expect
    .poll(() =>
      visitor.locator(".bpb-widget img").evaluate((i) => (i as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await shot(visitor, "c-public");
  const at = (where: Page | typeof canvas) =>
    where.getByRole("heading", { name: "Visit the invented archive" }).evaluate((h) => {
      const s = getComputedStyle(h);
      return [s.color, s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight];
    });
  expect(await at(visitor)).toEqual(await at(canvas));
  expect(visitorErrors).toEqual([]);
  await visitor.close();

  // Preview hover shows each colour as it is chosen, though only styles change (S-1913).
  const list = editor.getByRole("button", { name: "Widgets", exact: true }).first();
  if (await list.isVisible()) await list.click();
  await editor.getByRole("button", { name: "Button Group", exact: true }).first().click();
  const hovered = canvas.locator(".bpb-button").first();
  await editor.getByRole("tab", { name: "Style", exact: true }).click();
  // Every section of the tab is opened, to find the one with a hover colour.
  const shut = editor.locator('.bpb-psection__head[aria-expanded="false"]');
  while ((await shut.count()) > 0) await shut.first().click();
  await editor.getByRole("tab", { name: "Hover", exact: true }).first().click();
  await editor.locator(".bpb-state-preview").first().click();
  const look = () => hovered.evaluate((h) => getComputedStyle(h).color);
  for (const colour of [/Accent/, /Links/]) {
    const before = await look();
    await editor
      .getByRole("button", { name: /Choose color/ })
      .first()
      .click();
    await editor.getByRole("button", { name: colour }).first().click();
    await expect.poll(look).not.toBe(before);
    await page.mouse.move(2, 400);
  }
  await shot(page, "b-hover");

  // The header, with only what a header holds.
  await page.goto(`/sites/${site}/design/headers-footers/header/builder`);
  await expect(canvas.getByText("Since 1909, invented")).toBeVisible();
  await expect(editor.getByRole("button", { name: "Menu", exact: true })).toBeVisible();
  // Pictures too since T-206b, but nothing that belongs on a page.
  await expect(editor.getByRole("button", { name: "Image", exact: true }).first()).toBeVisible();
  await expect(editor.getByRole("button", { name: "Gallery", exact: true })).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "Recently Added" })).toHaveCount(0);
  await shot(page, "d-header");
  await editor.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(canvas.getByRole("link", { name: "Browse" }).first()).toBeVisible();
  await shot(page, "e-menu");
  // The editor itself passes the accessibility rules (its canvas is the site's page, checked as one).
  await page.locator("iframe.bpb-frame").evaluate((f) => {
    f.style.display = "none";
  });
  await accessible(page, "The page builder");
  expect(errors).toEqual([]);
});
