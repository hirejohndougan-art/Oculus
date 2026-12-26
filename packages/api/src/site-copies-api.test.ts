// The routes and the connector's tool that copy a page or an exhibit
// (T-207n). What is in a copy is the service's test. Everything is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeCareWorld, type CareWorld } from "./care.fixtures.js";
import { ASSISTANT_TOOLS } from "./assistant-tools.js";
import { ok } from "./staff-api.fixtures.js";

let c: CareWorld;
beforeAll(async () => {
  c = await makeCareWorld();
}, 120_000);
afterAll(() => c.close());

describe("copying through the staff API and the connector (T-207n)", () => {
  it("copies a page and an exhibit for those who may change the design", async () => {
    const { w } = c;
    const root = { organizationId: w.a, actor: `user:${w.root}` };
    const page = (address: string, title: string) => ({
      id: randomUUID() as string,
      title,
      address,
      blocks: [],
    });
    const [main, room, visit] = [page("/exhibits/x", "X"), page("/room", "Room"), page("/v", "V")];
    const exhibit = {
      id: randomUUID() as string,
      title: "X",
      coverPageId: main.id,
      pageIds: [room.id],
    };
    const parts = [main, room, visit, exhibit];
    ok(
      await w.service.saveSitePageChanges(root, w.a1, {
        pages: [main, room, visit],
        exhibits: [exhibit],
        versions: Object.fromEntries(parts.map((p) => [p.id, 0])),
      }),
    );
    const site = `/api/sites/${w.a1}`;
    const made = await c.call("POST", `${site}/pages/${visit.id}/copy`, "manager", { title: "W" });
    expect([made.status, made.json]).toMatchObject([
      201,
      { copy: { title: "W", address: "/v-copy", pages: 1 } },
    ]);
    const whole = await c.call("POST", `${site}/exhibits/${exhibit.id}/copy`, "manager", {});
    expect([whole.status, whole.json]).toMatchObject([
      201,
      { copy: { title: "Copy of X", address: "/exhibits/x-copy", pages: 2 } },
    ]);
    for (const who of ["cataloger", "other", "stranger"] as const)
      expect((await c.call("POST", `${site}/pages/${visit.id}/copy`, who, {})).status).toBe(404);
    expect((await c.call("POST", `${site}/pages/${randomUUID()}/copy`, "root", {})).status).toBe(
      404,
    );
    const extra = await c.call("POST", `${site}/pages/${visit.id}/copy`, "root", { address: "/w" });
    expect(extra.status).toBe(422);

    const tool = ASSISTANT_TOOLS.find((t) => t.name === "copy_site_page");
    expect(tool?.kind).toBe("change");
    const run = async (input: object) => tool?.run(w.service, root, input as never);
    expect(await run({ siteId: w.a1, exhibitId: exhibit.id })).toMatchObject({
      ok: true,
      value: { address: "/exhibits/x-copy-2" },
    });
    expect(await run({ siteId: w.a1, pageId: visit.id, title: "Again" })).toMatchObject({
      ok: true,
      value: { title: "Again", address: "/v-copy-2" },
    });
    for (const wrong of [{}, { pageId: visit.id, exhibitId: exhibit.id }])
      expect(await run({ siteId: w.a1, ...wrong })).toMatchObject({ ok: false });
  });
});
