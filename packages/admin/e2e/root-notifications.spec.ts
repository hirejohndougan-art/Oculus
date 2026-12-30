// The notification bell and its page (T-202, D-820) in a real browser, as a
// system manager with invented work waiting: desktop and a 360 px phone, in
// a light and a dark browser. The panel and the page fit, every control is a
// full tap target, Alfa's rules pass, and one snoozed, cleared or undone
// does what it says. Pictures go to test-results/notifications/.
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { RecordId } from "@oculus/core";
import { openDatabase, sql, type Database } from "@oculus/db";
import { createService } from "@oculus/service";
import { accessible, collectErrors, seed, signInRoot } from "./helpers";

const SHOTS = join("test-results", "notifications");

/** Invented work for the system manager: some to review, some late, some done, one urgent. */
async function giveWork(db: Database): Promise<void> {
  const service = createService(db);
  const [who] = await db.rows<{ org: string; site: string; root: string; editor: string }>(sql`
    SELECT s.organization_id::text AS org, s.id::text AS site,
           (SELECT id::text FROM public.users WHERE email = ${seed().rootEmail}) AS root,
           (SELECT id::text FROM public.users WHERE email = ${seed().editorEmail}) AS editor
    FROM public.sites s WHERE s.name = ${seed().siteName}`);
  if (who === undefined) throw new Error("no seed site");
  const must = <T>(result: { ok: true; value: T } | { ok: false; issues: unknown }): T => {
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    return result.value;
  };
  const as = (user: string) =>
    ({ organizationId: who.org, actor: `user:${user}`, siteId: who.site }) as never;
  const make = async (title: string) =>
    must(
      await service.createRecord(as(who.root), {
        kind: "object",
        title,
        templateKey: "object",
        fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
      }),
    ).record.id;
  const send = async (id: RecordId) =>
    must(await service.submitForReview(as(who.root), id, { expectedVersion: 1 }));
  for (const title of ["Invented parade banner", "Invented rail pass"])
    await send(await make(title));
  const quilt = await make("Invented friendship quilt");
  await send(quilt);
  must(await service.returnToDraft(as(who.editor), quilt, { expectedVersion: 2 }));
  for (let i = 0; i < 3; i += 1) {
    await db.execute(sql`
      INSERT INTO public.public_submissions (id, organization_id, site_id, page_id, kind, answers)
      VALUES (${randomUUID()}::uuid, ${who.org}::uuid, ${who.site}::uuid, ${randomUUID()}::uuid,
              'contact', ${JSON.stringify({ name: "Invented Visitor", message: "Hello" })}::jsonb)`);
  }
  must(
    await service.savePolicy(
      as(who.root),
      null,
      {
        kind: "insurance",
        insurer: "Invented Mutual",
        policyNumber: "FA-0001",
        beginsOn: "2026-01-01",
        endsOn: new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10),
        cover: { amount: "250000", currency: "USD" },
        recordIds: [quilt],
      },
      { expectedVersion: 0 },
    ),
  );
  must(await service.noteImport(as(who.root), { what: "ead", ok: true, made: 42 }));
  await db.execute(sql`
    INSERT INTO public.backup_runs (id, kind, started_at, finished_at, outcome, error_code)
    VALUES (${randomUUID()}::uuid, 'database', now(), now(), 'failed', 'dump_failed')`);
  // Another test may have counted a moment ago: a count is kept five minutes.
  await db.execute(sql`DELETE FROM public.notification_people`);
}

