// What staff see before they add a recording (S-3100), in a real browser: the
// largest file, which video and sound files play, and a warning on one that
// won't, on an item's page and on Add many files; at desktop and phone width
// with Siteimprove Alfa's rules. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, openItems, seed, signInRoot } from "./helpers";

test("the largest file and which recordings play are said where files are added", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const shots = process.env.OCULUS_E2E_SHOTS;
  if (shots !== undefined) mkdirSync(shots, { recursive: true });
  await signInRoot(page);
  await openItems(page, seed().siteName);
  const siteId = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/film_item",
    {
      template: {
        key: "film_item",
        label: "Film item",
        appliesTo: ["object", "digital_asset"],
        fields: [
          {
            key: "description",
            label: "Description",
            kind: "long_text",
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
  const made = await ask(page, siteId, "POST", "/api/records", {
    record: { kind: "object", title: "An invented parade", templateKey: "film_item", fields: {} },
  });
  const item = (made.record as { id: string }).id;

  const guide = page.getByText("Which video and sound files play?");
  for (const [name, path] of [
    ["item", `/sites/${siteId}/records/${item}`],
    ["batch", `/sites/${siteId}/batch-upload`],
  ] as const) {
    await page.goto(path);
    if (name === "item") await page.getByRole("tab", { name: /^Files/ }).click();
    await expect(page.getByText(/Files up to .+ each/).first()).toBeVisible();
    await guide.first().click();
    await expect(page.getByText(/Best for everyone: MP4 with H\.264/).first()).toBeVisible();
    for (const [size, width] of [
      ["desktop", 1280],
      ["phone", 390],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await guide.first().scrollIntoViewIfNeeded();
      await accessible(page, `the upload guide, ${name}, ${size}`);
      if (shots !== undefined) await page.screenshot({ path: join(shots, `${name}-${size}.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    // An invented AVI: only its RIFF header.
    const avi = Buffer.alloc(64);
    avi.write("RIFF", 0, "latin1");
    avi.writeUInt32LE(56, 4);
    avi.write("AVI ", 8, "latin1");
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: "parade reel.avi", mimeType: "video/x-msvideo", buffer: avi });
    await expect(page.getByText(/can't play this file as it is: convert it first/)).toBeVisible();
    if (shots !== undefined) await page.screenshot({ path: join(shots, `${name}-warned.png`) });
  }
  expect(errors).toEqual([]);
});
