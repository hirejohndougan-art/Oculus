// Runs after the others: it publishes the whole design, drafts of theirs included.
// A lesson for teachers (T-209d) in a real browser against a throwaway
// database: a page is made a lesson in Design › Pages, published, found on
// the Lessons page by its grade, read and printed, at desktop and phone
// width. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, seed, signInRoot } from "./helpers";

const LESSON = "3f4e5d6c-7a8b-4c9d-8e1f-2a3b4c5d6e7f";

test("a page is made a lesson, published, found by its grade and printed", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  const { siteName } = seed();
  const siteId = await page.evaluate(async (name) => {
    const me = (await (await fetch("/api/me")).json()) as {
      sites: { siteId: string; siteName: string }[];
    };
    return me.sites.find((s) => s.siteName === name)?.siteId ?? "";
  }, siteName);
  expect(siteId).toMatch(/^[0-9a-f-]{36}$/);
  const origin = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const shots = join("test-results", "lessons");
  mkdirSync(shots, { recursive: true });
  const fits = async (p: typeof page) => {
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  };
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      {
        id: LESSON,
        title: "Trains on the bayou",
        address: "/trains-lesson",
        blocks: [],
        blueprint: { v: 1, elements: [] },
      },
    ],
    versions: { [LESSON]: 0 },
  });

  await page.goto(`/sites/${siteId}/design/pages`);
  // Found by its name: a long list shows a screenful at a time.
  await page.getByRole("textbox", { name: "Find a page" }).fill("Trains on the bayou");
  const row = page.getByRole("group", { name: "Page: Trains on the bayou" });
  await row.getByRole("button", { name: /^More for/ }).click();
  await row.getByRole("button", { name: "Name, address and settings" }).click();
  await page.getByText("This page is a lesson for a class").click();
  await page.getByRole("textbox", { name: /^Subject/ }).fill("History");
  await page.getByRole("textbox", { name: /Time needed/ }).fill("Two 45-minute classes");
  await page.getByRole("textbox", { name: /Goals/ }).fill("Read an old photograph\nAsk a question");
  await page.getByRole("button", { name: "Add an activity" }).click();
  const first = page.getByRole("group", { name: "Activity 1" });
  await first.getByRole("textbox", { name: /What it is called/ }).fill("Look closely");
  await first.getByRole("textbox", { name: /What the class does/ }).fill("In pairs.");
  await accessible(page, "A lesson's fields");
  await page.screenshot({ path: join(shots, "fields.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  await accessible(page, "A lesson's fields on a phone");
  await page.screenshot({ path: join(shots, "fields-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Save pages" }).click();
  await expect(page.getByText("Pages saved in the draft. Publish to show them.")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const anyway = page.getByRole("button", { name: "Publish anyway" });
  const done = page.getByText("Published. The public site shows", { exact: false });
  await expect(anyway.or(done)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible();

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const visitor = await context.newPage();
  for (const [size, width, height] of [
    ["", 1280, 900],
    ["-phone", 390, 844],
  ] as const) {
    await visitor.setViewportSize({ width, height });
    await visitor.goto(`${origin}/lessons`);
    await visitor.getByLabel("Grades").selectOption({ label: "Grade 4" });
    await visitor.getByLabel("Subject").selectOption("History");
    await visitor.getByRole("button", { name: "Show lessons" }).click();
    await expect(visitor).toHaveURL(/\/lessons\?grade=4&subject=History$/);
    await expect(
      visitor.getByText("Grades 3 to 5 · History · Two 45-minute classes"),
    ).toBeVisible();
    await fits(visitor);
    await visitor.screenshot({ path: join(shots, `list${size}.png`), fullPage: true });
    await visitor.getByRole("link", { name: "Trains on the bayou" }).click();
    await expect(visitor.getByRole("heading", { level: 3, name: "Look closely" })).toBeVisible();
    await fits(visitor);
    await accessible(visitor, `A lesson${size}`);
    await visitor.screenshot({ path: join(shots, `lesson${size}.png`), fullPage: true });
  }
  await visitor.getByRole("link", { name: "Printable version" }).click();
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Trains on the bayou");
  await expect(visitor.getByRole("banner")).toBeHidden();
  await expect(visitor.getByRole("contentinfo")).toBeHidden();
  await visitor.screenshot({ path: join(shots, "print.png"), fullPage: true });
  await context.close();
  expect(errors).toEqual([]);
});
