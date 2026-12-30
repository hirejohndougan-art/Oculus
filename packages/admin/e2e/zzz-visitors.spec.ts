// What visitors sent about items, in Messages (S-3360), in a real browser: the
// tabs, one opened and answered by email, one held as Junk taken out, on a
// desktop and a phone. Pictures go to test-results/visitors/.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openDatabase, sql } from "@oculus/db";
import { accessible, collectErrors, seed, signInRoot } from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "visitors");
const picture = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

async function visitorsWrote(): Promise<void> {
  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    await db.execute(sql`
      INSERT INTO public.item_messages (organization_id, id, site_id, record_id, kind, urgent,
        sender_name, sender_email, sender_phone, message, how_known, junk, junk_at)
      SELECT r.organization_id, gen_random_uuid(), r.site_id, r.id, m.kind, m.kind = 'privacy',
        m.name, m.email, m.phone, m.words, m.how, m.junk,
        CASE WHEN m.junk IS NOT NULL THEN now() END
      FROM (SELECT r.* FROM public.records r JOIN public.sites s ON s.id = r.site_id
            WHERE s.name = ${seed().siteName} AND r.title = ${seed().recordTitle} LIMIT 1) r,
        (VALUES
          ('know_more', 'Vera Visitor', 'vera@example.org', '555-0170',
           'The man by the engine is my grandfather. He worked for the railroad until 1948.',
           'From my family’s album', NULL),
          ('privacy', 'Paul Private', 'paul@example.org', NULL,
           'That is my house and I would like the photo taken down.', NULL, NULL),
          ('know_more', 'Web Rank Team', 'offers@example.net', NULL,
           'We can put your website on page one. See www.example.net', NULL, 'link')
        ) AS m(kind, name, email, phone, words, how, junk)`);
  } finally {
    await db.close();
  }
}

test("visitors' messages are read, answered and sorted in Messages", async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await visitorsWrote();
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInRoot(page);
  await page.goto("/messages");
  await page.getByRole("link", { name: /^Visitors \(\d+\)/ }).click();
  await expect(page.getByText(/^Urgent: /)).toBeVisible();
  await accessible(page, "visitors' messages");
  await page.getByRole("link", { name: /Vera Visitor/ }).click();
  await expect(page.getByText("The man by the engine is my grandfather.")).toBeVisible();
  await picture(page, "open");
  await page.getByLabel("Write back to Vera Visitor").fill("Thank you. What was his name?");
  await page.getByRole("button", { name: "Send by email" }).click();
  await expect(page.getByText("Your reply is on its way to vera@example.org.")).toBeVisible();
  await expect(page.getByText("Thank you. What was his name?").first()).toBeVisible();
  await accessible(page, "an answered message");
  await picture(page, "answered");
  await page.getByRole("link", { name: /Paul Private/ }).click();
  await expect(page.getByText("Urgent: Privacy or takedown request")).toBeVisible();
  await picture(page, "urgent");
  await page.getByRole("button", { name: "Ask a coworker" }).click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(/taken down/);

  await page.goto("/messages/junk");
  await page.getByRole("link", { name: /Web Rank Team/ }).click();
  await expect(page.getByText(/never confirmed their email/)).toBeVisible();
  await accessible(page, "Junk");
  await picture(page, "junk");
  await page.setViewportSize({ width: 360, height: 760 });
  for (const [name, path] of [
    ["phone-junk", new URL(page.url()).pathname],
    ["phone-list", "/messages/visitors"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "Whose messages" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await measure(page), path).toEqual([]);
    await picture(page, name);
  }
  await page.getByRole("link", { name: /Vera Visitor/ }).click();
  await expect(page.getByText("The man by the engine is my grandfather.")).toBeVisible();
  expect(await measure(page)).toEqual([]);
  await picture(page, "phone-open");
  expect(errors).toEqual([]);
});
