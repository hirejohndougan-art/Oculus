// Saved copies of public pages (S-1004, D-983) beside the exhibits built
// after them: a published exhibit's pages may be saved; its touch screen
// (T-207q), an unpublished one's preview link (T-207l) and anything of an
// exhibit taken down never. Everything is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { actorOf, atLocalHour, ok } from "./staff-api.fixtures.js";
import { PAGE_COPY_HEADER } from "./static-cache.js";

let h: ExhibitHosts;
let web = "";
let open = "";
let hidden = "";

const root = () => ({ organizationId: h.w.a, actor: actorOf(h.w.root) });
/** Whether the front may save the page there, which must answer as told. */
async function savable(url: string, status = 200): Promise<boolean> {
  const page = await h.get("a1", url);
  expect([url, page.statusCode]).toEqual([url, status]);
  return page.headers[PAGE_COPY_HEADER] !== undefined;
}

beforeAll(async () => {
  web = mkdtempSync(join(tmpdir(), "oculus-s1004-exhibits-"));
  h = await makeExhibitHosts(web);
  await atLocalHour(h.w.db, h.w.a, 9);
  open = await h.exhibit(h.w.a1, "Open railroads", [
    h.page("/exhibits/open", "Open railroads", [{ type: "random", count: 2 }]),
    h.page("/exhibits/open/depot", "The depot"),
    h.page("/exhibits/open/ask", "Ask us", [{ type: "form", kind: "contact" }]),
  ]);
  hidden = await h.exhibit(
    h.w.a1,
    "Hidden railroads",
    [h.page("/exhibits/hidden", "Hidden railroads"), h.page("/exhibits/hidden/one", "One")],
    { publish: false },
  );
}, 120_000);
afterAll(async () => {
  await h.close();
  rmSync(web, { recursive: true, force: true });
});

describe("saved copies and exhibits (S-1004)", () => {
  it("may save a published exhibit's pages, but not one with a form", async () => {
    expect(await savable("/exhibits")).toBe(true);
    expect(await savable("/exhibits/open")).toBe(true);
    expect(await savable("/exhibits/open/depot")).toBe(true);
    expect(await savable("/exhibits/open/ask")).toBe(false);
  });

  it("never saves its touch screen", async () => {
    expect(await savable("/exhibits/open/touch")).toBe(false);
    expect(await savable("/exhibits/open/touch/depot")).toBe(false);
  });

  it("never saves an unpublished one's preview, open, ended or guessed, nor its own address", async () => {
    const made = await h.staff(
      h.w.root,
      "POST",
      `/api/sites/${h.w.a1}/exhibits/${hidden}/preview`,
      { days: 7 },
    );
    expect(made.statusCode, made.body).toBe(201);
    const { path } = made.json<{ path: string }>();
    expect(await savable(path)).toBe(false);
    expect(await savable(`${path}/one`)).toBe(false);
    expect(await savable(`/preview/${"a".repeat(43)}`, 404)).toBe(false);
    expect(await savable("/exhibits/hidden", 404)).toBe(false);
  });

  it("never saves what is left once an exhibit is taken down", async () => {
    ok(await h.w.service.unpublishSiteExhibit(root(), h.w.a1, open));
    expect(await savable("/exhibits/open", 404)).toBe(false);
    expect(await savable("/exhibits/open/touch", 404)).toBe(false);
  });
});
