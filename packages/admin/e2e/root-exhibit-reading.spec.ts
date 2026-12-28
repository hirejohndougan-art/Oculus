// Reading an exhibit (S-2410 to S-2500; John, 2026-12-27) in a real browser,
// at phone and desktop width: each photo and its words in one box, a photo
// opened full screen and zoomed, a link to a record showing its card first,
// the Exhibits page as cards and as a list from A to Z, "Seen in" as a tab,
// and the search as wide as its page. Every value is invented; what is made
// is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, gradientPng, openSeedSite, signInRoot } from "./helpers";

test.describe.configure({ timeout: 240_000 });

const uuid = (n: number) => `d7b2f4c1-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const SHOTS = join("test-results", "exhibit-reading");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// It opens many public pages, and the server lets an address have 300 a
// minute: the tests after this one start with a fresh minute, not with what
// is left of this one's.
test.afterAll(async () => {
  test.setTimeout(90_000);
  await new Promise((resolve) => setTimeout(resolve, 61_000));
});

test("an exhibit's photos, links, boxes and lists", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");

  // A published photograph.
  const field = (key: string, label: string, kind: string) => ({
    ...{ key, label, kind, required: false, repeatable: false },
    ...{ visibility: "public", inherited: false },
  });
  /** A template whose fields visitors can see. */
  const template = async (key: string, kind: string, fields: readonly { key: string }[]) => {
    const at = `/api/templates/${key}`;
    const fresh = { "if-none-match": "*" };
    const of = { template: { key, label: key, appliesTo: [kind], fields } };
    await ask(page, siteId, "PUT", at, of, fresh);
    const entries = fields.map((f) => ({ field: f.key, term: f.key }));
    const mapping = { mapping: { template: key, entries } };
    await ask(page, siteId, "PUT", `${at}/dublin-core`, mapping, fresh);
  };
  const description = field("description", "Description", "long_text");
  const rights = field("rights", "Rights statement", "rights");
  await template("reading_scan", "digital_asset", [rights, description]);
  await template("reading_name", "agent", [description]);
  const made = await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "digital_asset",
      mediaType: "image/png",
      title: "Invented boxcar at the depot",
      templateKey: "reading_scan",
      fields: {
        rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        description: "It stood in for the depot while a new one was built.",
      },
    },
  });
  const photo = (made.record as { id: string }).id;
  const sent = await ask(
    page,
    siteId,
    "POST",
    `/api/records/${photo}/files`,
    gradientPng(1600, 1000).toString("base64"),
    {
      "if-match": `"v${String(made.version)}"`,
      "x-oculus-file-name": "invented.png",
      "x-oculus-file-type": "image/png",
    },
  );
  const publishIt = (id: string, version: unknown) =>
    ask(
      page,
      siteId,
      "POST",
      `/api/records/${id}/publish`,
      {},
      { "if-match": `"v${String(version)}"` },
    );
  await publishIt(photo, sent.version ?? made.version);

  // A published person, and one still a draft, both named in the text (S-2450).
  const person = async (title: string) => {
    const one = await ask(page, siteId, "POST", "/api/records", {
      record: {
        kind: "agent",
        agentType: "person",
        title,
        templateKey: "reading_name",
        fields: {},
      },
    });
    return { id: (one.record as { id: string }).id, version: one.version };
  };
  const ada = await person("Lampwright, Ada Invented, 1866-1934");
  await publishIt(ada.id, ada.version);
  const hidden = await person("Wickham, Hidden");

  const at = "/exhibits/invented-fires";
  const words = (id: string, text: string, link = false) => ({
    ...{ id, elType: "widget", widgetType: "text-editor" },
    settings: {
      editor: [
        {
          type: "paragraph",
          runs: [
            { text },
            ...(link
              ? [{ text: "More about this photograph", link: { type: "record", recordId: photo } }]
              : []),
          ],
        },
      ],
    },
  });
  const column = (id: string, ...elements: object[]) => ({
    ...{ id, elType: "column", settings: { _column_size: 50 } },
    elements,
  });
  const story = {
    v: 1,
    elements: [
      {
        ...{ id: "s1", elType: "section", settings: { gap: "no" } },
        elements: [
          column(
            "c1",
            words(
              "w1",
              "The invented depot burned, and Ada Lampwright and Hidden Wickham brought a boxcar.",
            ),
          ),
          column(
            "c2",
            {
              ...{ id: "p1", elType: "widget", widgetType: "oculus-block" },
              settings: {
                block: { type: "image", recordId: photo, description: "An invented boxcar" },
              },
            },
            words("w2", "Taken after the fire. ", true),
          ),
        ],
      },
      {
        ...{ id: "s2", elType: "section", settings: { gap: "no" } },
        elements: [column("c3", words("w3", "Words by themselves have a box too."))],
      },
      {
        ...{ id: "s3", elType: "section", settings: { gap: "no" } },
        elements: [
          column(
            "c4",
            {
              ...{ id: "h4", elType: "widget", widgetType: "heading" },
              settings: { title: "Sources for this page" },
            },
            words("w4", "[1] An invented newspaper, 1900."),
            {
              ...{ id: "p2", elType: "widget", widgetType: "oculus-block" },
              settings: {
                block: {
                  ...{ type: "image", recordId: photo, description: "The boxcar again" },
                  caption: "A second look",
                },
              },
            },
          ),
        ],
      },
    ],
  };
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      {
        id: uuid(1),
        title: "Invented fires",
        address: at,
        blocks: [
          { type: "text", paragraphs: ["Main page."] },
          { type: "image", recordId: photo, description: "An invented boxcar" },
        ],
      },
      {
        id: uuid(2),
        title: "Fire and a boxcar",
        address: `${at}/boxcar`,
        blocks: [],
        blueprint: story,
      },
      {
        id: uuid(3),
        title: "The Aqueduct",
        address: "/exhibits/aqueduct",
        blocks: [{ type: "text", paragraphs: ["Water."] }],
      },
      {
        id: uuid(4),
        title: "Its arches",
        address: "/exhibits/aqueduct/arches",
        blocks: [{ type: "text", paragraphs: ["Arches."] }],
      },
    ],
    exhibits: [
      {
        id: uuid(8),
        title: "Invented fires",
        summary: "Embers of old.",
        coverPageId: uuid(1),
        pageIds: [uuid(2)],
        // A header of its own with slides that turn (S-2510).
        header: {
          blocks: [],
          blueprint: {
            v: 1,
            elements: [
              {
                ...{ id: "hd", elType: "container", settings: {} },
                elements: [
                  { id: "hd1", elType: "widget", widgetType: "nav-menu", settings: {} },
                  { id: "hd2", elType: "widget", widgetType: "site-link", settings: {} },
                  {
                    ...{ id: "hd3", elType: "widget", widgetType: "slides" },
                    settings: {
                      turn: "yes",
                      turn_every: { size: 4, unit: "s" },
                      height: { size: 260, unit: "px" },
                      slides: [
                        { _id: "a", title: "The first engine", image: { recordId: photo } },
                        { _id: "b", title: "The last train" },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        },
      },
      { id: uuid(9), title: "The Aqueduct", coverPageId: uuid(3), pageIds: [uuid(4)] },
    ],
    versions: Object.fromEntries([1, 2, 3, 4, 8, 9].map((n) => [uuid(n), 0])),
  });
  for (const n of [8, 9]) {
    await page.goto(`/sites/${siteId}/design/exhibits/${uuid(n)}/publish`);
    await page.getByRole("button", { name: "Publish the exhibit" }).click();
    await expect(
      page.getByText("Published. Visitors see the exhibit as it is here."),
    ).toBeVisible();
  }

  for (const [size, width] of WIDTHS) {
    const visitor = await browser.newPage({
      viewport: { width, height: 900 },
      hasTouch: size === "phone",
    });
    const said = collectErrors(visitor);
    await visitor.goto(`${publicSite}${at}`);
    // The list of its pages is in a box.
    await expect(visitor.locator(".exhibit-menu")).toHaveCSS("border-top-width", "1px");

    await visitor.goto(`${publicSite}${at}/boxcar`);
    // Each section in a box, the sources last with Previous and Next above them.
    await expect(visitor.locator(".bpb-boxed")).toHaveCount(3);
    const box = visitor.locator(".bpb-boxed > .bpb-container").first();
    const sources = visitor.locator(".bpb-boxed", { hasText: "Sources for this page" });
    await expect(sources.locator("> .bpb-container")).toHaveCSS("border-top-width", "1px");
    await expect(visitor.locator(".exhibit-pager")).toHaveCount(1);
    const order = await visitor
      .locator(".bpb-boxed, .exhibit-pager")
      .evaluateAll((all) =>
        all.map((e) =>
          e.matches("nav")
            ? "pager"
            : (/bpb-el-(\w+)/.exec(e.getAttribute("class") ?? "")?.[1] ?? ""),
        ),
      );
    expect(order).toEqual(["s1", "s2", "pager", "s3"]);
    const colors = await visitor
      .locator(".exhibit-pager a")
      .last()
      .evaluate((a) => [getComputedStyle(a).color, getComputedStyle(a).backgroundColor]);
    expect(colors[0]).not.toBe(
      await visitor.locator(".exhibit-of a").evaluate((a) => getComputedStyle(a).color),
    );
    await expect(box).toContainText("The invented depot burned");
    await expect(box.getByRole("img", { name: "An invented boxcar" })).toBeVisible();
    expect([size, (await fits(visitor)) <= 0]).toEqual([size, true]);
    await accessible(visitor, `An exhibit's page with a photo in its box (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `box-${size}.png`), fullPage: true });

    // Someone the text names: a link to her record; one that isn't public is only words.
    const named = visitor.getByRole("link", { name: /^Ada Lampwright/ });
    await expect(named).toHaveAttribute("href", new RegExp(`/records/${ada.id}$`));
    await expect(box).toContainText("Hidden Wickham");
    await expect(visitor.getByRole("link", { name: /Hidden Wickham/ })).toHaveCount(0);

    // The header's slides turn by themselves until paused.
    const slides = visitor.getByRole("banner").locator(".bpb-carousel__viewport");
    const moved = () => slides.evaluate((e) => e.scrollLeft);
    await expect.poll(moved, { timeout: 15_000 }).toBeGreaterThan(100);
    await visitor.getByRole("banner").getByRole("button", { name: "Pause" }).click();
    await expect(visitor.getByRole("banner").getByRole("button", { name: "Play" })).toBeVisible();
    await slides.evaluate((e) => {
      e.scrollTo({ left: 0, behavior: "instant" });
    });
    await visitor.waitForTimeout(5000);
    expect(await moved()).toBe(0);
    await visitor.screenshot({ path: join(SHOTS, `slides-${size}.png`) });

    // The photo, full screen and zoomed; closed, the keyboard is back where it was.
    const larger = visitor.getByRole("button", { name: "View larger: An invented boxcar" });
    await visitor.getByRole("img", { name: "An invented boxcar" }).click();
    const overlay = visitor.getByRole("dialog", { name: "Larger picture" });
    await expect(overlay).toBeVisible();
    await overlay.getByRole("button", { name: "Zoom in" }).click();
    await expect(overlay.getByRole("button", { name: "Zoom out" })).toBeEnabled();
    const seen = await overlay.boundingBox();
    expect((seen?.width ?? 0) / width).toBeGreaterThan(0.9);
    // Its story beside it (S-2740): its record's title and words, and its source.
    const story = overlay.locator(".overlay-story");
    await expect(story.getByRole("heading")).toHaveText("Invented boxcar at the depot");
    await expect(story).toContainText("It stood in for the depot");
    await expect(story.getByRole("link")).toHaveAttribute("href", new RegExp(`/records/${photo}$`));
    await expect(story).toContainText("Image 1 of 2");
    await accessible(visitor, `An exhibit's photo full screen (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `larger-${size}.png`) });
    // The page's next photo, the keyboard still on the button; then back by its small picture.
    const next = story.getByRole("button", { name: "Next" });
    await next.click();
    await expect(story.getByRole("heading")).toHaveText("A second look");
    await expect(story).toContainText("Image 2 of 2");
    await expect(next).toBeFocused();
    await visitor.screenshot({ path: join(SHOTS, `larger-next-${size}.png`) });
    await story.getByRole("button", { name: "Show image 1 of 2" }).click();
    await expect(story).toContainText("Image 1 of 2");
    // Seen whole, the arrow keys turn too.
    await overlay.locator(".zoom-view").press("ArrowRight");
    await expect(story).toContainText("Image 2 of 2");
    await overlay.locator(".zoom-view").press("ArrowRight");
    await expect(story).toContainText("Image 1 of 2");
    await visitor.keyboard.press("Escape");
    await expect(overlay).toBeHidden();
    await expect(larger).toBeFocused();
    // And again, from its button.
    await larger.press("Enter");
    await expect(overlay).toBeVisible();
    await overlay.getByRole("button", { name: "Close the larger picture" }).click();
    await expect(overlay).toBeHidden();

    // A link to the record: its card first, then its page in a tab of its own.
    const link = visitor.getByRole("link", { name: /^More about this photograph/ });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toContainText("(opens in a new tab)");
    const card = visitor.locator(".link-card");
    if (size === "phone") await link.tap();
    else await link.hover();
    await expect(card.getByText("Invented boxcar at the depot")).toBeVisible();
    await expect(card.locator("img")).toHaveJSProperty("complete", true);
    await expect
      .poll(() => card.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    const placed = await card.boundingBox();
    expect(placed?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((placed?.x ?? 0) + (placed?.width ?? 0)).toBeLessThanOrEqual(width);
    await accessible(visitor, `A link's card (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `card-${size}.png`) });
    await visitor.keyboard.press("Escape");
    await expect(card).toBeHidden();
    if (size === "desktop") {
      await visitor.mouse.move(5, 5);
      await link.hover();
      await expect(card).toBeVisible();
      // From the link onto the card it stays; off both it goes.
      await card.hover();
      await visitor.waitForTimeout(500);
      await expect(card).toBeVisible();
      await visitor.mouse.move(5, 5);
      await expect(card).toBeHidden();
      await link.focus();
      await expect(card).toBeVisible();
      await expect(link).toHaveAccessibleDescription(/Invented boxcar at the depot/);
      await visitor.keyboard.press("Escape");
      await link.hover();
    } else await link.tap();
    await expect(card).toBeVisible();
    const opened = visitor.waitForEvent("popup");
    await card.getByRole("link", { name: "Open the page" }).click();
    const tab = await opened;
    await expect(tab).toHaveURL(`${publicSite}/records/${photo}`);
    // There, "Seen in" is a tab beside the others.
    await tab.getByRole("heading", { level: 2, name: "Seen in" }).click();
    await expect(tab.locator("#item-panel-seen").getByRole("link")).toHaveText(["Invented fires"]);
    await tab.setViewportSize({ width, height: 900 });
    await accessible(tab, `Seen in, as a tab (${size})`);
    await tab.screenshot({ path: join(SHOTS, `seen-${size}.png`), fullPage: true });
    await tab.close();

    // The Exhibits page: cards, then the list from A to Z, then a search.
    await visitor.goto(`${publicSite}/exhibits`);
    await expect(visitor.locator(".xcards-grid .xcard-name")).toContainText(["Invented fires"]);
    await expect(visitor.locator(".xcards-grid img").first()).toBeVisible();
    expect([size, (await fits(visitor)) <= 0]).toEqual([size, true]);
    await accessible(visitor, `Exhibits as cards (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `exhibits-${size}.png`), fullPage: true });
    await visitor.getByRole("link", { name: "A to Z list" }).click();
    const names = await visitor
      .getByRole("main")
      .getByRole("heading", { level: 2 })
      .allTextContents();
    expect(names.indexOf("The Aqueduct")).toBeLessThan(names.indexOf("Invented fires"));
    await accessible(visitor, `Exhibits as a list (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `list-${size}.png`), fullPage: true });
    await visitor.getByRole("searchbox", { name: "Search the exhibits" }).fill("embers");
    await visitor.keyboard.press("Enter");
    await expect(visitor.getByRole("main").getByRole("heading", { level: 2 })).toHaveText([
      "Invented fires",
    ]);

    // The search is as wide as its page.
    await visitor.goto(`${publicSite}/search`);
    const across = (selector: string) =>
      visitor
        .locator(selector)
        .first()
        .evaluate((e) => {
          const main = document.querySelector("main") ?? e;
          const { paddingLeft, paddingRight } = getComputedStyle(main);
          const room = main.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
          return Math.round(room - e.getBoundingClientRect().width);
        });
    expect([size, await across("main form.site-search")]).toEqual([size, 0]);
    expect([size, await across("main .advanced-search")]).toEqual([size, 0]);
    await visitor.screenshot({ path: join(SHOTS, `search-${size}.png`), fullPage: true });
    expect(said).toEqual([]);
    await visitor.close();
  }

  // Taken off again.
  for (const name of ["Invented fires", "The Aqueduct"]) {
    await page.goto(`/sites/${siteId}/design/exhibits`);
    await page.getByRole("button", { name: `Remove ${name}` }).click();
    await page.getByRole("button", { name: "Take it off" }).click();
    await page
      .getByRole("region", { name: "Coming off the site" })
      .getByRole("button", { name: "Publish the exhibit" })
      .click();
    await expect(page.getByRole("region", { name: "Coming off the site" })).toHaveCount(0);
  }
  // Its records too, so the tests after this one find the lists as they were.
  for (const id of [photo, ada.id, hidden.id]) {
    const at = `/api/records/${id}`;
    const match = async () => {
      const { version, state } = await ask(page, siteId, "GET", at, undefined);
      return { state, "if-match": `"v${String(version)}"` };
    };
    const { state, ...tag } = await match();
    if (state === "published") await ask(page, siteId, "POST", `${at}/withdraw`, {}, tag);
    const question = await ask(page, siteId, "GET", `${at}/deletion`, undefined);
    const files = question.fileCount === 0 ? {} : { files: "delete", seen: question.seen };
    await ask(page, siteId, "DELETE", at, files, { "if-match": (await match())["if-match"] });
  }
  expect(errors).toEqual([]);
});
