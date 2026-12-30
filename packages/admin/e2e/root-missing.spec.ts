// Items marked missing in a real browser against a throwaway database (S-3210,
// S-3220): marked from an item's More menu, listed to print, found again; and
// flagged by a damage and loss incident; with Siteimprove Alfa's rules and the
// page's fit on a phone. Every place and record here is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  accessible,
  ask,
  collectErrors,
  makeMember,
  openItems,
  scene,
  seed,
  signInAndSetUp,
} from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "missing");

async function check(page: Page, screen: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  const file = screen.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  await accessible(page, screen);
  await page.screenshot({ path: join(SHOTS, `${file}.png`), fullPage: true });
  await page.setViewportSize({ width: 360, height: 780 });
  await accessible(page, `${screen}, on a phone`);
  expect(await measure(page), `${screen}, on a phone`).toEqual([]);
  await page.screenshot({ path: join(SHOTS, `${file}-phone.png`), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("an item is marked missing, printed in the list, and found again", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = collectErrors(page);
  const { siteName, password } = seed();
  await makeMember({
    email: "missing-keeper@example.org",
    displayName: "Kit Invented",
    roles: ["cataloger"],
  });
  await signInAndSetUp(page, "missing-keeper@example.org", password);
  await openItems(page, siteName);
  const siteId = /\/sites\/([^/?#]+)/.exec(page.url())?.[1] ?? "";
  const post = (path: string, body: unknown) => ask(page, siteId, "POST", path, body);
  const make = async (record: Record<string, unknown>) =>
    ((await post("/api/records", { record: { fields: {}, ...record } })).record as { id: string })
      .id;
  const lamp = await make({ kind: "object", title: "Invented brass lamp", templateKey: "object" });
  const bowl = await make({ kind: "object", title: "Invented blue bowl", templateKey: "object" });
  const shelf = (
    (
      await post("/api/storage/locations", {
        location: { kind: "storage", name: "Invented missing room", level: 0 },
      })
    ).location as { id: string }
  ).id;
  await post("/api/storage/moves", {
    move: { recordId: lamp, locationId: shelf, movedOn: "2026-01-05", reason: "placement" },
  });
  const scan = await make({
    kind: "digital_asset",
    title: "Invented photo of the lamp",
    templateKey: "photo",
    mediaType: "image/png",
    represents: lamp,
  });
  await ask(
    page,
    siteId,
    "POST",
    `/api/records/${scan}/files`,
    (await scene(browser, 600, 450, 40, "#d9c7a8")).toString("base64"),
    {
      "if-match": '"v1"',
      "x-oculus-file-name": "lamp.png",
      "x-oculus-file-type": "image/png",
    },
  );

  await page.goto(`/sites/${siteId}/records/${lamp}`);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Mark as missing" }).click();
  await expect(page.getByRole("heading", { name: "Mark this item as missing?" })).toBeVisible();
  await page.getByRole("textbox", { name: /What happened/ }).fill("Not on its shelf");
  await check(page, "Asking before marking missing");
  await page.getByRole("button", { name: "Mark as missing" }).click();
  await expect(page.getByText(/marked missing by Kit Invented/)).toBeVisible();
  await expect(page.getByText(/It should be in Invented missing room/)).toBeVisible();
  await check(page, "An item marked missing");

  // A loss report says the same of another.
  const today = new Date().toISOString().slice(0, 10);
  await post("/api/incidents", {
    siteId,
    incident: {
      kind: "loss",
      summary: "Gone after an invented event.",
      happenedOn: today < "2026-01-06" ? today : "2026-01-06",
      reportedBy: "Kit Invented",
      objects: [{ recordId: bowl, outcome: "missing" }],
    },
  });
  await page.goto(`/sites/${siteId}/inventories`);
  await expect(page.getByRole("link", { name: "Invented blue bowl" })).toBeVisible();
  await check(page, "Inventory checks with missing items");
  await page.getByRole("link", { name: "Print missing items" }).click();
  await expect(page.getByRole("heading", { name: `Missing items: ${siteName}` })).toBeVisible();
  await expect(page.locator("td img")).toHaveJSProperty("complete", true);
  await expect(page.getByText(/still loading/)).toHaveCount(0);
  await check(page, "Print missing items");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print the list" })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Oculus" })).toBeHidden();
  await page.screenshot({ path: join(SHOTS, "on-paper.png"), fullPage: true });
  await page.emulateMedia({ media: "screen" });

  await page.goto(`/sites/${siteId}/records/${lamp}`);
  await page.getByRole("button", { name: "Found it" }).click();
  await expect(page.getByText(/Missing since/)).toHaveCount(0);
  await page.goto(`/sites/${siteId}/inventories/missing`);
  await expect(page.getByText("Invented blue bowl")).toBeVisible();
  await expect(page.getByText("Invented brass lamp")).toHaveCount(0);
  expect(errors).toEqual([]);
});
