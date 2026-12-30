// S-186a (D-254): a public site's fixed files kept by index.php in
// public_html/oculus-cache/ and served from there by Apache, through the
// real deploy/siteground/htaccess.txt and index.php, with a stand-in for
// Node that counts what reaches it. Runs where Apache with mod_php,
// mod_rewrite and mod_headers is installed (Debian/Ubuntu's apache2 and
// libapache2-mod-php); skipped otherwise. Every value is invented.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  chownSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VERSIONED_STATIC_PATHS } from "./static-cache.js";

const DEPLOY = fileURLToPath(new URL("../../../deploy/siteground/", import.meta.url));
const APACHE = "/usr/sbin/apache2";
const MODULES = "/usr/lib/apache2/modules";

function phpModule(): string | undefined {
  if (!existsSync(APACHE) || !existsSync(MODULES)) return undefined;
  const php = readdirSync(MODULES).find((f) => /^libphp[0-9.]*\.so$/.test(f));
  return php === undefined ? undefined : join(MODULES, php);
}
const PHP_MODULE = phpModule();

const CSS = "body{color:#123}";
const VERSION = createHash("sha256").update(CSS).digest("hex").slice(0, 16);
const SITE = "archives";
const R = "11111111-1111-4111-8111-111111111111";
const F = "22222222-2222-4222-8222-222222222222";
const G = "33333333-3333-4333-8333-333333333333";
const H = "44444444-4444-4444-8444-444444444444";
const OWNER = "0123456789abcdef";

let root: string;
let port: number;
let calls: string;
let web: string;

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
  });
}

/** The stand-in for Node: Oculus's answers, marked as staticMarkOf would. */
const FAKE = `
import { appendFileSync } from "node:fs";
let input = "";
for await (const c of process.stdin) input += c;
const req = JSON.parse(input);
appendFileSync(process.argv[2], req.method + " " + req.url + "\\n");
const b64 = (t) => Buffer.from(t).toString("base64");
let ans = { status: 404, headers: {}, body: "" };
if (req.url === "/${SITE}/site.css?v=${VERSION}" || req.url === "/other/site.css?v=${VERSION}") {
  ans = { status: 200, headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=31536000, immutable", "x-oculus-static": "versioned" }, body: b64(${JSON.stringify(CSS)}) };
} else if (req.url.startsWith("/${SITE}/site.css")) {
  ans = { status: 200, headers: { "content-type": "text/css; charset=utf-8" }, body: b64(${JSON.stringify(CSS)}) };
} else if (req.url === "/${SITE}/site/fonts/x.woff2") {
  ans = { status: 200, headers: { "content-type": "font/woff2", "x-oculus-static": "fixed" }, body: b64("FONT") };
} else if (req.url === "/${SITE}/site/fonts/cookie.woff2") {
  ans = { status: 200, headers: { "content-type": "font/woff2", "x-oculus-static": "fixed", "set-cookie": "a=b" }, body: b64("FONT") };
} else if (req.url === "/${SITE}/items/1") {
  ans = { status: 200, headers: { "content-type": "text/html", "x-oculus-static": "fixed" }, body: b64("<p>page</p>") };
}
// S-1290: the files only some pages load, and the page builder's stylesheet.
if (new RegExp("^/${SITE}/site/[a-z-]+[.](?:css|js)[?]v=${VERSION}$").test(req.url)) {
  ans = { status: 200, headers: { "content-type": req.url.includes(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8", "x-oculus-static": "versioned" }, body: b64(${JSON.stringify(CSS)}) };
}
if (req.url.startsWith("/${SITE}/site/blueprint.css?v=")) {
  ans = { status: 200, headers: { "content-type": "text/css; charset=utf-8", "x-oculus-static": req.url.endsWith("=${VERSION}") ? "style" : "versioned" }, body: b64(${JSON.stringify(CSS)}) };
}
// S-258: public cards. R/F is marked, R/G isn't, R/H is slow (a change races it).
const card = req.url.match(new RegExp("^/${SITE}/site/images/${R}/([0-9a-f-]{36})[?]size=card$"));
if (card !== null) {
  if (card[1] === "${H}") await new Promise((r) => setTimeout(r, 1500));
  ans = { status: 200, headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=300" }, body: b64("JPEG " + card[1]) };
  if (card[1] !== "${G}") ans.headers["x-oculus-static"] = "card";
}
// S-996: the site's own pictures, one of each kind, at version 3.
const media = req.url.match(new RegExp("^/${SITE}/site/media/([0-9a-f-]{36})[?]v=3$"));
if (media !== null) {
  const bytes = { "${R}": [0xff, 0xd8, 0xff, 1], "${F}": [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 2], "${G}": [..."RIFF0000WEBP3"].map((c) => c.charCodeAt(0)), "${H}": [..."<svg/>"].map((c) => c.charCodeAt(0)) }[media[1]];
  ans = { status: 200, headers: { "content-type": "image/x", "cache-control": "private, max-age=86400", "x-oculus-static": "media" }, body: Buffer.from(bytes).toString("base64") };
}
// S-440b: a path site's sitemap, kept with the cards.
if (req.url === "/${SITE}/sitemap.txt") {
  ans = { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "x-oculus-static": "sitemap" }, body: b64("https://example.invalid/${SITE}/\\n") };
}
// S-440d: its XML sitemap, kept the same way.
if (req.url === "/${SITE}/sitemap.xml") {
  ans = { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "x-oculus-static": "sitemap" }, body: b64("<urlset/>\\n") };
}
// S-440c: a part of a big site's, kept as a file of its own.
if (/^\\/${SITE}\\/sitemap[.]xml[?]part=(?:2|0|x)$/.test(req.url)) {
  ans = { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "x-oculus-static": "sitemap" }, body: b64("<urlset part/>\\n") };
}
if (req.method === "POST") ans = { status: 200, headers: { "content-type": "application/json" }, body: b64("{}") };
// Oculus names the site an answer under a path site's address is for (S-233).
if (req.url.startsWith("/${SITE}/")) ans.headers["x-oculus-path-site"] = "${SITE} ${OWNER}";
process.stdout.write(JSON.stringify(ans));
`;

