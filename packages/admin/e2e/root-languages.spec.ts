// Languages in a real browser with the built admin: a template field that
// holds the title in Spanish is asked for in the record's form (S-468), and
// System settings › Languages makes a file and reads it back (S-469), with
// Siteimprove Alfa's rules on each. Every value is invented.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, seed, signInRoot } from "./helpers";

test("a title in Spanish, and Oculus's words as a file", async ({ page }) => {
  const errors = collectErrors(page);
  await signInRoot(page);
  const { siteName, recordTitle } = seed();
  await expect(page.getByRole("heading", { level: 1, name: siteName })).toBeVisible();
  await page.getByRole("link", { name: recordTitle }).first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}\/records\//);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const base = { label: "", kind: "text", required: false, repeatable: false, inherited: false };
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/two_languages",
    {
      template: {
        key: "two_languages",
        label: "Two languages",
        appliesTo: ["object"],
        fields: [
          { ...base, key: "rights", label: "Rights", kind: "rights", visibility: "public" },
          { ...base, key: "maker", label: "Maker", visibility: "public" },
          { ...base, key: "words_es", label: "Title (Spanish)", visibility: "public" },
        ],
      },
    },
    { "if-none-match": "*" },
  );

  // The system manager says what the field translates.
  await page.goto("/settings/templates/two_languages");
  const card = page.getByRole("region", { name: "Title (Spanish)" });
  await card.getByRole("button", { name: /This field translates/ }).click();
  await page.getByRole("option", { name: "The title" }).click();
  await expect(card.getByRole("button", { name: /Spanish Language/ })).toBeVisible();
  await expect(card.getByRole("button", { name: /Who sees it/ })).toHaveCount(0);
  await accessible(page, "Template with a translation");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  // Oculus's own words: a file out, and the same file back with one change.
  await page.goto("/settings/languages");
  await expect(page.getByText(/^Spanish: [\d,]+ of [\d,]+ texts so far\.$/)).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download the Spanish file" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("oculus-es.json");
  const text = readFileSync(await file.path(), "utf8");
  const words = JSON.parse(text) as { entries: { key: string; text: string }[] };
  const one = words.entries.find((e) => e.key === "common.save");
  if (one === undefined) throw new Error("no common.save");
  one.text = "Guardar ya";
  await page.getByLabel("Translations file (.json)").setInputFiles({
    name: "back.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(words)),
  });
  await expect(
    page.getByText("Spanish: 1 new or changed text, 0 refused, 0 left empty."),
  ).toBeVisible();
  await accessible(page, "Languages");
  await page.getByRole("checkbox", { name: "Accept: Guardar ya" }).check();
  const [accepted] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download 1 accepted text" }).click(),
  ]);
  expect(accepted.suggestedFilename()).toBe("oculus-es-accepted.json");
  if (process.env.OCULUS_E2E_SHOTS !== undefined) {
    await page.screenshot({
      path: `${process.env.OCULUS_E2E_SHOTS}/languages.png`,
      fullPage: true,
    });
  }
  expect(errors).toEqual([]);
});
