// A published item's own page (S-625, T-204j) as a visitor sees it, in a real
// browser against a throwaway database: what it is beside its picture, its
// five folds, the citations copied with their italics, and the larger picture
// over the page, with Siteimprove Alfa's rules on every fold and on the
// overlay, at desktop and phone width.
// Every value is invented; a staff-only field never shows.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  accessible,
  ask,
  collectErrors,
  gradientPng,
  openItems,
  seed,
  signInRoot,
} from "./helpers";

const field = (key: string, label: string, kind: string, extra: object = {}) => ({
  key,
  label,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

test("a published item's facts, folds, citations and larger picture", async ({ page, browser }) => {
  await signInRoot(page);
  const { siteName, recordTitle } = seed();
  await openItems(page, siteName);
  await page.getByRole("link", { name: recordTitle }).first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}\/records\//);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";

  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/public_scan",
    {
      template: {
        key: "public_scan",
        label: "Public scan",
        appliesTo: ["digital_asset"],
        fields: [
          field("rights", "Rights statement", "rights"),
          field("creator", "Creator", "text"),
          field("date", "Date", "date"),
          field("description", "Description", "long_text"),
          field("topic", "Topic", "text", { repeatable: true }),
          field("note", "Staff note", "text", { visibility: "staff" }),
        ],
      },
    },
    { "if-none-match": "*" },
  );
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/public_scan/dublin-core",
    {
      mapping: {
        template: "public_scan",
        entries: [
          { field: "rights", term: "rights" },
          { field: "creator", term: "creator" },
          { field: "date", term: "date" },
          { field: "description", term: "description" },
          { field: "topic", term: "subject" },
        ],
      },
    },
    { "if-none-match": "*" },
  );
  const made = await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "digital_asset",
      mediaType: "image/png",
      title: "An invented depot at dusk",
      templateKey: "public_scan",
      fields: {
        rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        creator: "Marsh, Ada",
        date: "1912-05-03",
        description: "An invented depot, seen from the invented tracks.",
        topic: ["Depots", "Railroads"],
        note: "Invented secret note for staff",
      },
    },
  });
  const id = (made.record as { id: string }).id;
  let version = made.version as number;
  for (const [n, [width, height]] of [
    [1200, 800],
    [700, 1000],
  ].entries()) {
    const sent = await ask(
      page,
      siteId,
      "POST",
      `/api/records/${id}/files`,
      gradientPng(width ?? 1, height ?? 1).toString("base64"),
      {
        "if-match": `"v${String(version)}"`,
        "x-oculus-file-name": `invented-${String(n)}.png`,
        "x-oculus-file-type": "image/png",
      },
    );
    version = (sent.version as number | undefined) ?? version;
  }
  await ask(
    page,
    siteId,
    "POST",
    `/api/records/${id}/publish`,
    {},
    {
      "if-match": `"v${String(version)}"`,
    },
  );

  const origin = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
    viewport: { width: 1280, height: 900 },
  });
  const visitor = await context.newPage();
  const errors = collectErrors(visitor);
  await visitor.goto(`${origin}/records/${id}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("An invented depot at dusk");
  expect(await visitor.content()).not.toContain("Invented secret note");
  const shots = join("test-results", "item-page");
  mkdirSync(shots, { recursive: true });

  // Beside the picture: what may be pressed, and the facts; the story under both (S-2101).
  const head = visitor.locator(".item-head");
  await expect(visitor.getByText("seen from the invented tracks")).toBeVisible();
  await expect(head.getByText("seen from the invented tracks")).toHaveCount(0);
  await expect(head.getByRole("link", { name: "Cite this" })).toBeVisible();
  const picture = await visitor.locator("#item-image-1").boundingBox();
  const beside = await head.boundingBox();
  expect(beside?.x ?? 0).toBeGreaterThan((picture?.x ?? 0) + (picture?.width ?? 0));

  // Everything longer is a tab, the first one open, their names in one row.
  const folds = visitor.locator("details.item-fold");
  await expect(folds.locator("summary")).toHaveText([
    "Subjects",
    "Rights",
    "Citations",
    "Technical details",
  ]);
  await expect(visitor.locator("details.item-fold[open] summary")).toHaveText(["Subjects"]);
  const tops = await folds
    .locator("summary")
    .evaluateAll((all) => all.map((s) => Math.round(s.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await accessible(visitor, "Item page, folded");
  await visitor.screenshot({ path: join(shots, "folded.png"), fullPage: true });
  for (const [name, text] of [
    ["Subjects", "Railroads"],
    ["Rights", "In Copyright"],
    ["Technical details", "JSON-LD and Dublin Core"],
  ] as const) {
    const fold = folds.filter({ has: visitor.locator("summary", { hasText: name }) });
    await fold.locator("summary").press("Enter");
    await expect(fold.locator(".item-fold-body")).toBeVisible();
    await expect(fold.locator(".item-fold-body")).toContainText(text);
    await expect(visitor.locator("details.item-fold[open]")).toHaveCount(1);
    await accessible(visitor, `Item page, ${name}`);
  }
  await expect(visitor).toHaveURL(/\?tab=details#item-panel-details$/);
  await head.getByRole("link", { name: "Cite this" }).press("Enter");
  await expect(visitor.getByText("APA (7th edition)")).toBeVisible();
  await expect(visitor.locator("#item-panel-citations summary")).toBeFocused();
  await accessible(visitor, "Item page, Citations");
  await visitor.screenshot({ path: join(shots, "citations.png"), fullPage: true });

  // Copied with its italics for a word processor, and plain for anything else.
  await visitor.getByRole("button", { name: "Copy APA citation" }).click();
  await expect(visitor.getByText("Copied.")).toBeVisible();
  const copied = await visitor.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const read = async (type: string) => (await item?.getType(type))?.text();
    return { plain: await read("text/plain"), rich: await read("text/html") };
  });
  expect(copied.plain).toMatch(
    /^Marsh, A\. \(1912, May 3\)\. An invented depot at dusk.*Retrieved \w+ \d+, \d{4}, from http/,
  );
  expect(copied.rich).toContain("<i>An invented depot at dusk</i>");

  // The larger picture: opened by keyboard, kept inside, next and back, closed with Escape.
  const zoom = visitor.locator("#item-image-1").getByRole("button", { name: "Zoom" });
  await zoom.press("Enter");
  const larger = visitor.getByRole("dialog", { name: "Larger picture" });
  await expect(larger).toBeVisible();
  const box = await larger.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(1100);
  await expect(larger.getByText("Image 1 of 2")).toBeVisible();
  // The same look as an exhibit's photos (S-2740): the item's title beside it, and its other pictures.
  await expect(larger.getByRole("heading")).toHaveText(
    (await visitor.locator("main h1").textContent())?.trim() ?? "",
  );
  await expect(larger.getByRole("button", { name: "Show image 2 of 2" })).toBeVisible();
  await accessible(visitor, "Larger picture");
  await larger.getByRole("button", { name: "Zoom in" }).click();
  await expect(larger.locator(".zoom-tile").first()).toBeAttached();
  await visitor.screenshot({ path: join(shots, "larger.png") });
  await larger.getByRole("button", { name: "Next image" }).click();
  await expect(larger.getByText("Image 2 of 2")).toBeVisible();
  for (let n = 0; n < 12; n++) {
    await visitor.keyboard.press("Tab");
    expect(
      await visitor.evaluate(
        () =>
          document.activeElement === document.body ||
          document.activeElement?.closest("dialog") !== null,
      ),
    ).toBe(true);
  }
  await visitor.keyboard.press("Escape");
  await expect(larger).toBeHidden();
  await expect(
    visitor.locator("#item-image-2").getByRole("button", { name: "Zoom" }),
  ).toBeFocused();

  // On a phone it fits, its words under the picture, and its button closes it.
  await visitor.setViewportSize({ width: 360, height: 740 });
  // The picture itself opens it, as its button does (S-3620).
  await visitor.locator("#item-image-2").locator(".zoom-picture").click();
  await expect(larger).toBeVisible();
  await accessible(visitor, "Larger picture on a phone");
  await visitor.screenshot({ path: join(shots, "larger-phone.png") });
  await larger.getByRole("button", { name: "Close the larger picture" }).click();
  await expect(larger).toBeHidden();
  expect(
    await visitor.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await visitor.screenshot({ path: join(shots, "phone.png"), fullPage: true });
  expect(errors).toEqual([]);

  // Every fold is an address (as when they were tabs), and works with scripts off.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const reader = await plain.newPage();
  await reader.goto(`${origin}/records/${id}?tab=rights#item-tab`);
  await expect(reader.locator("details.item-fold[open] summary")).toHaveText(["Rights"]);
  await reader.locator("#item-panel-subjects summary").click();
  await expect(reader.getByRole("link", { name: "Depots" })).toBeVisible();
  await reader.getByRole("link", { name: "Cite this" }).click();
  await expect(reader).toHaveURL(/\?tab=citations/);
  await expect(reader.locator("#item-panel-citations .item-fold-body")).toBeVisible();
  await plain.close();
  await context.close();
});
