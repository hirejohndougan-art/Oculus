// Blueprint's editor by mouse (T-199h): what people do most on Blueprint
// behaves the same here. A widget is dragged from the panel to a place in the
// page, moved to the other column, words
// typed on the canvas, sizes kept apart by device, and all of it undone.
import { expect, test } from "@playwright/test";
import { collectErrors, seed, signInRoot } from "./helpers";

test("widgets are dragged, moved and typed in on the canvas", async ({ page }) => {
  const { pageId, siteName } = seed();
  const errors = collectErrors(page);
  await signInRoot(page);
  await expect(page.getByRole("heading", { level: 1, name: siteName })).toBeVisible();
  const href = await page.locator('a[href^="/sites/"]').first().getAttribute("href");
  const site = /^\/sites\/([^/]+)/.exec(href ?? "")?.[1] ?? "";
  await page.goto(`/sites/${site}/design/pages/${pageId}/builder`);
  const editor = page.locator("#bpb-editor");
  const canvas = page.frameLocator("iframe.bpb-frame");
  const hours = canvas.getByRole("heading", { name: "Opening hours, invented" });
  await expect(hours).toBeVisible();
  const columns = canvas.locator(".bpb-column");
  const holds = (i: number) =>
    columns
      .nth(i)
      .locator(".bpb-widget")
      .evaluateAll((all) =>
        all.map((e) => /bpb-widget-([\w-]+)/.exec(e.getAttribute("class") ?? "")?.[1] ?? ""),
      );
  const first = await holds(0);
  const second = await holds(1);

  // From the panel onto the page, before what is there.
  await editor.getByRole("button", { name: "Divider", exact: true }).dragTo(hours, {
    targetPosition: { x: 40, y: 3 },
  });
  await expect.poll(() => holds(0)).toEqual(["divider", ...first]);

  // From one column to the other.
  await hours.click();
  const handle = canvas.locator(".bpbc-bar [draggable=true], .bpbc-handle, [data-drag]").first();
  const grip = (await handle.count()) > 0 ? handle : hours;
  await grip.dragTo(columns.nth(1).locator(".bpb-widget").first(), {
    targetPosition: { x: 40, y: 3 },
  });
  await expect.poll(() => holds(1)).toEqual(["heading", ...second]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => holds(1)).toEqual(second);

  // Words typed on the page itself.
  await hours.dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Open <today>");
  await page.keyboard.press("Escape");
  const typed = canvas.getByRole("heading", { name: "Open <today>" });
  await expect(typed).toBeVisible();

  // A phone's own alignment leaves the desktop's.
  await typed.click();
  await editor.getByRole("tab", { name: "Style", exact: true }).click();
  const align = () => typed.evaluate((h) => getComputedStyle(h).textAlign);
  const desktop = await align();
  await editor
    .getByRole("button", { name: /^(Mobile|Preview on Mobile)/ })
    .first()
    .click();
  await editor.getByRole("button", { name: "Center", exact: true }).first().click();
  await expect.poll(align).toBe("center");
  await editor
    .getByRole("button", { name: /^(Desktop|Preview on Desktop)/ })
    .first()
    .click();
  await expect.poll(align).toBe(desktop);

  await editor.getByRole("button", { name: "Save draft" }).first().click();
  await expect(editor.getByText(/Draft saved/)).toBeVisible();
  expect(errors).toEqual([]);
});
