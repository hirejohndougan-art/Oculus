// The Storage screen (S-3200) in a real browser against the built admin and a
// throwaway database: 45 boxes in batches of twenty, a box's folders beside
// the list, a folder found by its name, folders moved to another box, and
// Back. Siteimprove Alfa's rules run at desktop and at phone width, and
// nothing is wider than the phone. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, openSeedSite, signInRoot } from "./helpers";

const SHOTS = join("test-results", "storage");

test("many boxes stay easy to find, open and move", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const add = async (location: Record<string, unknown>) =>
    (
      (await ask(page, siteId, "POST", "/api/storage/locations", {
        location: { kind: "storage", ...location },
      })) as { location: { id: string } }
    ).location.id;
  const boxes: string[] = [];
  for (let n = 1; n <= 45; n += 1) {
    boxes.push(
      await add({
        name: `Box ${String(n)}`,
        level: 2,
        container: true,
        containerType: "Box",
        indicator: String(n),
      }),
    );
  }
  for (const [box, count] of [
    [23, 14],
    [30, 2],
  ] as const) {
    for (let n = 1; n <= count; n += 1) {
      await add({
        name: `Folder D${String(n)}-C36`,
        level: 3,
        container: true,
        containerType: "Folder",
        parentId: boxes[box - 1],
      });
    }
  }
  await add({ name: "Folder F2-C17", level: 3, container: true, containerType: "Folder" });
  const room = await add({ name: "Invented strongroom", level: 0 });
  await add({ name: "Shelf A", level: 1, parentId: room });
  // More than the list shows at once on a phone, whatever earlier tests left.
  for (let n = 1; n <= 8; n += 1) await add({ name: `Invented attic ${String(n)}`, level: 0 });

  await page.goto("/storage");
  const list = page.getByRole("list", { name: "Locations" });
  await expect(list.getByRole("button", { name: /Boxes 21–40/ })).toBeVisible();
  await expect(list.getByRole("link", { name: "Box 23 14 inside" })).toHaveCount(0);
  await list.getByRole("button", { name: /Boxes 21–40/ }).click();
  await list.getByRole("link", { name: "Box 23 14 inside" }).click();
  await expect(page.getByRole("heading", { name: "Box 23", level: 2 })).toBeVisible();
  await expect(page.getByText("14 folders")).toBeVisible();
  await accessible(page, "Storage, a box");
  await page.screenshot({ path: join(SHOTS, "box.png"), fullPage: true });

  // Two folders to another box, in one save; it says so, and they are there.
  await page.getByRole("checkbox", { name: "Pick Folder D13-C36" }).check();
  await page.getByRole("checkbox", { name: "Pick Folder D14-C36" }).check();
  await page.getByRole("button", { name: "Move them" }).click();
  await page.getByRole("button", { name: /Move to/ }).click();
  await page.getByRole("option", { name: "Box 30" }).click();
  await accessible(page, "Storage, moving folders");
  await page.screenshot({ path: join(SHOTS, "move.png"), fullPage: true });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("Moved 2 places to Box 30.")).toBeVisible();
  await expect(page.getByText("12 folders")).toBeVisible();

  // A box onto a shelf, with what is in it.
  await page.getByRole("button", { name: "Move Box 23" }).click();
  await page.getByRole("button", { name: /Move to/ }).click();
  await page.getByRole("option", { name: "Invented strongroom › Shelf A" }).click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("Moved 1 place to Invented strongroom › Shelf A.")).toBeVisible();
  await expect(list.getByRole("link", { name: "Shelf A 1 inside" })).toBeVisible();

  // Found by its name in each box that has one, then Back.
  await page.getByRole("textbox", { name: "Find a place" }).fill("d1c36");
  await expect(page.getByRole("heading", { name: "2 matches" })).toBeVisible();
  await accessible(page, "Storage, what a search finds");
  await page.screenshot({ path: join(SHOTS, "find.png"), fullPage: true });
  await page
    .getByRole("list", { name: "2 matches" })
    .getByRole("listitem")
    .filter({ hasText: "Box 30" })
    .getByRole("link")
    .click();
  await expect(page.getByRole("heading", { name: "Folder D1-C36", level: 2 })).toBeFocused();
  await expect(page.getByRole("link", { name: "Next: Folder D2-C36" })).toBeVisible();
  // Its box is marked in the list and in sight there, though the list scrolls on its own.
  await expect(list.getByRole("link", { name: "Box 30 4 inside" })).toBeInViewport();
  await accessible(page, "Storage, a folder");
  await page.screenshot({ path: join(SHOTS, "folder.png"), fullPage: true });
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Box 23", level: 2 })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Box 23", level: 2 })).toBeVisible();
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
  // The list scrolls on its own; Alfa takes the rows out of sight in it to lie over what is under
  // it. Unrolled, every row is checked where it is.
  await page.screenshot({ path: join(SHOTS, "phone.png"), fullPage: true });
  await list.evaluate((ul) => {
    ul.style.maxHeight = "none";
  });
  await accessible(page, "Storage on a phone");

  // The top bar has room for its search and every button, however wide the window (S-3300).
  const search = page.getByRole("searchbox", { name: "Search everything" });
  const plus = page.getByRole("button", { name: "Add", exact: true }).first();
  for (const width of [1440, 1280, 1101, 1100, 900]) {
    await page.setViewportSize({ width, height: 900 });
    const [box, button] = [await search.boundingBox(), await plus.boundingBox()];
    expect(box?.width, `the search at ${String(width)}`).toBeGreaterThan(150);
    expect((box?.x ?? 0) + (box?.width ?? 0), `the search at ${String(width)}`).toBeLessThan(
      button?.x ?? 0,
    );
  }
  await page.screenshot({ path: join(SHOTS, "narrow.png") });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/storage/box-sizes");
  await expect(page.getByRole("heading", { name: "Box sizes", level: 1 })).toBeVisible();
  await accessible(page, "Box sizes");
  await page.screenshot({ path: join(SHOTS, "sizes.png"), fullPage: true });
  expect(errors).toEqual([]);
});
