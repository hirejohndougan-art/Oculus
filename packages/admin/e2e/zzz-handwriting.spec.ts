// Handwriting read on another computer (T-217) in a real browser against the
// built admin and a throwaway database: staff add an item's scan, download
// the set, give back a results file, compare each line with its piece of the
// picture at phone and desktop width, and approve it for visitors. No reader
// is run here: the results are written by hand. Every word is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, openSeedSite, signInRoot } from "./helpers";

test.describe.configure({ timeout: 180_000 });
const SHOTS = join("test-results", "handwriting");
const WIDTHS = [
  ["phone", 375],
  ["desktop", 1280],
] as const;
const LINES = ["Dear Ada, the boat came in", "with the tide on Tuesday", "and all are well here."];
const top = (n: number) => 150 + n * 130;
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("handwriting comes back as a draft, and a person makes it the page's text", async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";

  // An invented letter, drawn here.
  const paper = await browser.newPage({ viewport: { width: 1200, height: 640 } });
  await paper.setContent(
    `<body style="margin:0;background:#f3ead8"><svg width="1200" height="640">${LINES.map(
      (line, n) =>
        `<text x="90" y="${String(top(n) + 50)}" font-size="58" font-style="italic" font-family="cursive" fill="#2b2a55">${line}</text>`,
    ).join("")}</svg></body>`,
  );
  const picture = await paper.screenshot({ type: "jpeg", quality: 85 });
  await paper.close();

  const once = { "if-none-match": "*" };
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/handwritten_scan",
    {
      template: {
        key: "handwritten_scan",
        label: "Handwritten scan",
        appliesTo: ["digital_asset"],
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
    once,
  );
  const { record } = (await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "digital_asset",
      title: "Letter to Ada about the invented boat",
      templateKey: "handwritten_scan",
      mediaType: "image/jpeg",
      fields: {},
    },
  })) as { record: { id: string } };
  await ask(page, siteId, "POST", `/api/records/${record.id}/files`, picture.toString("base64"), {
    "if-match": '"v1"',
    "x-oculus-file-name": "letter.jpg",
  });

  await page.goto(`/sites/${siteId}/transcriptions`);
  await page.getByRole("link", { name: "Handwriting read by a machine" }).click();
  await expect(page.getByText("No pages are waiting to be read.")).toBeVisible();
  await page.getByRole("textbox", { name: /Record/ }).fill("invented boat");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: /Choose: Letter to Ada/ }).click();
  await page.getByRole("button", { name: "Add its pictures" }).click();
  await expect(page.getByText(/1 picture of .* is waiting to be read/)).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download pages 1 to 1" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("handwriting-pages-1.zip");
  const waiting = (await page.evaluate(
    async (path) => (await (await fetch(path)).json()) as unknown,
    `/api/sites/${siteId}/handwriting`,
  )) as { pages: { id: string }[] };

  const results = {
    format: "oculus-handwriting-results",
    version: 1,
    pages: [
      {
        id: waiting.pages[0]?.id,
        engine: "kraken 7.3 (invented model)",
        width: 1200,
        height: 640,
        lines: [
          "Deer Ada, the boat came in",
          "with the tide on Tuesday",
          "aud all are wcll here.",
        ].map((text, n) => ({ text, box: [90, top(n), 760, 72], sure: [71, 96, 58][n] })),
      },
    ],
  };
  await page.getByLabel("Results file").setInputFiles({
    name: "handwriting-results.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(results)),
  });
  await expect(page.getByText("1 page is ready to be checked.")).toBeVisible();
  await page.getByRole("button", { name: "To check (1)" }).click();
  const check = page.getByRole("link", { name: /^Check “Letter to Ada/ });
  await expect(check).toBeVisible();
  for (const [size, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page), `list, ${size}`).toBe(true);
    await accessible(page, `Handwriting (${size})`);
    await page.screenshot({ path: join(SHOTS, `list-${size}.png`), fullPage: true });
  }
  await check.click();
  await expect(page.getByRole("textbox", { name: /^Line 1/ })).toHaveValue(
    (LINES[0] ?? "").replace("Dear", "Deer"),
  );
  // Each line's piece of the picture is drawn, not blank.
  await expect
    .poll(() =>
      page.getByRole("img", { name: "Picture of line 1" }).evaluate((c: HTMLCanvasElement) => {
        const data = c.getContext("2d")?.getImageData(0, 0, c.width, c.height).data ?? [];
        return Array.from(data).some((v, i) => i % 4 === 0 && v < 90);
      }),
    )
    .toBe(true);
  for (const [size, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page), `compare, ${size}`).toBe(true);
    await accessible(page, `Comparing handwriting (${size})`);
    await page.screenshot({ path: join(SHOTS, `compare-${size}.png`), fullPage: true });
  }
  await page.getByRole("textbox", { name: /^Line 1/ }).fill(LINES[0] ?? "");
  await page.getByRole("textbox", { name: /^Line 3/ }).fill(LINES[2] ?? "");
  await page.getByRole("button", { name: "Keep for later" }).click();
  await expect(page.getByText("Your corrections are kept.", { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^Line 3/ })).toHaveValue(LINES[2] ?? "");
  await page.getByRole("checkbox", { name: /Show this text to visitors/ }).check();
  await page.getByRole("button", { name: "I compared it: approve" }).click();
  await expect(page.getByText(/of every 100 letters wrong/)).toBeVisible();
  const text = (await page.evaluate(async (path) => {
    const { files } = (await (await fetch(`${path}/files`)).json()) as { files: { id: string }[] };
    return (await (await fetch(`${path}/files/${files[0]?.id ?? ""}/text/1`)).json()) as unknown;
  }, `/api/records/${record.id}`)) as object;
  expect(JSON.stringify(text)).toContain(LINES.join("\\n"));
  await page.getByRole("link", { name: "Handwriting", exact: true }).click();
  await expect(page.getByRole("row", { name: /invented model/ })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "after.png"), fullPage: true });
  expect(errors).toEqual([]);
});
