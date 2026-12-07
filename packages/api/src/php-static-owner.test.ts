// S-233 (D-310): deploy/siteground/index.php keeps a public site's fixed-file
// copies for the name Oculus's answer gives (x-oculus-path-site), not the
// settings file's list, so a site whose address is kept in Oculus (D-289)
// gets them too; and it clears a name's copies once an answer says another
// site holds the name, or none does. Run with the php command line where it
// is installed, against a stand-in for Node that gives the answer the test
// sets. Every value is invented.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pathSiteMark, pathSiteOwner } from "./static-cache.js";

const INDEX = fileURLToPath(new URL("../../../deploy/siteground/index.php", import.meta.url));
const SITE_A = "00000000-0000-4000-8000-00000000000a";
const SITE_B = "00000000-0000-4000-8000-00000000000b";
const VERSION = "0123456789abcdef";

function hasPhp(): boolean {
  try {
    execFileSync("php", ["-v"], { encoding: "utf8" });
    return true;
  } catch {
    return false;
  }
}

let home: string;
let web: string;
let answerFile: string;
let cache: string;

interface FakeAnswer {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

/** The answer the stand-in for Node gives next. */
function answerWith(answer: FakeAnswer): void {
  writeFileSync(
    answerFile,
    JSON.stringify({ ...answer, body: Buffer.from(answer.body).toString("base64") }),
  );
}

/** Runs index.php for one GET, as the web server would. */
function run(uri: string): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn("php", [join(web, "index.php")], {
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        REQUEST_METHOD: "GET",
        REQUEST_URI: uri,
        REMOTE_ADDR: "192.0.2.7",
        CONTENT_LENGTH: "0",
      },
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    child.on("close", () => {
      resolve(out);
    });
  });
}

const font = (name: string, siteId: string | undefined): FakeAnswer => ({
  status: 200,
  headers: {
    "content-type": "font/woff2",
    "x-oculus-static": "fixed",
    ...(siteId === undefined ? {} : { "x-oculus-path-site": pathSiteMark({ name, siteId }) }),
  },
  body: "FONT",
});
const page = (status: number, pathSite?: string): FakeAnswer => ({
  status,
  headers: {
    "content-type": "text/html; charset=utf-8",
    ...(pathSite === undefined ? {} : { "x-oculus-path-site": pathSite }),
  },
  body: "<p>page</p>",
});
const fontCopy = (name: string) => join(cache, name, "site", "fonts", "x.woff2");
const owner = (name: string) => join(cache, name, ".htowner");

/** A font kept for `name` as held by `siteId`. */
async function keepFont(name: string, siteId: string): Promise<void> {
  answerWith(font(name, siteId));
  expect(await run(`/${name}/site/fonts/x.woff2`)).toBe("FONT");
  expect(readFileSync(fontCopy(name), "utf8")).toBe("FONT");
}

