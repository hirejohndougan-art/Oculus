// The edit bar and "View on public site" (S-907) in a real browser against a
// throwaway database: a draft says why it can't be viewed; published, the
// button opens its public page in a new tab with the bar, whose Edit item
// comes back to the record; signed out, that link asks for sign-in. By
// keyboard, with Siteimprove Alfa's rules, at desktop and phone width.
// Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, seed, signInRoot } from "./helpers";

test("from a record to its public page and back", async ({ page, browser }) => {
  await signInRoot(page);
  const { siteName, recordTitle } = seed();
  await expect(page.getByRole("heading", { level: 1, name: siteName })).toBeVisible();
  await page.getByRole("link", { name: recordTitle }).first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}\/records\//);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/edit_bar_item",
    {
      template: {
        key: "edit_bar_item",
        label: "Edit bar item",
        appliesTo: ["object"],
        fields: [
          {
            key: "rights",
            label: "Rights statement",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      },
    },
    { "if-none-match": "*" },
  );
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/edit_bar_item/dublin-core",
    { mapping: { template: "edit_bar_item", entries: [{ field: "rights", term: "rights" }] } },
    { "if-none-match": "*" },
  );
  const made = await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "object",
      title: "An invented depot lantern",
      templateKey: "edit_bar_item",
      fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
    },
  });
  const id = (made.record as { id: string }).id;
  const admin = new URL(page.url()).origin;
  const path = `/sites/${siteId}/records/${id}`;
  const shots = join("test-results", "edit-bar");
  mkdirSync(shots, { recursive: true });

  const button = page.getByRole("button", { name: "View on public site" });
  await page.goto(path);
  await expect(page.getByText("Not on the public site: this record is a draft.")).toBeVisible();
  await expect(button).toBeDisabled();
  await accessible(page, "A draft record's button");
  await page.screenshot({ path: join(shots, "draft.png") });

  await ask(page, siteId, "POST", `/api/records/${id}/publish`, {}, { "if-match": '"v1"' });
  await page.goto(path);
  await expect(button).toBeEnabled();
  const opened = page.context().waitForEvent("page");
  await button.press("Enter");
  const shown = await opened;
  const errors = collectErrors(shown);
  await expect(shown).toHaveURL(new RegExp(`//127\\.0\\.0\\.1:\\d+/records/${id}$`));
  const bar = shown.getByRole("region", { name: "Editing this site" });
  await expect(bar.getByRole("link", { name: "Edit item" })).toHaveAttribute(
    "href",
    `${admin}${path}`,
  );
  await expect(bar.getByRole("link", { name: "Site design" })).toBeVisible();
  await accessible(shown, "A record's public page with the edit bar");
  await shown.screenshot({ path: join(shots, "bar.png") });

  for (const wide of [page, shown]) {
    await wide.setViewportSize({ width: 360, height: 740 });
    expect(
      await wide.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await expect(button).toBeVisible();
  await page.screenshot({ path: join(shots, "button-phone.png") });
  await accessible(shown, "The edit bar on a phone");
  await shown.screenshot({ path: join(shots, "bar-phone.png") });

  // By keyboard: the skip link, then the bar.
  await shown.keyboard.press("Tab");
  await shown.keyboard.press("Tab");
  await expect(bar.getByRole("link", { name: "Edit item" })).toBeFocused();
  expect(errors).toEqual([]);
  await shown.keyboard.press("Enter");
  await expect(shown).toHaveURL(`${admin}${path}`);
  await expect(
    shown.getByRole("heading", { level: 1, name: "An invented depot lantern" }),
  ).toBeVisible();

  // A visitor sees no bar, and the bar's link signed out asks for sign-in.
  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`${admin.replace("localhost", "127.0.0.1")}/records/${id}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("An invented depot lantern");
  await expect(visitor.getByRole("region", { name: "Editing this site" })).toHaveCount(0);
  await visitor.goto(`${admin}${path}`);
  await expect(visitor).toHaveURL(`${admin}/sign-in`);
  // Signed in there, the home page goes on to that record.
  await context.addCookies(await page.context().cookies());
  await visitor.goto(`${admin}/`);
  await expect(visitor).toHaveURL(`${admin}${path}`);
  await context.close();
});
