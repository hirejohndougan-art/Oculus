// A new item's next ID number (S-3090), in a real browser: the start of a
// built-up number typed, the number added on leaving the box, changed by hand
// and saved, with Siteimprove Alfa's rules, at desktop and phone width.
// Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, openItems, seed, signInRoot } from "./helpers";

test("the next ID number is filled in, and can be changed before saving", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await signInRoot(page);
  await openItems(page, seed().siteName);
  const siteId = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const template = {
    key: "numbered_item",
    label: "Numbered item",
    appliesTo: ["object"],
    fields: [
      {
        key: "identifier",
        label: "Identifier",
        kind: "text",
        required: false,
        repeatable: true,
        visibility: "public",
        inherited: false,
      },
    ],
  };
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/numbered_item",
    { template },
    {
      "if-none-match": "*",
    },
  );
  for (const [title, number] of [
    ["Invented ledger", "AB1C2N0101"],
    ["Invented slides", "AB7C9N0102 - AB7C9N0140"],
  ]) {
    await ask(page, siteId, "POST", "/api/records", {
      record: {
        kind: "object",
        title,
        templateKey: "numbered_item",
        fields: { identifier: [number] },
      },
    });
  }
  const shots = join("test-results", "next-number");
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  page.setDefaultTimeout(10_000);
  await page.goto(`/sites/${siteId}/records/new?kind=object`);
  // Named, since other tests in the same run leave templates of their own.
  await page.getByRole("button", { name: /Template/ }).click();
  await page.getByRole("option", { name: "Numbered item" }).click();
  await page.getByRole("button", { name: "Start cataloging" }).click();
  const title = page.getByRole("textbox", { name: /^Title/ });
  await title.fill("Invented lantern");
  const box = page.getByRole("textbox", { name: /^Identifier 1 of 1/ });
  await expect(page.getByText("such as AB7C9N")).toBeVisible();
  await accessible(page, "New item, number not started");
  await page.screenshot({ path: join(shots, "start.png"), fullPage: true });
  await box.fill("AB3C5N");
  await title.focus();
  await expect(box).toHaveValue("AB3C5N0141");
  await expect(page.getByText(/filled in the next number/)).toBeVisible();
  await accessible(page, "New item, number filled in");
  await page.setViewportSize({ width: 375, height: 800 });
  // The side menu slides away first.
  await page.waitForTimeout(600);
  await box.evaluate((el) => {
    el.scrollIntoView({ block: "center" });
  });
  await page.screenshot({ path: join(shots, "phone.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await box.fill("AB3C5N0150");
  await title.focus();
  await expect(box).toHaveValue("AB3C5N0150");
  await page
    .getByRole("button", { name: /^(Create|Save)/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/records\/[0-9a-f-]{36}/);
  await expect(page.getByText("AB3C5N0150").first()).toBeVisible();
  expect(errors).toEqual([]);
});