describe.skipIf(!hasPhp())("index.php's fixed-file copies follow the name's owner (S-233)", () => {
  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), "oculus-php-owner-"));
    web = join(home, "www", "site", "public_html");
    mkdirSync(web, { recursive: true });
    writeFileSync(join(web, "index.php"), readFileSync(INDEX));
    cache = join(web, "oculus-cache");
    answerFile = join(home, "answer.json");
    const fakeNode = join(home, "fake-node.sh");
    writeFileSync(fakeNode, `#!/bin/sh\ncat >/dev/null\ncat '${answerFile}'\n`);
    chmodSync(fakeNode, 0o700);
    // The settings file lists only "archives": "library" is kept in Oculus.
    writeFileSync(
      join(home, "oculus.env"),
      [
        `OCULUS_NODE_BIN='${fakeNode}'`,
        `OCULUS_APP_DIR='${home}'`,
        `OCULUS_PATH_SITES='archives=00000000-0000-4000-8000-0000000000ff'`,
        "",
      ].join("\n"),
    );
  });

  beforeEach(() => {
    rmSync(cache, { recursive: true, force: true });
  });

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it("keeps copies for a name kept in Oculus, marked with its owner", async () => {
    await keepFont("library", SITE_A);
    expect(readFileSync(owner("library"), "utf8")).toBe(pathSiteOwner(SITE_A));
    answerWith({
      status: 200,
      headers: {
        "content-type": "text/css; charset=utf-8",
        "x-oculus-static": "versioned",
        "x-oculus-path-site": pathSiteMark({ name: "library", siteId: SITE_A }),
      },
      body: "body{}",
    });
    await run(`/library/site.css?v=${VERSION}`);
    expect(readFileSync(join(cache, "library", "v", VERSION, "site.css"), "utf8")).toBe("body{}");
  });

  it("keeps nothing for an answer that names no path site, or another name", async () => {
    answerWith(font("library", undefined));
    await run("/library/site/fonts/x.woff2");
    expect(existsSync(join(cache, "library"))).toBe(false);
    // A listed name in the settings file is no longer enough on its own.
    await run("/archives/site/fonts/x.woff2");
    expect(existsSync(join(cache, "archives"))).toBe(false);
    answerWith(font("archives", SITE_A));
    await run("/library/site/fonts/x.woff2");
    expect(existsSync(join(cache, "library"))).toBe(false);
    expect(existsSync(join(cache, "archives"))).toBe(false);
    // A header of the wrong shape.
    answerWith({
      ...font("library", undefined),
      headers: { "x-oculus-static": "fixed", "x-oculus-path-site": "library ../x" },
    });
    await run("/library/site/fonts/x.woff2");
    expect(existsSync(join(cache, "library"))).toBe(false);
  });

  it("clears a name's copies when another site holds it", async () => {
    await keepFont("library", SITE_A);
    // A page of the library site, now held by site B: the old copies go.
    answerWith(page(200, pathSiteMark({ name: "library", siteId: SITE_B })));
    expect(await run("/library/")).toBe("<p>page</p>");
    expect(existsSync(fontCopy("library"))).toBe(false);
    expect(existsSync(join(cache, "library"))).toBe(false);
    expect(readdirSync(cache).filter((e) => e.startsWith(".old-"))).toEqual([]);
    // Site B's own copies are kept, marked as B's.
    await keepFont("library", SITE_B);
    expect(readFileSync(owner("library"), "utf8")).toBe(pathSiteOwner(SITE_B));
  });

  it("keeps copies while the same site answers", async () => {
    await keepFont("library", SITE_A);
    answerWith(page(200, pathSiteMark({ name: "library", siteId: SITE_A })));
    await run("/library/items/1");
    answerWith(page(404, pathSiteMark({ name: "library", siteId: SITE_A })));
    await run("/library/nothing-here");
    expect(readFileSync(fontCopy("library"), "utf8")).toBe("FONT");
  });

  it("clears a name's copies when no site holds it, but not on a redirect or a failure", async () => {
    await keepFont("library", SITE_A);
    // A redirect (the bare name, a former name) or Oculus failing says nothing about the name.
    answerWith(page(308, "none"));
    await run("/library");
    answerWith(page(503, "none"));
    await run("/library/");
    answerWith(page(502, "none"));
    await run("/library/");
    expect(existsSync(fontCopy("library"))).toBe(true);
    // An answer given before routing (a refused method) has no mark: nothing changes.
    answerWith(page(405));
    await run("/library/");
    answerWith(page(404));
    await run("/library/");
    expect(existsSync(fontCopy("library"))).toBe(true);
    // The admin's own "no page here", routed: the name is nobody's now.
    answerWith(page(404, "none"));
    await run("/library/");
    expect(existsSync(join(cache, "library"))).toBe(false);
  });

  it("clears copies made before S-233 (no owner) and never follows a link", async () => {
    mkdirSync(join(cache, "library", "site", "fonts"), { recursive: true });
    writeFileSync(fontCopy("library"), "OLD");
    answerWith(page(200, pathSiteMark({ name: "library", siteId: SITE_A })));
    await run("/library/");
    expect(existsSync(join(cache, "library"))).toBe(false);
    // A link in place of a name's folder is removed, never what it points at.
    const outside = join(home, "outside");
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "keep.txt"), "kept");
    symlinkSync(outside, join(cache, "library"));
    await run("/library/");
    expect(existsSync(join(cache, "library"))).toBe(false);
    expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("kept");
    // And no copy is written through one.
    symlinkSync(outside, join(cache, "library"));
    answerWith(font("library", SITE_A));
    await run("/library/site/fonts/x.woff2");
    expect(existsSync(join(outside, "site"))).toBe(false);
    expect(existsSync(join(outside, ".htowner"))).toBe(false);
  });

  it("never writes a copy into a folder marked for another site", async () => {
    // The folder is B's; an answer naming A clears it first, and A's copy is then kept as A's,
    // never beside B's mark.
    mkdirSync(join(cache, "library"), { recursive: true });
    writeFileSync(owner("library"), pathSiteOwner(SITE_B));
    await keepFont("library", SITE_A);
    expect(readFileSync(owner("library"), "utf8")).toBe(pathSiteOwner(SITE_A));
  });

  it("tells Oculus it takes the path-site mark off", async () => {
    const seen = join(home, "seen.json");
    const spy = join(home, "spy-node.sh");
    writeFileSync(spy, `#!/bin/sh\ncat > '${seen}'\ncat '${answerFile}'\n`);
    chmodSync(spy, 0o700);
    const env = readFileSync(join(home, "oculus.env"), "utf8");
    writeFileSync(
      join(home, "oculus.env"),
      env.replace(/OCULUS_NODE_BIN='[^']*'/, `OCULUS_NODE_BIN='${spy}'`),
    );
    try {
      answerWith(page(200));
      await run("/library/");
      expect(JSON.parse(readFileSync(seen, "utf8"))).toMatchObject({ pathSiteMarks: true });
    } finally {
      writeFileSync(join(home, "oculus.env"), env);
    }
  });

  it("leaves other names' copies alone", async () => {
    await keepFont("library", SITE_A);
    await keepFont("archives", SITE_B);
    answerWith(page(200, pathSiteMark({ name: "library", siteId: SITE_B })));
    await run("/library/");
    expect(existsSync(join(cache, "library"))).toBe(false);
    expect(readFileSync(fontCopy("archives"), "utf8")).toBe("FONT");
  });
});
