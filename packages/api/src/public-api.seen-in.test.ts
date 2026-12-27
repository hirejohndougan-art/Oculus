// "Seen in" on a record's public page (T-207k): the published exhibits that
// use it, by themselves, on this site and the organization's others; never
// one nobody has published, one taken down, or one on a site closed to
// visitors, and never on a record that isn't public. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkPublicReaderConnection } from "@oculus/db";
import { HOSTS, makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { INC, actorOf, makeAs, ok, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
beforeAll(async () => {
  h = await makeExhibitHosts();
}, 120_000);
afterAll(() => h.close());

const root = () => ({ organizationId: h.w.a, actor: actorOf(h.w.root) });
const featured = (recordId: string) => ({
  type: "featured",
  recordId,
  description: "An invented picture",
});
/** What "Seen in" says on a record's page: each exhibit's name, address and site. */
async function seenIn(host: "a1" | "a2", id: string) {
  const { body, statusCode } = await h.get(host, `/records/${id}`);
  expect(statusCode).toBe(200);
  // A tab beside the others (S-2500), left out when there is nothing in it.
  const section = /<details[^>]*id="item-panel-seen"[\s\S]*?<\/details>/.exec(body)?.[0];
  if (section === undefined) return undefined;
  expect(section).toContain('<h2 id="item-heading-seen">Seen in</h2>');
  return [...section.matchAll(/<li>\s*<a href="([^"]*)">([^<]*)<\/a>([\s\S]*?)<\/li>/g)].map(
    ([, href, title, rest = ""]) => [title, href, rest.replaceAll(/<[^>]*>|\s+/g, " ").trim()],
  );
}

describe("Seen in, on a record's page (T-207k)", () => {
  it("lists the published exhibits that use it, and no other", async () => {
    expect(await checkPublicReaderConnection(h.reader)).toEqual([]);
    const { w } = h;
    const lamp = await h.picture(w.a1, "An invented signal lamp");
    expect(await seenIn("a1", lamp.id)).toBeUndefined();

    // On a page of the site's own: that's no exhibit.
    await h.pages(w.a1, [h.page("/lamps", "Our lamps", [featured(lamp.id)])]);
    // In an exhibit nobody has published: not a word of it.
    const hush = await h.exhibit(
      w.a1,
      "Whispering lamps",
      [h.page("/exhibits/hush", "Whispering lamps", [featured(lamp.id)]), h.page("/hush", "Hush")],
      { publish: false },
    );
    expect(await seenIn("a1", lamp.id)).toBeUndefined();
    expect((await h.get("a1", `/records/${lamp.id}`)).body).not.toMatch(/whisper|hush/i);

    // On its second page, twice: listed once, by its main page.
    await h.exhibit(w.a1, "Rails <& lamps>", [
      h.page("/exhibits/rails", "Rails", []),
      h.page("/rails-one", "Rails one", [featured(lamp.id), featured(lamp.id)]),
      h.page("/rails-two", "Rails two", [featured(lamp.id)]),
    ]);
    expect(await seenIn("a1", lamp.id)).toEqual([
      ["Rails &lt;&amp; lamps&gt;", "/exhibits/rails", ""],
    ]);

    ok(await w.service.publishSiteExhibit(root(), w.a1, hush));
    expect((await seenIn("a1", lamp.id))?.map(([title]) => title)).toEqual([
      "Rails &lt;&amp; lamps&gt;",
      "Whispering lamps",
    ]);
    ok(await w.service.unpublishSiteExhibit(root(), w.a1, hush));
    expect((await seenIn("a1", lamp.id))?.map(([title]) => title)).toEqual([
      "Rails &lt;&amp; lamps&gt;",
    ]);
  });

  it("counts an item's scans, and a block shared by several pages", async () => {
    const { w } = h;
    const item = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "An invented quilt",
      templateKey: "t-object",
      fields: { rights: { uri: INC } },
    });
    const scan = async (publish: boolean) => {
      const id = await makeAs(w, w.a, w.a1, {
        kind: "digital_asset",
        mediaType: "image/png",
        represents: item,
        title: `An invented scan ${String(publish)}`,
        templateKey: "t-asset",
        fields: { rights: { uri: INC } },
      });
      if (publish) await publishAs(w, w.a, id);
      return id;
    };
    await publishAs(w, w.a, item);
    const [shown, draft] = [await scan(true), await scan(false)];
    await h.exhibit(w.a1, "Only a draft scan", [
      h.page("/exhibits/draft-scan", "Draft scan", [featured(draft)]),
      h.page("/draft-scan-two", "Draft scan two"),
    ]);
    expect(await seenIn("a1", item)).toBeUndefined();
    const block = {
      id: crypto.randomUUID(),
      name: "Quilt block",
      blocks: [featured(shown)],
    };
    ok(
      await w.service.saveSitePageChanges(root(), w.a1, {
        globals: [block],
        versions: { [block.id]: 0 },
      }),
    );
    ok(await w.service.publishSiteDesign(root(), w.a1));
    await h.exhibit(w.a1, "Quilts", [
      h.page("/exhibits/quilts", "Quilts", [{ type: "global", globalId: block.id }]),
      h.page("/quilts-two", "Quilts two"),
    ]);
    expect(await seenIn("a1", item)).toEqual([["Quilts", "/exhibits/quilts", ""]]);
    expect(await seenIn("a1", shown)).toEqual([["Quilts", "/exhibits/quilts", ""]]);
  });

  it("names an exhibit on another of the organization's sites, while that site is open", async () => {
    const { w } = h;
    const clock = await h.picture(w.a1, "An invented depot clock");
    await h.exhibit(w.a2, "Time in the library", [
      h.page("/exhibits/time", "Time", [featured(clock.id)]),
      h.page("/time-two", "Time two"),
    ]);
    const site = ok(await w.service.listMySites(root())).find((s) => s.siteId === w.a2)?.siteName;
    const there = [["Time in the library", `${HOSTS.a2}/exhibits/time`, `On ${site ?? ""}`]];
    expect(await seenIn("a1", clock.id)).toEqual(there);
    for (const access of ["restricted", "password"] as const) {
      await h.access(w.a2, access);
      expect(await seenIn("a1", clock.id)).toBeUndefined();
      expect((await h.get("a1", `/records/${clock.id}`)).body).not.toContain("Time in");
    }
    await h.access(w.a2, "open");
    expect(await seenIn("a1", clock.id)).toEqual(there);
    // On the exhibit's own site the record has no page, so nothing is told there.
    expect((await h.get("a2", `/records/${clock.id}`)).statusCode).toBe(404);
  });

  it("can be moved, renamed and left out where the site arranges its item pages", async () => {
    const { w } = h;
    const bell = await h.picture(w.a1, "An invented bell");
    await h.exhibit(w.a1, "Bells", [
      h.page("/exhibits/bells", "Bells", [featured(bell.id)]),
      h.page("/bells-two", "Bells two"),
    ]);
    const { PAGE_PARTS } = await import("@oculus/core/page-part-list");
    const arrange = async (seen: object) => {
      const now = ok(await w.service.readSiteDesignDraft(root(), w.a1)).headerFooter;
      ok(
        await w.service.saveSiteHeaderFooterDraft(
          root(),
          w.a1,
          {
            header: { blocks: [] },
            footer: { blocks: [] },
            pageParts: {
              item: PAGE_PARTS.item.map(({ key }) =>
                key === "seen" ? { part: key, ...seen } : { part: key },
              ),
            },
          },
          { expectedVersion: now?.version ?? 0 },
        ),
      );
      ok(await w.service.publishSiteDesign(root(), w.a1));
      return (await h.get("a1", `/records/${bell.id}`)).body;
    };
    const renamed = await arrange({ words: "In our exhibits" });
    expect(renamed).toContain('<h2 id="item-heading-seen">In our exhibits</h2>');
    expect(await arrange({ off: true })).not.toMatch(/item-seen|item-panel-seen/);
  });
});
