// System settings › Fonts for printed forms (S-127d, D-840): system managers
// only, a recent sign-in for a download, only the four pinned fonts, and a
// file that isn't the pinned one refused with nothing kept. The files folder
// is a temporary one, never a real OCULUS_FILES_DIR; nothing is fetched.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Fetcher } from "@oculus/service/cjk-fonts";
import { Refusal } from "./errors.js";
import { printedFontsApiRoutes } from "./printed-fonts-api.js";
import type { OculusRoute } from "./routes.js";
import type { Handler } from "./staff-api.js";

let files: string;
beforeEach(() => {
  files = mkdtempSync(join(tmpdir(), "oculus-fonts-api-"));
});
afterEach(() => {
  rmSync(files, { recursive: true, force: true });
});

function routes(
  session: { systemAdmin: boolean; recentlyAuthenticated: boolean },
  fetcher: Fetcher,
) {
  return printedFontsApiRoutes({
    log: () => undefined,
    signedIn: (_bucket, _unsafe, handler: Handler) => (request, reply) =>
      handler(request, reply, { session: session as never, context: {} as never }),
    filesDir: files,
    fetcher,
  });
}

const call = (
  all: OculusRoute[],
  method: string,
  path: string,
  params: Record<string, string> = {},
  body: Record<string, unknown> = {},
  statuses: number[] = [],
) => {
  const route = all.find((r) => r.method === method && r.path === path);
  if (route === undefined) throw new Error(`${method} ${path}`);
  return route.handler(
    { params, body, query: {}, headers: {} } as never,
    {
      status: (code: number) => {
        statuses.push(code);
      },
    } as never,
  );
};

const offline: Fetcher = () => Promise.reject(new Error("offline"));
const DOWNLOAD = "/api/system/printed-fonts/:id/download";

describe("Fonts for printed forms", () => {
  it("lists the four fonts, none installed, for a system manager", async () => {
    const all = routes({ systemAdmin: true, recentlyAuthenticated: true }, offline);
    const reply = (await call(all, "GET", "/api/system/printed-fonts")) as {
      source: string;
      filesFolder: boolean;
      fonts: { id: string; installed: boolean; bytes: number }[];
    };
    expect(reply.source).toBe("https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/");
    expect(reply.filesFolder).toBe(true);
    expect(reply.fonts.map((f) => [f.id, f.installed])).toEqual([
      ["sc", false],
      ["tc", false],
      ["jp", false],
      ["kr", false],
    ]);
  });

  it("refuses anyone else, and asks a system manager to sign in again before a download", async () => {
    const someone = routes({ systemAdmin: false, recentlyAuthenticated: true }, offline);
    await expect(call(someone, "GET", "/api/system/printed-fonts")).rejects.toMatchObject({
      statusCode: 403,
      code: "not_permitted",
    });
    await expect(call(someone, "POST", DOWNLOAD, { id: "jp" })).rejects.toMatchObject({
      code: "not_permitted",
    });
    const stale = routes({ systemAdmin: true, recentlyAuthenticated: false }, offline);
    await expect(call(stale, "POST", DOWNLOAD, { id: "jp" })).rejects.toMatchObject({
      code: "reauthentication_required",
    });
  });

  it("downloads only the pinned fonts, and keeps nothing that isn't the pinned file", async () => {
    const asked: string[] = [];
    const wrong: Fetcher = (url) => {
      asked.push(url);
      return Promise.resolve({
        ok: true,
        status: 200,
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(4301));
            controller.close();
          },
        }),
      });
    };
    const all = routes({ systemAdmin: true, recentlyAuthenticated: true }, wrong);
    await expect(call(all, "POST", DOWNLOAD, { id: "zz" })).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(asked).toEqual([]);
    const refused = call(all, "POST", DOWNLOAD, { id: "kr" });
    await expect(refused).rejects.toBeInstanceOf(Refusal);
    await expect(refused).rejects.toMatchObject({ statusCode: 502, code: "font_mismatch" });
    expect(asked).toEqual([
      "https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/LICENSE",
    ]);
    expect(readdirSync(join(files, ".oculus-fonts"))).toEqual([]);
    const away = routes({ systemAdmin: true, recentlyAuthenticated: true }, offline);
    await expect(call(away, "POST", DOWNLOAD, { id: "kr" })).rejects.toMatchObject({
      code: "font_source_unreachable",
    });
  });

  it("downloads a language's bold font when asked, and takes no other weight (S-837)", async () => {
    const asked: string[] = [];
    const wrong: Fetcher = (url) => {
      asked.push(url);
      return Promise.resolve({ ok: false, status: 404, body: null });
    };
    const all = routes({ systemAdmin: true, recentlyAuthenticated: true }, wrong);
    const statuses: number[] = [];
    const heavy = (await call(
      all,
      "POST",
      DOWNLOAD,
      { id: "jp" },
      { weight: "heavy" },
      statuses,
    )) as {
      issues: { code: string }[];
    };
    expect(statuses).toEqual([422]);
    expect(heavy.issues.map((i) => i.code)).toEqual(["invalid_weight"]);
    expect(asked).toEqual([]);
    await expect(
      call(all, "POST", DOWNLOAD, { id: "jp" }, { weight: "bold" }),
    ).rejects.toMatchObject({ code: "font_source_unreachable" });
    // The licence first, as for the regular weight; nothing kept.
    expect(asked).toEqual([
      "https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/LICENSE",
    ]);
    const listed = (await call(all, "GET", "/api/system/printed-fonts")) as {
      fonts: { id: string; boldBytes: number; boldInstalled: boolean }[];
    };
    expect(listed.fonts.map((f) => [f.id, f.boldInstalled, f.boldBytes > 4_000_000])).toEqual([
      ["sc", false, true],
      ["tc", false, true],
      ["jp", false, true],
      ["kr", false, true],
    ]);
  });
});
