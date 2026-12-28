// The card a name on the Authorities page opens (S-2870, S-2880), in a real
// browser: its frame empty with no photo, a photo added from it, one she is
// tagged in, the one viewer with its zoom and keyboard, and the part of a
// photo chosen for the frame, with Siteimprove Alfa's rules on each, at
// desktop and phone width. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Browser } from "@playwright/test";
import { accessible, ask, collectErrors, openItems, seed, signInRoot } from "./helpers";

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

/** An invented picture: a field, a barn and a sun, with the barn at `x`. */
async function scene(browser: Browser, width: number, height: number, x: number, sky: string) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<body style="margin:0"><svg width="${String(width)}" height="${String(height)}"
    viewBox="0 0 100 75" preserveAspectRatio="xMidYMid slice"><rect width="100" height="75" fill="${sky}"/>
    <circle cx="82" cy="14" r="7" fill="#f3dfa2"/><path d="M0 48 Q30 40 60 47 T100 44 V75 H0Z" fill="#8a9a5b"/>
    <path d="M0 58 Q40 52 100 60 V75 H0Z" fill="#6d7d45"/><g transform="translate(${String(x)} 30)">
    <path d="M0 10 L10 0 L20 10 V26 H0Z" fill="#8c3b2a"/><rect x="7" y="14" width="6" height="12" fill="#f4eee0"/>
    </g></svg></body>`);
  const png = await page.screenshot({ type: "png" });
  await page.close();
  return png;
}

test("a person's card, its photos and its main picture", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await signInRoot(page);
  await openItems(page, seed().siteName);
  const siteId = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const template = (key: string, appliesTo: string[], fields: object[]) =>
    ask(
      page,
      siteId,
      "PUT",
      `/api/templates/${key}`,
      { template: { key, label: key, appliesTo, fields } },
      { "if-none-match": "*" },
    );
  await template(
    "card_person",
    ["agent"],
    [
      field("dates_of_existence", "Dates of existence", "date", { visibility: "staff" }),
      field("history", "History or biography", "long_text"),
      field("places", "Lived in", "text"),
      field("functions", "Work", "text"),
      field("authority_uris", "Identifier URIs", "link", { repeatable: true }),
      field("spouses", "Spouses", "record_link", {
        repeatable: true,
        visibility: "staff",
        recordKinds: ["agent"],
      }),
    ],
  );
  await template(
    "card_item",
    ["object", "digital_asset"],
    [field("creator", "Creator", "record_link", { recordKinds: ["agent"] })],
  );
  const make = async (record: object) =>
    ((await ask(page, siteId, "POST", "/api/records", { record })).record as { id: string }).id;
  const mary = await make({
    kind: "agent",
    agentType: "person",
    title: "Marsh, Mary, 1870-1940",
    templateKey: "card_person",
    fields: { dates_of_existence: "1870/1940" },
  });
  const ada = await make({
    kind: "agent",
    agentType: "person",
    title: "Marsh, Ada, 1866-1934",
    templateKey: "card_person",
    fields: {
      dates_of_existence: "1866/1934",
      history:
        "An invented farmer and shopkeeper. She and Mary Marsh ran a strawberry farm near the depot.",
      functions: "Farmer, shopkeeper",
      places: "Dickinson, Texas",
      spouses: [{ recordId: mary, label: "Marsh, Mary" }],
    },
  });
  const papers = await make({
    kind: "object",
    title: "Invented railroad papers",
    templateKey: "card_item",
    fields: { creator: { recordId: ada, label: "A. Marsh" } },
  });

  const shots = join("test-results", "authority-card");
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/sites/${siteId}/authorities/${ada}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ada Marsh");
  await expect(page.getByText("1866 to 1934")).toBeVisible();
  const add = page.getByRole("button", { name: "Add a photo" });
  await expect(add).toHaveCount(2);
  await accessible(page, "Card with no photo");
  await page.screenshot({ path: join(shots, "empty.png"), fullPage: true });

  // One added from the empty frame, one she is tagged in.
  const [asked] = await Promise.all([page.waitForEvent("filechooser"), add.first().click()]);
  await asked.setFiles({
    name: "Strawberry field.png",
    mimeType: "image/png",
    buffer: await scene(browser, 1200, 900, 20, "#b9cfdc"),
  });
  await expect(page.getByText(/^The photo was added\./)).toBeVisible();
  const scan = await make({
    kind: "digital_asset",
    mediaType: "image/png",
    title: "Train day scan",
    templateKey: "card_item",
    represents: papers,
    fields: {},
  });
  const sent = await ask(
    page,
    siteId,
    "POST",
    `/api/records/${scan}/files`,
    (await scene(browser, 1600, 900, 70, "#d9c7a8")).toString("base64"),
    {
      "if-match": '"v1"',
      "x-oculus-file-name": "train.png",
      "x-oculus-file-type": "image/png",
    },
  );
  const fileId = (sent.file as { id: string }).id;
  await ask(page, siteId, "PUT", `/api/photo-tags/${crypto.randomUUID()}`, {
    tag: {
      fileId,
      region: { x: 0.68, y: 0.36, w: 0.2, h: 0.34 },
      personId: ada,
      staffOnly: false,
    },
    expectedVersion: 0,
  });
  await page.reload();
  const photos = page.getByRole("region", { name: "Photos (2)" });
  await expect(photos.getByRole("listitem")).toHaveCount(2);
  await expect(photos.locator("img")).toHaveCount(2);
  const frame = page.getByRole("button", { name: /^See the main picture/ });
  await expect(frame.locator("svg")).toBeVisible();
  await expect(page.getByText("Shown there as A. Marsh")).toBeVisible();
  await accessible(page, "Card with photos");
  await page.screenshot({ path: join(shots, "card.png"), fullPage: true });

  // The one viewer: whole at first, zoomed by the keyboard, moved along, and closed.
  await photos.getByRole("button", { name: /^Invented railroad papers/ }).press("Enter");
  const viewer = page.getByRole("dialog", { name: "Invented railroad papers" });
  await expect(viewer).toBeVisible();
  const stage = viewer.getByRole("group", { name: /^Photo: Invented railroad papers/ });
  await stage.press("+");
  await expect(viewer.getByText("150%")).toBeVisible();
  const scrolled = await stage.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(scrolled).toBe(true);
  await stage.press("0");
  await expect(viewer.getByText("100%")).toBeVisible();
  // Every small picture came, though the server makes one at a time.
  await expect
    .poll(() =>
      viewer
        .getByRole("listitem")
        .locator("img")
        .evaluateAll((all) => all.map((i) => (i as HTMLImageElement).naturalWidth > 0)),
    )
    .toEqual([true, true]);
  await accessible(page, "Photo viewer", { modal: true });
  await page.screenshot({ path: join(shots, "viewer.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await accessible(page, "Photo viewer, phone", { modal: true });
  await page.screenshot({ path: join(shots, "viewer-phone.png") });
  await page.setViewportSize({ width: 1280, height: 900 });

  // Which part of it stands in the frame.
  await viewer.getByRole("button", { name: "Make this the main picture" }).click();
  const chooser = page.getByRole("dialog", { name: "Which part of the photo shows?" });
  const across = chooser.getByRole("slider", { name: "Left to right" });
  await expect(across).toBeVisible();
  // It starts around her, where she is tagged.
  expect(Number(await across.inputValue())).toBeGreaterThan(65);
  await accessible(page, "Choosing the part", { modal: true });
  await page.screenshot({ path: join(shots, "part.png") });
  const size = chooser.getByRole("slider", { name: "Size of the frame" });
  const before = Number(await size.inputValue());
  await size.press("ArrowLeft");
  expect(Number(await size.inputValue())).toBeLessThan(before);
  // Dragged on the photo itself, too.
  const photo = await chooser.locator("img, svg[role=img]").first().boundingBox();
  if (photo === null) throw new Error("no photo to drag on");
  const at = Number(await across.inputValue());
  await page.mouse.move(photo.x + photo.width / 2, photo.y + photo.height / 2);
  await page.mouse.down();
  await page.mouse.move(photo.x + photo.width / 4, photo.y + photo.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(Number(await across.inputValue())).toBeLessThan(at);
  await chooser.getByRole("button", { name: "Use this part" }).click();
  await expect(chooser).toHaveCount(0);
  await expect(
    photos.getByRole("button", { name: /^Invented railroad papers.*Main picture/ }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "See the main picture: Invented railroad papers" }),
  ).toBeVisible();

  // On a phone everything is there, nothing wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("link", { name: "Open the record" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await accessible(page, "Card, phone");
  await page.screenshot({ path: join(shots, "card-phone.png"), fullPage: true });

  // "Find a match" opens the record with that field ready to fill in.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("link", { name: "Find a match" }).click();
  await expect(page).toHaveURL(new RegExp(`/records/${ada}\\?field=authority_uris$`));
  await expect(page.getByRole("group", { name: "Identifier URIs" }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
