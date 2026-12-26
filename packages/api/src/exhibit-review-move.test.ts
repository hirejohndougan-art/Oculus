// An exhibit's review when an update puts its draft in the page builder's
// format (S-1100): that alone doesn't mark it "changed since", and a change
// a person made after sending it always does, just before the update, while
// it runs or just after. Everything is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import { lockSitePages } from "@oculus/db/on-demand";
import { moveSitesToBlueprint } from "@oculus/service/blueprint-move";
import { makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { actorOf, ok } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
beforeAll(async () => {
  h = await makeExhibitHosts();
}, 120_000);
afterAll(() => h.close());

const as = (user: UserId) => ({ organizationId: h.w.a, actor: actorOf(user) });
const text = (words: string) => [{ type: "text", paragraphs: [words] }];
const read = async (id: string) => ok(await h.w.service.readSiteExhibit(as(h.w.root), h.w.a1, id));
const send = async (id: string) =>
  ok(
    await h.w.service.sendSiteExhibitForReview(as(h.w.root), h.w.a1, id, {
      expectedDraft: (await read(id)).tag,
      note: "Ready, I think.",
    }),
  );
/** An exhibit in the older format, never published and sent for review. */
const sent = async (name: string) => {
  const at = `/exhibits/${name.toLowerCase()}`;
  const id = await h.exhibit(
    h.w.a1,
    name,
    [
      h.page(at, name, text(`About ${name}.`)),
      h.page(`${at}/one`, `${name} one`, text("First words.")),
    ],
    { publish: false },
  );
  await send(id);
  return id;
};
/** A live page in the older format, which is what has a site moved. */
const older = async () => {
  const name = `older-${randomUUID().slice(0, 8)}`;
  await h.pages(h.w.a1, [h.page(`/${name}`, name, text("As it was."))]);
};
/** Someone changes the exhibit's first page. */
const change = async (id: string, words: string) => {
  const pageId = (await read(id)).exhibit.pageIds[0] ?? "";
  const part = ok(await h.w.service.readSitePage(as(h.w.root), h.w.a1, pageId));
  const { title, address } = part.document as { title: string; address: string };
  ok(
    await h.w.service.saveSitePageChanges(as(h.w.root), h.w.a1, {
      pages: [{ id: pageId, title, address, blocks: text(words) }],
      versions: { [pageId]: part.version },
    }),
  );
};
const move = async () => {
  const problems: unknown[] = [];
  expect(await moveSitesToBlueprint(h.w.db, (e) => problems.push(e))).toBeGreaterThan(0);
  expect(problems).toEqual([]);
};

describe("an exhibit's review, when an update changes only its draft's format (S-1100)", () => {
  it("isn't marked changed since, whether sent or sent back, and says all else as before", async () => {
    const waiting = await sent("Trawlers");
    const returned = await sent("Capstans");
    ok(
      await h.w.service.returnSiteExhibit(as(h.w.root), h.w.a1, returned, {
        expectedDraft: (await read(returned)).tag,
        note: "Say who built them.",
      }),
    );
    await older();
    const before = [await read(waiting), await read(returned)];
    expect(before.map((e) => e.review?.changedSince)).toEqual([false, false]);
    await move();
    const after = [await read(waiting), await read(returned)];
    // The move did change what the tag is made of.
    expect(after[0]?.tag).not.toBe(before[0]?.tag);
    expect(after[1]?.tag).not.toBe(before[1]?.tag);
    // Who, when and the note stand, and nothing changed since.
    expect(after.map((e) => e.review)).toEqual(before.map((e) => e.review));
    // A second update has nothing to add.
    await older();
    await move();
    expect((await read(waiting)).review).toEqual(before[0]?.review);
  });

  it("is marked when a person changed it just before the update", async () => {
    const id = await sent("Jetties");
    const untouched = await sent("Moorings");
    await older();
    await change(id, "Changed just before.");
    await move();
    expect((await read(id)).review).toMatchObject({ state: "sent", changedSince: true });
    expect((await read(untouched)).review?.changedSince).toBe(false);
    // Still so after another, and until it is sent again.
    await older();
    await move();
    expect((await read(id)).review?.changedSince).toBe(true);
    expect((await send(id)).review?.changedSince).toBe(false);
  });

  it("is marked when a person changes it just after the update", async () => {
    const id = await sent("Slipways");
    await older();
    await move();
    expect((await read(id)).review?.changedSince).toBe(false);
    await change(id, "Changed just after.");
    expect((await read(id)).review).toMatchObject({ state: "sent", changedSince: true });
  });

  it("is marked when a person's change is saved as the update waits its turn", async () => {
    const id = await sent("Drydocks");
    await older();
    let moving: Promise<void> | undefined;
    const pageId = (await read(id)).exhibit.pageIds[0] ?? "";
    await h.w.db.transaction(async (tx) => {
      // As a save does: it holds the site's pages until it is done.
      await lockSitePages(tx, h.w.a, h.w.a1);
      await tx.execute(sql`
        UPDATE public.site_page_parts SET version = version + 1
        WHERE site_id = ${h.w.a1}::uuid AND id = ${pageId}::uuid`);
      moving = move();
      await expect
        .poll(
          async () =>
            (
              await h.w.db.rows(sql`
              SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`)
            ).length,
        )
        .toBeGreaterThan(0);
    });
    await moving;
    expect((await read(id)).review?.changedSince).toBe(true);
  });
});
