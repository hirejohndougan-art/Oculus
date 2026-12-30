// A large file sent in pieces (S-3110) in a real browser: cut up, one piece's
// connection dropped partway, carried on, and stored byte for byte. Every
// value is invented.
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { ask, openItems, seed, signInRoot } from "./helpers";

test("a large file goes in pieces, carries on after the connection drops, and arrives whole", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInRoot(page);
  await openItems(page, seed().siteName);
  const siteId = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const listed = (await page.evaluate(
    async (site): Promise<unknown> =>
      (await fetch("/api/templates", { headers: { "x-oculus-site": site } })).json(),
    siteId,
  )) as { templates: { key: string; template: { appliesTo: string[] } }[] };
  const template = listed.templates.find((t) => t.template.appliesTo.includes("digital_asset"));
  const made = await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "digital_asset",
      title: "An invented long film",
      templateKey: template?.key,
      mediaType: "video/mp4",
      fields: {},
    },
  });
  const id = (made.record as { id: string }).id;
  // 40 MiB of invented bytes behind an MP4's first box: three pieces.
  const film = Buffer.alloc(40 * 1024 * 1024, "invented film ");
  film.writeUInt32BE(24, 0);
  film.write("ftypisom", 4, "latin1");
  let dropped = 0;
  const pieces: string[] = [];
  await page.route(/\/api\/file-pieces\/[^?]+\?at=/, async (route) => {
    const at = new URL(route.request().url()).searchParams.get("at") ?? "";
    if (at !== "0" && dropped < 1) {
      dropped++;
      await route.abort("connectionreset");
      return;
    }
    pieces.push(at);
    await route.continue();
  });
  await page.goto(`/sites/${siteId}/records/${id}?tab=files`);
  await expect(page.getByRole("button", { name: "Add files" }).first()).toBeVisible();
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({ name: "long film.mp4", mimeType: "video/mp4", buffer: film });
  await expect(page.getByText(/^Added/).first()).toBeVisible({ timeout: 90_000 });
  expect(dropped).toBe(1);
  expect(pieces).toEqual(["0", "16777216", "33554432"]);
  const stored = await page.evaluate(
    async ({ site, record }) => {
      const headers = { "x-oculus-site": site };
      const list = (await (await fetch(`/api/records/${record}/files`, { headers })).json()) as {
        files: { id: string; size: number; mediaType: string }[];
      };
      const file = list.files[0];
      const got = await fetch(`/api/records/${record}/files/${file?.id ?? ""}/content`, {
        headers,
      });
      const hash = await crypto.subtle.digest("SHA-256", await got.arrayBuffer());
      return {
        size: file?.size,
        type: file?.mediaType,
        sha: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""),
      };
    },
    { site: siteId, record: id },
  );
  expect(stored).toEqual({
    size: film.length,
    type: "video/mp4",
    sha: createHash("sha256").update(film).digest("hex"),
  });
});
