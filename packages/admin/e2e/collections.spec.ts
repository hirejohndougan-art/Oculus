// The Collections screen (S-310) in a real browser against the built admin and
// a throwaway database, by keyboard only: a cataloger of its own
// opens Collections from the sidebar, opens the invented fonds, opens its
// series in the tree with the arrow keys, moves the series to the top level,
// and makes a new collection, which opens in the record editor. Siteimprove
// Alfa's rules run on each new screen and state; no CSP refusal or script
// error may happen on the way.
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, seed, signInAndSetUp } from "./helpers";

/** The sidebar's Collections link (the page's own path names it too). */
async function openCollections(page: Page) {
  await page
    .getByRole("navigation", { name: "Oculus" })
    .getByRole("link", { name: "Collections" })
    .focus();
  await page.keyboard.press("Enter");
}

async function press(page: Page, name: string | RegExp, role: "button" | "link" = "button") {
  const control = page.getByRole(role, { name, exact: typeof name === "string" });
  if (role === "button") await expect(control).toBeEnabled();
  await control.focus();
  await page.keyboard.press("Enter");
}

test("list the collections, open one's tree, move a part and make a collection", async ({
  page,
}) => {
  const { archivistEmail, password, collectionTitle } = seed();
  const errors = collectErrors(page);
  await signInAndSetUp(page, archivistEmail, password);

  // The list, from the sidebar.
  await openCollections(page);
  await expect(page.getByRole("heading", { level: 1, name: "Collections" })).toBeVisible();
  const row = page.getByRole("row", { name: new RegExp(collectionTitle) });
  await expect(row).toContainText("Fonds");
  await expect(row).toContainText("1 unit, 1 item");
  await accessible(page, "Collections");

  // A unit and its tree.
  await press(page, collectionTitle, "link");
  await expect(page.getByRole("heading", { level: 1, name: collectionTitle })).toBeVisible();
  const tree = page.getByRole("treegrid", { name: `Parts of ${collectionTitle}` });
  const series = tree.getByRole("row", { name: "Invented timetables" });
  await expect(series).toHaveAttribute("aria-expanded", "false");
  await accessible(page, "A collection's tree");
  await series.focus();
  await page.keyboard.press("ArrowRight");
  await expect(series).toHaveAttribute("aria-expanded", "true");
  await expect(tree.getByRole("row", { name: "Invented timetable, 1909" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(tree.getByRole("row", { name: "Invented timetable, 1909" })).toBeFocused();
  await accessible(page, "A collection's tree, opened");

  // Move the series to the top level.
  await press(page, "Move Invented timetables");
  const move = page.getByRole("form", { name: "Move Invented timetables" });
  await expect(move).toBeFocused();
  await accessible(page, "Moving a unit");
  await move.getByRole("radio", { name: /The top level/ }).focus();
  await page.keyboard.press("Space");
  await press(page, "Move it");
  await expect(page.getByText('Moved "Invented timetables" to the top level.')).toBeVisible();
  await expect(tree).toHaveCount(0);

  // Make a new collection: it opens in the record editor as a draft.
  await openCollections(page);
  await expect(page.getByRole("link", { name: "Invented timetables" })).toBeVisible();
  await press(page, "New collection");
  const form = page.getByRole("form", { name: "New collection" });
  await expect(form).toBeFocused();
  await accessible(page, "New collection");
  await form.getByLabel(/^Title/).focus();
  await page.keyboard.type("Invented Lighthouse Keepers collection");
  await press(page, "Make the collection");
  await expect(
    page.getByRole("heading", { level: 1, name: "Invented Lighthouse Keepers collection" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}\/records\/[0-9a-f-]{36}$/);

  expect(errors).toEqual([]);
});