/** A good backup, so no later test meets it. */
async function fixBackup(db: Database): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.backup_runs (id, kind, started_at, finished_at, outcome, file_name,
      byte_count)
    VALUES (${randomUUID()}::uuid, 'database', now(), now(), 'ok',
            'oculus-database-20261223T000000Z-0e2e0202.oculus-backup', 10)`);
}

/** Nothing wider than the window, and every control in `scope` at least 44 px high. */
async function fits(page: Page, scope: string): Promise<void> {
  const found = await page.evaluate((selector) => {
    const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const small = [...document.querySelectorAll(`${selector} :is(button, select, input)`)]
      .map((e) => ({ e, box: (e.closest("label") ?? e).getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height < 43.5)
      .map(({ e, box }) => `${e.outerHTML.slice(0, 80)} ${String(box.height)}`);
    return { wide, small };
  }, scope);
  expect(found).toEqual({ wide: 0, small: [] });
}

// People look at these pictures.
test.use({ deviceScaleFactor: 2 });

test("the bell, its panel and its page, on a desktop and a phone, light and dark", async ({
  page,
}) => {
  test.setTimeout(180_000);
  mkdirSync(SHOTS, { recursive: true });
  const db = openDatabase(seed().databaseUrl, { max: 2 });
  try {
    await giveWork(db);
    const errors = collectErrors(page);
    await signInRoot(page);
    const bell = page.getByRole("button", { name: /^Notifications/ });
    const panel = page.getByRole("dialog", { name: "Notifications" });
    // The urgent one is said by the bell, and pulses; nothing lies over the page (S-3400).
    const pulse = page.getByTestId("bell-pulse");
    await expect(bell).toHaveAccessibleName(/, 1 urgent$/);
    await expect(pulse).toHaveAttribute("data-urgent", "true");
    await expect(pulse).toHaveCSS("animation-iteration-count", "3");
    await page.screenshot({ path: join(SHOTS, "bell-pulsing.png") });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(pulse).toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: null });

    for (const [name, width, height] of [
      ["desktop", 1280, 860],
      ["phone", 360, 740],
    ] as const) {
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height });
        await page.goto("/");
        await expect(bell).toHaveAccessibleName(/, \d+ unread, 1 urgent$/);
        await bell.click();
        await expect(panel.getByRole("link", { name: /3 new messages/ })).toBeVisible();
        const box = await panel.boundingBox();
        expect(box?.x).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(height);
        await page.screenshot({ path: join(SHOTS, `panel-${name}-${colorScheme}.png`) });
        await fits(page, "[role=dialog]");
        // Checked before it is scrolled: Alfa counts rows scrolled out of the
        // panel as lying over the bell. The snooze choices are checked on the page.
        if (colorScheme === "light") await accessible(page, `the bell's panel, ${name}`);
        await panel.getByRole("button", { name: /^Snooze: .*insurance/ }).click();
        await expect(panel.getByRole("button", { name: /^Tomorrow/ })).toBeVisible();
        await expect(panel.getByLabel("Pick a date")).toBeInViewport();
        await page.screenshot({ path: join(SHOTS, `snooze-${name}-${colorScheme}.png`) });
        await fits(page, "[role=dialog]");
        await page.keyboard.press("Escape");
        if (await panel.isVisible()) await page.keyboard.press("Escape");
        await expect(panel).toHaveCount(0);
        await expect(bell).toBeFocused();

        await page.goto("/notifications");
        await expect(page.getByRole("link", { name: /42 records made/ })).toBeVisible();
        await page.screenshot({
          path: join(SHOTS, `page-${name}-${colorScheme}.png`),
          fullPage: true,
        });
        await fits(page, "main");
        await page.getByRole("button", { name: /^Snooze: .*insurance/ }).click();
        await expect(page.getByLabel("Pick a date")).toBeInViewport();
        await fits(page, "main");
        if (colorScheme === "light") await accessible(page, `Notifications, ${name}`);
      }
    }

    // Dismiss one, put it back, snooze the urgent one: the bell says no more of it.
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto("/");
    await bell.click();
    await panel.getByRole("button", { name: /^Dismiss: .*42 records/ }).click();
    await expect(panel.getByRole("link", { name: /42 records/ })).toHaveCount(0);
    await panel.getByRole("button", { name: "Undo" }).click();
    await expect(panel.getByRole("link", { name: /42 records/ })).toBeVisible();
    await panel.getByRole("button", { name: /^Snooze: .*backup failed/ }).click();
    await panel.getByRole("button", { name: /^Tomorrow/ }).click();
    await expect(panel.getByRole("link", { name: /backup failed/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(bell).toHaveAccessibleName(/unread$/);
    await page.goto("/notifications");
    await page.getByLabel("Show", { exact: true }).selectOption("Snoozed");
    await expect(page.getByRole("link", { name: /backup failed/ })).toBeVisible();
    // Brought back, ticked and dismissed, urgent as it is (S-3400).
    await page.getByRole("button", { name: /^Bring back: .*backup failed/ }).click();
    await expect(bell).toHaveAccessibleName(/, 1 urgent$/);
    await page.getByLabel("Show", { exact: true }).selectOption("In the bell now");
    await page.getByRole("checkbox", { name: /^Select: .*backup failed/ }).check();
    await expect(page.getByText(/^Dismissing an urgent one doesn't fix it/)).toBeVisible();
    await page.screenshot({ path: join(SHOTS, "dismissing-urgent.png"), fullPage: true });
    await page.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(page.getByText("Dismissed.", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /backup failed/ })).toHaveCount(0);
    await expect(bell).toHaveAccessibleName(/unread$/);
    expect(errors).toEqual([]);
  } finally {
    await fixBackup(db);
    await db.close();
  }
});
