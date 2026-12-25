// The pages of a person, a place, a collection and a recording (T-204i), and
// a panel opened at the side (T-204d), in a real browser against a throwaway
// database, at desktop and phone width, with Siteimprove Alfa's rules: each
// says its own facts first and has its own tabs, and nothing makes the page
// wider than the phone. Every value is invented. Last by its name: the records it
// adds would push the other tests' off the first page of the list.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, seed, signInRoot } from "./helpers";

const SHOTS = join("test-results", "record-kinds");
const field = (key: string, label: string, kind = "text", extra: object = {}) => ({
  key,
  label,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

/** A second of silence as a WAV, made here. */
function silence(): Buffer {
  const data = Buffer.alloc(8000, 128);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(8000, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

async function look(page: Page, name: string): Promise<void> {
  for (const [size, width, height] of [
    ["desktop", 1280, 900],
    ["phone", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await accessible(page, `${name}, ${size}`);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${name} fits a ${size}`,
    ).toBe(true);
    await page.screenshot({ path: join(SHOTS, `${name}-${size}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("each kind of record says its own facts first, and a panel opens at the side", async ({
  page,
}) => {
  test.setTimeout(240_000);
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await signInRoot(page);
  // Another test may have made a second site: then it asks which one first.
  const { siteName } = seed();
  // Either way it leads to the site's home (T-204f).
  const home = page.getByRole("heading", { level: 1, name: "What needs you today" });
  const choose = page.getByRole("main").getByRole("button", { name: siteName });
  await expect(home.or(choose).first()).toBeVisible();
  if (!(await home.isVisible())) await choose.click();
  await expect(home).toBeVisible();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";

  const template = async (key: string, kind: string, fields: object[]) => {
    await ask(
      page,
      siteId,
      "PUT",
      `/api/templates/${key}`,
      { template: { key, label: `Kinds ${kind}`, appliesTo: [kind], fields } },
      { "if-none-match": "*" },
    );
  };
  await template("kinds_agent", "agent", [
    field("dates_of_existence", "Dates of existence", "date"),
    field("spouses", "Spouses", "record_link", { repeatable: true, recordKinds: ["agent"] }),
    field("description_status", "Status"),
  ]);
  await template("kinds_place", "place", [
    field("address", "Street address"),
    field("description", "Description", "long_text"),
  ]);
  await template("kinds_unit", "archival_unit", [
    field("date", "Date"),
    field("creators", "Creators", "record_link", { repeatable: true, recordKinds: ["agent"] }),
    field("places", "Places", "place", { repeatable: true }),
  ]);
  await template("kinds_sound", "digital_asset", [field("caption", "Caption")]);
  const make = async (record: object) => {
    const made = await ask(page, siteId, "POST", "/api/records", { record });
    return { id: (made.record as { id: string }).id, version: made.version as number };
  };
  const mary = await make({
    kind: "agent",
    agentType: "person",
    title: "Marsh, Mary, 1870-1940",
    templateKey: "kinds_agent",
    fields: {},
  });
  const ada = await make({
    kind: "agent",
    agentType: "person",
    title: "Marsh, Ada, 1866-1934",
    templateKey: "kinds_agent",
    fields: {
      dates_of_existence: "1866/1934",
      spouses: [{ recordId: mary.id, label: "Marsh, Mary" }],
    },
  });
  const depot = await make({
    kind: "place",
    title: "Invented depot (Invented, Tex.)",
    templateKey: "kinds_place",
    coordinates: { lat: 29.46, lng: -95.05 },
    fields: { address: "218 Invented Road", description: "An invented depot, built in 1902." },
  });
  const railroad = await make({
    kind: "archival_unit",
    level: "collection",
    title: "Invented railroad papers",
    templateKey: "kinds_unit",
    fields: {
      date: "1859 to 2016",
      creators: [{ recordId: ada.id, label: "Marsh, Ada" }],
      places: [{ recordId: depot.id, label: "Invented depot" }],
    },
  });
  await make({
    kind: "archival_unit",
    level: "file",
    parentId: railroad.id,
    title: "Invented letters",
    templateKey: "kinds_unit",
    fields: {},
  });
  const talk = await make({
    kind: "digital_asset",
    mediaType: "audio/wav",
    title: "An invented interview",
    templateKey: "kinds_sound",
    fields: {},
  });
  await ask(page, siteId, "POST", `/api/records/${talk.id}/files`, silence().toString("base64"), {
    "if-match": `"v${String(talk.version)}"`,
    "x-oculus-file-name": "interview.wav",
    "x-oculus-file-type": "audio/wav",
  });

  const facts = page.getByRole("list", { name: "Key facts" });
  const visit = async (id: string, title: string) => {
    await page.goto(`/sites/${siteId}/records/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(facts).toBeVisible();
  };

  await visit(ada.id, "Marsh, Ada, 1866-1934");
  await expect(facts.getByRole("link", { name: /^Named on\s*1 record$/ })).toBeVisible();
  await look(page, "person");
  await facts.getByRole("link", { name: /^Related people/ }).press("Enter");
  await expect(page.getByRole("link", { name: "Marsh, Mary, 1870-1940" })).toBeVisible();
  await page.getByRole("tab", { name: "Records that use it" }).click();
  await expect(page.getByRole("link", { name: "Invented railroad papers" })).toBeVisible();
  await look(page, "person-uses");
  await page.getByRole("tab", { name: "Donor and contact" }).click();
  await expect(page.getByRole("form", { name: "Contact details" })).toBeVisible();
  await look(page, "person-contact");

  await visit(depot.id, "Invented depot (Invented, Tex.)");
  await expect(facts.getByRole("link", { name: /218 Invented Road/ })).toBeVisible();
  await expect(facts.getByRole("link", { name: /29\.46, -95\.05/ })).toBeVisible();
  await look(page, "place");

  await visit(railroad.id, "Invented railroad papers");
  await look(page, "collection");
  await facts.getByRole("link", { name: /^Holds/ }).press("Enter");
  await expect(page.getByRole("row", { name: /Invented letters/ })).toBeVisible();
  await look(page, "collection-parts");
  await page.getByRole("tab", { name: "Finding aid" }).click();
  await expect(page.getByRole("link", { name: /printable PDF/i })).toBeVisible();

  // A panel at the side: over the page, all of it on a phone, shut with Escape.
  await page.getByRole("tab", { name: "Storage and care" }).click();
  const open = page.getByRole("button", { name: /^Open / }).first();
  await open.press("Enter");
  const side = page.getByRole("dialog");
  await expect(side).toBeVisible();
  const box = await side.boundingBox();
  expect(Math.round((box?.x ?? 0) + (box?.width ?? 0))).toBe(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
  expect(box?.y).toBe(0);
  expect(box?.height).toBe(900);
  await accessible(page, "a panel at the side, desktop");
  await page.screenshot({ path: join(SHOTS, "side-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await accessible(page, "a panel at the side, phone");
  expect((await side.boundingBox())?.width).toBe(390);
  await page.screenshot({ path: join(SHOTS, "side-phone.png") });
  for (let n = 0; n < 40; n++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => document.activeElement?.closest("[role=dialog]") != null),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(side).toBeHidden();
  await expect(open).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 900 });

  await visit(talk.id, "An invented interview");
  const top = page.getByRole("region", { name: "The recording" });
  await expect(top).toBeVisible();
  await look(page, "recording");
  await top.getByRole("link", { name: "Captions and transcript" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Playing interview.wav" })).toBeVisible();
  expect(errors).toEqual([]);
});