// Read as text, so a machine without Apache and PHP checks it too.
describe("the lists of files a copy is kept of", () => {
  it("are the same in index.php, .htaccess and Oculus", () => {
    const text = (name: string) => readFileSync(join(DEPLOY, name), "utf8");
    const named = [...VERSIONED_STATIC_PATHS].map((path) => path.slice(1)).sort();
    // The page builder's stylesheet has rules of its own, beside the cards.
    const wanted = named.filter((name) => name !== "site/blueprint.css");
    const kept = /in_array\(\$rest, \[([^\]]*)\]/.exec(text("index.php"))?.[1] ?? "";
    expect([...kept.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()).toEqual(wanted);
    const served =
      /\/\((site\\\.css\|[^)]*)\)\$ oculus-cache/.exec(text("htaccess.txt"))?.[1] ?? "";
    expect(served.replaceAll("\\", "").split("|").sort()).toEqual(wanted);
  });
});

describe.skipIf(PHP_MODULE === undefined)(
  "Apache serves public sites' fixed files (S-186a)",
  () => {
    beforeAll(async () => {
      root = mkdtempSync(join("/tmp", "oculus-apache-"));
      chmodSync(root, 0o755);
      const home = join(root, "home");
      web = join(home, "www", "sub", "public_html");
      mkdirSync(web, { recursive: true });
      writeFileSync(join(web, "index.php"), readFileSync(join(DEPLOY, "index.php")));
      writeFileSync(join(web, ".htaccess"), readFileSync(join(DEPLOY, "htaccess.txt")));
      calls = join(home, "calls.log");
      writeFileSync(calls, "");
      writeFileSync(join(home, "fake.mjs"), FAKE);
      const node = process.execPath;
      writeFileSync(
        join(home, "fake-node.sh"),
        `#!/bin/sh\nexec '${node}' '${join(home, "fake.mjs")}' '${calls}'\n`,
      );
      chmodSync(join(home, "fake-node.sh"), 0o755);
      writeFileSync(
        join(home, "oculus.env"),
        `OCULUS_NODE_BIN='${join(home, "fake-node.sh")}'\nOCULUS_APP_DIR='${home}'\nHOME='${home}'\n` +
          `OCULUS_PATH_SITES='${SITE}=00000000-0000-4000-8000-000000000000'\n`,
      );
      port = await freePort();
      const asRoot = process.getuid?.() === 0;
      const m = (name: string) => `LoadModule ${name}_module ${MODULES}/mod_${name}.so`;
      writeFileSync(
        join(root, "httpd.conf"),
        [
          `ServerRoot "${root}"`,
          `ServerName localhost`,
          `Listen 127.0.0.1:${String(port)}`,
          m("mpm_prefork"),
          m("authz_core"),
          m("mime"),
          m("dir"),
          m("rewrite"),
          m("headers"),
          `LoadModule php_module ${PHP_MODULE ?? ""}`,
          `TypesConfig /etc/mime.types`,
          ...(asRoot ? ["User www-data", "Group www-data"] : []),
          `PidFile ${root}/httpd.pid`,
          `ErrorLog ${root}/error.log`,
          `DocumentRoot "${web}"`,
          `<Directory "${web}">`,
          `  AllowOverride All`,
          `  Require all granted`,
          `</Directory>`,
          `<FilesMatch "\\.php$">`,
          `  SetHandler application/x-httpd-php`,
          `</FilesMatch>`,
        ].join("\n"),
      );
      if (asRoot) {
        const uid = Number(execFileSync("id", ["-u", "www-data"], { encoding: "utf8" }));
        const gid = Number(execFileSync("id", ["-g", "www-data"], { encoding: "utf8" }));
        const own = (path: string): void => {
          chownSync(path, uid, gid);
          for (const e of readdirSync(path, { withFileTypes: true })) {
            if (e.isDirectory()) own(join(path, e.name));
            else chownSync(join(path, e.name), uid, gid);
          }
        };
        own(home);
      }
      const started = spawnSync(APACHE, ["-f", join(root, "httpd.conf"), "-k", "start"], {
        encoding: "utf8",
      });
      if (started.status !== 0) throw new Error(`apache: ${started.stderr}`);
      for (let i = 0; i < 50; i++) {
        try {
          await fetch(`http://127.0.0.1:${String(port)}/nothing`);
          return;
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    }, 60_000);

    afterAll(() => {
      spawnSync(APACHE, ["-f", join(root, "httpd.conf"), "-k", "stop"]);
      rmSync(root, { recursive: true, force: true });
    });

    const get = async (path: string, init?: RequestInit) => {
      const r = await fetch(`http://127.0.0.1:${String(port)}${path}`, init);
      return { status: r.status, headers: r.headers, body: await r.text() };
    };
    const reached = (): string[] => readFileSync(calls, "utf8").split("\n").filter(Boolean);

    it("keeps the stylesheet at its version and serves the copy without Oculus", async () => {
      const first = await get(`/${SITE}/site.css?v=${VERSION}`);
      expect(first.status).toBe(200);
      expect(first.body).toBe(CSS);
      expect(first.headers.get("x-oculus-static")).toBeNull();
      expect(first.headers.get("x-oculus-path-site")).toBeNull();
      expect(existsSync(join(web, "oculus-cache", SITE, "v", VERSION, "site.css"))).toBe(true);
      const before = reached().length;
      const second = await get(`/${SITE}/site.css?v=${VERSION}`);
      expect(reached().length).toBe(before);
      expect(second.status).toBe(200);
      expect(second.body).toBe(CSS);
      expect(second.headers.get("content-type")).toBe("text/css; charset=utf-8");
      expect(second.headers.get("x-content-type-options")).toBe("nosniff");
      expect(second.headers.get("referrer-policy")).toBe("no-referrer");
      expect(second.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(second.headers.get("content-security-policy")).toContain("default-src 'none'");
    });

    it("keeps the files only some pages load, at their version (S-1290)", async () => {
      // Every one Oculus marks (the moving map's was once left out here), but the two below.
      const others = new Set(["/site.css", "/site/blueprint.css"]);
      for (const path of VERSIONED_STATIC_PATHS) {
        if (others.has(path)) continue;
        const name = path.slice(1);
        const type = `${name.endsWith(".js") ? "text/javascript" : "text/css"}; charset=utf-8`;
        const at = `/${SITE}/${name}`;
        expect((await get(`${at}?v=${VERSION}`)).body).toBe(CSS);
        const before = reached().length;
        const again = await get(`${at}?v=${VERSION}`);
        expect([name, reached().length]).toEqual([name, before]);
        expect(again.body).toBe(CSS);
        expect(again.headers.get("content-type")).toBe(type);
        expect(again.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
        expect(again.headers.get("x-content-type-options")).toBe("nosniff");
        // Another version is another address, and goes to Oculus.
        await get(`${at}?v=fedcba9876543210`);
        await get(at);
        expect(reached().length).toBe(before + 2);
      }
    });

    it("keeps the page builder's stylesheet with the cards, gone at any change (S-1290)", async () => {
      const at = `/${SITE}/site/blueprint.css?v=${VERSION}`;
      const kept = join(web, "oculus-cache", SITE, "card", "style", `${VERSION}.css`);
      expect((await get(at)).body).toBe(CSS);
      expect(existsSync(kept)).toBe(true);
      const before = reached().length;
      const again = await get(at);
      expect(reached().length).toBe(before);
      expect(again.body).toBe(CSS);
      expect(again.headers.get("content-type")).toBe("text/css; charset=utf-8");
      expect(again.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(again.headers.get("content-security-policy")).toContain("sandbox");
      // Never among the files every site shares, which no change takes away.
      await get(`/${SITE}/site/blueprint.css?v=fedcba9876543210`);
      expect(existsSync(join(web, "oculus-cache", SITE, "v", "fedcba9876543210"))).toBe(false);
      expect(
        existsSync(join(web, "oculus-cache", SITE, "v", VERSION, "site", "blueprint.css")),
      ).toBe(false);
      // Locking the site is a change like any other.
      await get("/api/sites/x/public-access", { method: "PUT", body: "{}" });
      expect(existsSync(kept)).toBe(false);
      await get(at);
      expect(reached().length).toBe(before + 3);
    });

    it("never keeps an answer Oculus didn't mark, or another version", async () => {
      await get(`/${SITE}/site.css?v=0123456789abcdef`);
      await get(`/${SITE}/site.css?v=0123456789abcdef`);
      expect(existsSync(join(web, "oculus-cache", SITE, "v", "0123456789abcdef"))).toBe(false);
      expect(reached().filter((l) => l.includes("0123456789abcdef"))).toHaveLength(2);
      // A page marked by mistake: not a fixed file's address.
      await get(`/${SITE}/items/1`);
      expect(existsSync(join(web, "oculus-cache", SITE, "items"))).toBe(false);
      // An answer that sets a cookie.
      await get(`/${SITE}/site/fonts/cookie.woff2`);
      expect(existsSync(join(web, "oculus-cache", SITE, "site", "fonts", "cookie.woff2"))).toBe(
        false,
      );
      // An answer that names no path site (S-233: the answer decides, not the file).
      await get(`/other/site.css?v=${VERSION}`);
      expect(existsSync(join(web, "oculus-cache", "other"))).toBe(false);
    });

    it("keeps a font with a day's caching, and never serves the copies' own rules", async () => {
      await get(`/${SITE}/site/fonts/x.woff2`);
      const before = reached().length;
      const again = await get(`/${SITE}/site/fonts/x.woff2`);
      expect(reached().length).toBe(before);
      expect(again.body).toBe("FONT");
      expect(again.headers.get("content-type")).toBe("font/woff2");
      expect(again.headers.get("cache-control")).toBe("public, max-age=86400");
      expect(again.headers.get("content-security-policy")).toContain("sandbox");
      // With a query, it goes to Oculus as before.
      await get(`/${SITE}/site/fonts/x.woff2?x=1`);
      expect(reached().length).toBe(before + 1);
      expect((await get("/oculus-cache/.htaccess")).status).toBe(403);
      // The folder's owner (S-233) is never served, and never sent on.
      expect(readFileSync(join(web, "oculus-cache", SITE, ".htowner"), "utf8")).toBe(OWNER);
      expect((await get(`/oculus-cache/${SITE}/.htowner`)).status).toBe(403);
      expect(again.headers.get("x-oculus-path-site")).toBeNull();
    });

    it("keeps a public card and serves it five minutes, private (S-258)", async () => {
      const at = `/${SITE}/site/images/${R}/${F}?size=card`;
      expect((await get(at)).body).toBe(`JPEG ${F}`);
      expect(existsSync(join(web, "oculus-cache", SITE, "card", R, `${F}.jpg`))).toBe(true);
      const before = reached().length;
      const again = await get(at);
      expect(reached().length).toBe(before);
      expect(again.body).toBe(`JPEG ${F}`);
      expect(again.headers.get("content-type")).toBe("image/jpeg");
      expect(again.headers.get("cache-control")).toBe("private, max-age=300");
      expect(again.headers.get("x-content-type-options")).toBe("nosniff");
      // Another size, or none, still goes to Oculus.
      await get(`/${SITE}/site/images/${R}/${F}`);
      await get(`/${SITE}/site/images/${R}/${F}?size=card&x=1`);
      expect(reached().length).toBe(before + 2);
      // An unmarked card is never kept.
      await get(`/${SITE}/site/images/${R}/${G}?size=card`);
      expect(existsSync(join(web, "oculus-cache", SITE, "card", R, `${G}.jpg`))).toBe(false);
      expect((await get("/oculus-cache/.cards-gen")).status).toBe(403);
    });

    it("takes every card away at any change, and a HEAD changes nothing (S-258)", async () => {
      const at = `/${SITE}/site/images/${R}/${F}?size=card`;
      await get(at);
      await get(at, { method: "HEAD" });
      expect(existsSync(join(web, "oculus-cache", SITE, "card", R, `${F}.jpg`))).toBe(true);
      await get("/api/records/x/withdraw", { method: "POST", body: "{}" });
      expect(existsSync(join(web, "oculus-cache", SITE, "card"))).toBe(false);
      const before = reached().length;
      expect((await get(at)).body).toBe(`JPEG ${F}`);
      expect(reached().length).toBe(before + 1);
      // The old folders are deleted after the answer.
      const left = readdirSync(join(web, "oculus-cache")).filter((n) => n.startsWith(".old-"));
      expect(left).toEqual([]);
    });

    it("never keeps a card read before a change that ends while it is written (S-258)", async () => {
      const at = `/${SITE}/site/images/${R}/${H}?size=card`;
      const slow = get(at);
      await new Promise((r) => setTimeout(r, 500));
      await get("/api/records/x/withdraw", { method: "POST", body: "{}" });
      expect((await slow).body).toBe(`JPEG ${H}`);
      expect(existsSync(join(web, "oculus-cache", SITE, "card", R, `${H}.jpg`))).toBe(false);
    });

    it("keeps the site's own pictures at their version, each as its own kind (S-996)", async () => {
      const at = (id: string, v = "3") => `/${SITE}/site/media/${id}?v=${v}`;
      const kinds = [
        [R, "jpg", "image/jpeg"],
        [F, "png", "image/png"],
        [G, "webp", "image/webp"],
      ] as const;
      for (const [id, ending, type] of kinds) {
        const first = await get(at(id));
        expect(
          existsSync(join(web, "oculus-cache", SITE, "card", "media", `${id}-3.${ending}`)),
        ).toBe(true);
        const before = reached().length;
        const again = await get(at(id));
        expect(reached().length).toBe(before);
        expect([again.status, again.body]).toEqual([200, first.body]);
        expect(again.headers.get("content-type")).toBe(type);
        expect(again.headers.get("cache-control")).toBe("private, max-age=86400");
        expect(again.headers.get("x-content-type-options")).toBe("nosniff");
        expect(again.headers.get("content-security-policy")).toContain("sandbox");
        // Another version, or more in the address, still goes to Oculus.
        await get(at(id, "4"));
        await get(`${at(id)}&x=1`);
        expect(reached().length).toBe(before + 2);
      }
      // Never a file that is no picture, whatever Oculus said of it.
      await get(at(H));
      expect(readdirSync(join(web, "oculus-cache", SITE, "card", "media"))).toHaveLength(3);
      await get("/api/sites/x/media/y", { method: "DELETE" });
      expect(existsSync(join(web, "oculus-cache", SITE, "card"))).toBe(false);
    });

    it("keeps a path site's sitemap with the cards, five minutes private, gone at any change (S-440b)", async () => {
      const at = `/${SITE}/sitemap.txt`;
      expect((await get(at)).body).toBe(`https://example.invalid/${SITE}/\n`);
      expect(existsSync(join(web, "oculus-cache", SITE, "card", "sitemap.txt"))).toBe(true);
      const before = reached().length;
      const again = await get(at);
      expect(reached().length).toBe(before);
      expect(again.body).toBe(`https://example.invalid/${SITE}/\n`);
      expect(again.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(again.headers.get("cache-control")).toBe("private, max-age=300");
      expect(again.headers.get("x-content-type-options")).toBe("nosniff");
      // With a query, it goes to Oculus as before.
      await get(`${at}?x=1`);
      expect(reached().length).toBe(before + 1);
      // Any change takes it away with the cards.
      await get("/api/records/x/withdraw", { method: "POST", body: "{}" });
      expect(existsSync(join(web, "oculus-cache", SITE, "card", "sitemap.txt"))).toBe(false);
      await get(at);
      expect(reached().length).toBe(before + 3);
    });

    it("keeps a path site's XML sitemap with the cards too, as XML, gone at any change (S-440d)", async () => {
      const at = `/${SITE}/sitemap.xml`;
      expect((await get(at)).body).toBe("<urlset/>\n");
      expect(existsSync(join(web, "oculus-cache", SITE, "card", "sitemap.xml"))).toBe(true);
      const before = reached().length;
      const again = await get(at);
      expect(reached().length).toBe(before);
      expect(again.body).toBe("<urlset/>\n");
      expect(again.headers.get("content-type")).toBe("application/xml; charset=utf-8");
      expect(again.headers.get("cache-control")).toBe("private, max-age=300");
      expect(again.headers.get("x-content-type-options")).toBe("nosniff");
      expect(again.headers.get("content-security-policy")).toContain("sandbox");
      await get("/api/records/x/withdraw", { method: "POST", body: "{}" });
      expect(existsSync(join(web, "oculus-cache", SITE, "card", "sitemap.xml"))).toBe(false);
    });

    it("keeps each part of a big site's sitemap by its number, and no other query (S-440c)", async () => {
      const at = `/${SITE}/sitemap.xml?part=2`;
      const kept = join(web, "oculus-cache", SITE, "card", "sitemap-2.xml");
      expect((await get(at)).body).toBe("<urlset part/>\n");
      expect(existsSync(kept)).toBe(true);
      const before = reached().length;
      const again = await get(at);
      expect(reached().length).toBe(before);
      expect(again.body).toBe("<urlset part/>\n");
      expect(again.headers.get("content-type")).toBe("application/xml; charset=utf-8");
      expect(again.headers.get("cache-control")).toBe("private, max-age=300");
      // The index itself isn't the part's copy, and no other number is kept.
      expect((await get(`/${SITE}/sitemap.xml`)).body).toBe("<urlset/>\n");
      for (const bad of ["part=0", "part=x"]) await get(`/${SITE}/sitemap.xml?${bad}`);
      expect(
        readdirSync(join(web, "oculus-cache", SITE, "card")).filter((f) => f.startsWith("sitemap")),
      ).toEqual(["sitemap-2.xml", "sitemap.xml"]);
      await get("/api/records/x/withdraw", { method: "POST", body: "{}" });
      expect(existsSync(kept)).toBe(false);
    });

    it("sends a copy whose file is gone back to Oculus", async () => {
      rmSync(join(web, "oculus-cache", SITE, "site", "fonts", "x.woff2"), { force: true });
      const before = reached().length;
      expect((await get(`/${SITE}/site/fonts/x.woff2`)).body).toBe("FONT");
      expect(reached().length).toBe(before + 1);
    });
  },
);
