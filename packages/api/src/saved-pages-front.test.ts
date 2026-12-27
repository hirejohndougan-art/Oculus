// S-1004 (D-983): deploy/siteground/index.php saves a public page Oculus
// says is everyone's and answers the next visitors from it without starting
// Oculus. Run by PHP's own little web server where php is installed, against
// a stand-in for Node that notes each time it is started. Every value is
// invented.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearCardCopies, pathSiteMark, setSavedPages } from "./static-cache.js";
import { BOT_AGENT } from "./usage-counter.js";

const INDEX = fileURLToPath(new URL("../../../deploy/siteground/index.php", import.meta.url));
const SITE = "00000000-0000-4000-8000-00000000000a";
const OTHER = "00000000-0000-4000-8000-00000000000b";
const VISIT = { organizationId: OTHER, siteId: SITE, kind: "page", subject: "/about" };
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

function hasPhp(): boolean {
  try {
    execFileSync("php", ["-v"], { encoding: "utf8" });
    return true;
  } catch {
    return false;
  }
}

let home: string;
let hits: string;
let web: string;
let cache: string;
let port: number;
let php: ChildProcess;

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
  });

/** The answer the stand-in gives next, after `slow` seconds. */
function answerWith(
  body: string,
  headers: Record<string, string> = {},
  { status = 200, slow = 0 }: { status?: number; slow?: number } = {},
): void {
  writeFileSync(
    join(home, "answer.json"),
    JSON.stringify({ status, headers, body: Buffer.from(body).toString("base64") }),
  );
  writeFileSync(join(home, "slow"), String(slow));
}

const savable = (note: object = { seconds: 3600 }, siteId = SITE, name = "archives") => ({
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; script-src 'self'",
  "cache-control": "no-store",
  "x-oculus-static": "page",
  "x-oculus-page-keep": JSON.stringify(note),
  "x-oculus-path-site": pathSiteMark({ name, siteId }),
});

const starts = () => readFileSync(join(home, "starts"), "utf8").length;
const settings = (more = "") => {
  writeFileSync(
    join(home, "oculus.env"),
    `OCULUS_NODE_BIN='${join(home, "node.sh")}'\nOCULUS_APP_DIR='${home}'\n${more}`,
  );
};
const version = (sha: string) => {
  writeFileSync(join(home, ".git", "HEAD"), `${sha.repeat(40)}\n`);
};

async function ask(
  uri: string,
  headers: Record<string, string> = {},
  method = "GET",
  body?: string,
): Promise<{ status: number; body: string; headers: Headers }> {
  const reply = await fetch(`http://127.0.0.1:${String(port)}${uri}`, {
    method,
    ...(body === undefined ? {} : { body }),
    redirect: "manual",
    headers: { accept: "text/html,*/*;q=0.8", "user-agent": FIREFOX, ...headers },
  });
  return { status: reply.status, body: await reply.text(), headers: reply.headers };
}

const pages = (name = "archives") => {
  try {
    return readdirSync(join(cache, name, "card", "page"));
  } catch {
    return [];
  }
};
const visits = () => {
  try {
    return readFileSync(join(home, ".oculus-saved-visits"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  } catch {
    return [];
  }
};

describe.skipIf(!hasPhp())("index.php's saved pages (S-1004)", () => {
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "oculus-saved-pages-"));
    hits = join(home, ".oculus-kept-hits");
    web = join(home, "www", "site", "public_html");
    cache = join(web, "oculus-cache");
    mkdirSync(web, { recursive: true });
    mkdirSync(join(home, ".git"));
    writeFileSync(join(web, "index.php"), readFileSync(INDEX));
    writeFileSync(
      join(home, "router.php"),
      `<?php\nif (!isset($_SERVER['HTTP_X_PLAIN'])) $_SERVER['HTTPS'] = 'on';\nunset($_SERVER['HTTP_X_PLAIN']);\nrequire '${web}/index.php';\n`,
    );
    const node = join(home, "node.sh");
    writeFileSync(
      node,
      `#!/bin/sh\ncat > '${home}/seen.json'\nprintf x >> '${home}/starts'\ncp '${home}/answer.json' '${home}/answer.'$$\nsleep "$(cat '${home}/slow')"\ncat '${home}/answer.'$$\nrm '${home}/answer.'$$\n`,
    );
    chmodSync(node, 0o700);
    port = await freePort();
    settings();
    php = spawn("php", ["-S", `127.0.0.1:${String(port)}`, "-t", web, join(home, "router.php")], {
      stdio: "ignore",
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", PHP_CLI_SERVER_WORKERS: "4" },
      detached: true,
    });
    writeFileSync(join(home, "starts"), "");
    answerWith("ready");
    for (let i = 0; ; i++) {
      try {
        await ask("/archives/");
        break;
      } catch (error) {
        if (i > 100) throw error;
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  });

  beforeEach(() => {
    rmSync(cache, { recursive: true, force: true });
    rmSync(join(home, ".oculus-saved-visits"), { force: true });
    rmSync(hits, { force: true });
    rmSync(`${hits}.key`, { force: true });
    writeFileSync(join(home, "starts"), "");
    settings();
    version("a");
  });

  afterAll(() => {
    try {
      if (php.pid !== undefined) process.kill(-php.pid);
    } catch {
      // Gone already.
    }
    rmSync(home, { recursive: true, force: true });
  });

  it("answers the next visitors itself, with the same page and the same rules", async () => {
    answerWith("<p>Caf\u00e9 one</p>", savable());
    const first = await ask("/archives/about");
    expect([first.status, first.body, starts()]).toEqual([200, "<p>Caf\u00e9 one</p>", 1]);
    answerWith("<p>two</p>", savable());
    const next = await ask("/archives/about");
    expect([next.status, next.body, starts()]).toEqual([200, "<p>Caf\u00e9 one</p>", 1]);
    expect(next.headers.get("x-oculus-saved")).toBe("1");
    for (const name of ["content-type", "content-security-policy", "cache-control"]) {
      expect(next.headers.get(name), name).toBe(first.headers.get(name));
    }
    expect(next.headers.get("cache-control")).toBe("private, no-store");
    // What Oculus tells the front never reaches a browser.
    for (const reply of [first, next]) {
      for (const name of ["x-oculus-static", "x-oculus-page-keep", "x-oculus-path-site"]) {
        expect(reply.headers.get(name), name).toBeNull();
      }
    }
    // Under a name the web server refuses, so only index.php sends it.
    expect(pages()).toHaveLength(1);
    expect(pages()[0]).toMatch(/^\.ht[0-9a-f]{64}\.json$/);
  });

  it("keeps a page of its own for each filter Browse is narrowed by (S-1060)", async () => {
    const filtered = [
      "/archives/browse?type=http%3A%2F%2Fpurl.org%2Fdc%2Fdcmitype%2FStillImage",
      "/archives/browse?decade=1950",
      "/archives/browse?decade=1950&page=2",
      "/archives/browse?subject=Se%C3%B1ales%20%26%20(boats)'s",
    ];
    for (const uri of ["/archives/browse", ...filtered]) {
      answerWith(`first ${uri}`, savable());
      await ask(uri);
    }
    answerWith("asked", savable());
    for (const uri of ["/archives/browse", ...filtered]) {
      expect((await ask(uri)).body, uri).toBe(`first ${uri}`);
    }
    expect(pages()).toHaveLength(5);
    // A mix, another spelling, or anything else in the address: always asked, never kept.
    for (const uri of [
      "/archives/browse?type=a&decade=1950",
      "/archives/browse?decade=1950&page=1",
      "/archives/browse?decade=1950&x=1",
      "/archives/browse?subject=",
      "/archives/browse?subject=a%c3%b1",
      "/archives/people?subject=a",
      `/archives/browse?subject=${"a".repeat(700)}`,
    ]) {
      expect((await ask(uri)).body, uri).toBe("asked");
    }
    expect(pages()).toHaveLength(5);
    // And a change takes them all.
    await ask("/api/records/1/withdraw", {}, "POST");
    expect(pages()).toEqual([]);
  });

  describe("a counted page's message (S-1428)", () => {
    const HIT = "/archives/site/insights/hit";
    const KNOWN = `__Host-oculus_insights-archives=${"a".repeat(44)}`;
    const said = { organizationId: OTHER, siteId: SITE, ask: false, bots: BOT_AGENT.source };
    const oculusSays = (note: object = said) => {
      answerWith(
        "",
        {
          "x-oculus-hit-keep": JSON.stringify(note),
          "x-oculus-path-site": pathSiteMark({ name: "archives", siteId: SITE }),
        },
        { status: 204 },
      );
    };
    const send = (
      headers: Record<string, string> = {},
      body: unknown = { view: true, cookies: true },
    ) =>
      ask(
        HIT,
        {
          "content-type": "application/json",
          origin: `https://127.0.0.1:${String(port)}`,
          cookie: KNOWN,
          ...headers,
        },
        "POST",
        typeof body === "string" ? body : JSON.stringify(body),
      );
    const kept = () =>
      existsSync(hits)
        ? readFileSync(hits, "utf8")
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line) as Record<string, unknown>)
        : [];

    it("starts Oculus once, then is kept for the background job", async () => {
      oculusSays();
      const first = await send();
      expect([first.status, starts(), kept().length]).toEqual([204, 1, 0]);
      expect(first.headers.get("x-oculus-hit-keep")).toBeNull();
      const next = await send({ cookie: `${KNOWN}; __Host-oculus_insights_choice-archives=all` });
      expect([next.status, next.body, starts()]).toEqual([204, "", 1]);
      expect(next.headers.get("cache-control")).toBe("private, no-store");
      const [note] = kept();
      expect(note).toEqual({
        t: note?.t,
        organizationId: OTHER,
        siteId: SITE,
        host: "127.0.0.1",
        choice: "all",
        visitor: "a".repeat(44),
        from: note?.from,
        body: { view: true, cookies: true },
      });
      expect(Math.abs(Number(note?.t) - Date.now() / 1000)).toBeLessThan(60);
      // Never the address itself, and both files are the account's alone.
      expect(note?.from).toMatch(/^[0-9a-f]{32}$/);
      expect([statSync(hits).mode & 0o777, statSync(`${hits}.key`).mode & 0o777]).toEqual([
        0o600, 0o600,
      ]);
      // A message that needs no cookie is kept for someone without one, too.
      await send({ cookie: "" }, { view: false, events: [] });
      expect([starts(), kept().length, kept()[1]?.visitor]).toEqual([1, 2, ""]);
    });

    it("goes to Oculus whenever the front can't settle it", async () => {
      oculusSays();
      await send();
      const robot = { "user-agent": "Googlebot/2.1" };
      const asks: [string, Record<string, string>, unknown?][] = [
        ["a new visitor, who needs a cookie", { cookie: "" }],
        ["a cookie that isn't of its shape", { cookie: "__Host-oculus_insights-archives=x" }],
        ["who declined", { cookie: `${KNOWN}; __Host-oculus_insights_choice-archives=essential` }],
        ["staff", { cookie: `${KNOWN}; __Host-oculus_session=abc` }],
        ["a robot", robot],
        ["another address's page", { origin: "https://example.org" }],
        ["no JSON", {}, "{"],
        ["a long one", {}, { view: true, more: "x".repeat(20_000) }],
        ["a form", { "content-type": "text/plain" }],
        ["over plain HTTP", { "x-plain": "1" }],
      ];
      for (const [i, [why, headers, body]] of asks.entries()) {
        await send(headers, ...(body === undefined ? [] : [body]));
        expect([why, starts()]).toEqual([why, i + 2]);
      }
      expect(kept()).toEqual([]);
    });

    it("asks Oculus again after any change, an update, or where the site asks first", async () => {
      oculusSays({ ...said, ask: true });
      await send();
      await send();
      expect(starts()).toBe(2);
      await send({ cookie: `${KNOWN}; __Host-oculus_insights_choice-archives=all` });
      expect([starts(), kept().length]).toEqual([2, 1]);
      oculusSays();
      await ask("/api/sites/1/insight-settings", {}, "PUT");
      await send();
      expect([starts(), kept().length]).toEqual([4, 1]);
      await send();
      expect([starts(), kept().length]).toEqual([4, 2]);
      version("b");
      await send();
      expect([starts(), kept().length]).toEqual([5, 2]);
    });

    it("keeps none once its file is full, the job hasn't come, or a link is in its place", async () => {
      oculusSays();
      await send();
      await send();
      expect(starts()).toBe(1);
      const old = new Date(Date.now() - 3 * 3_600_000);
      utimesSync(`${hits}.key`, old, old);
      await send();
      expect(starts()).toBe(2);
      rmSync(`${hits}.key`);
      writeFileSync(hits, "x".repeat(1024 * 1024 + 1));
      await send();
      expect(starts()).toBe(3);
      rmSync(hits);
      writeFileSync(join(home, "another-file"), "");
      symlinkSync(join(home, "another-file"), hits);
      await send();
      expect([starts(), readFileSync(join(home, "another-file"), "utf8")]).toEqual([4, ""]);
      rmSync(hits);
      settings("OCULUS_PAGE_COPIES=off\n");
      await send();
      expect(starts()).toBe(5);
    });
  });

  it("asks Oculus for anyone with one of its cookies, and never saves their page", async () => {
    answerWith("everyone's", savable());
    await ask("/archives/about");
    answerWith("staff's", savable());
    for (const cookie of [
      "__Host-oculus_session=abc",
      "x=1; __Host-oculus_visitor-archives=abc",
      "__Host-oculus_editor=abc",
      "__Host-oculus_language-archives=es",
    ]) {
      expect((await ask("/archives/about", { cookie })).body, cookie).toBe("staff's");
      await ask("/archives/other", { cookie });
    }
    expect(pages()).toHaveLength(1);
    expect((await ask("/archives/about")).body).toBe("everyone's");
    expect((await ask("/archives/about", { cookie: "theme=dark" })).body).toBe("everyone's");
    // What a visitor chose on another site at this address, or how they last
    // saw a search, changes nothing here (S-1422).
    for (const cookie of [
      "__Host-oculus_popups-library=abc; __Host-oculus_language-library=es",
      "__Host-oculus_editor-library=abc; __Host-oculus_visitor_session-archives-annex=abc",
      "__Host-oculus_search_view-archives=research",
    ]) {
      expect((await ask("/archives/about", { cookie })).body, cookie).toBe("everyone's");
    }
    for (const cookie of [
      "__Host-oculus_popups-library=abc; __Host-oculus_popups-archives=abc",
      "__Host-oculus_session-library=abc",
      "__Host-oculus_search_view-archives=<b>",
    ]) {
      expect((await ask("/archives/about", { cookie })).body, cookie).toBe("staff's");
    }
  });

  it("asks Oculus for anything that isn't a plain page request", async () => {
    answerWith("saved", savable());
    await ask("/archives/about");
    answerWith("asked", savable());
    const cases: [string, Record<string, string>, string?][] = [
      ["/archives/about", { accept: "application/json" }],
      ["/archives/about", { accept: "text/html;q=0.1,application/json" }],
      ["/archives/about", { accept: "text/html;q=0" }],
      ["/archives/about", { authorization: "Bearer x" }],
      ["/archives/about", { range: "bytes=0-3" }],
      ["/archives/about", { "x-plain": "1" }],
      ["/archives/about?x=1", {}],
      ["/archives/About", {}],
      ["/archives/about/", {}],
      ["/archives/%61bout", {}],
    ];
    for (const [uri, headers] of cases) {
      expect((await ask(uri, headers)).body, uri + JSON.stringify(headers)).toBe("asked");
    }
    expect(pages()).toHaveLength(1);
  });

  it("saves nothing Oculus didn't mark, nor a failure or a page that sets a cookie", async () => {
    const plain = { ...savable(), "x-oculus-static": "", "x-oculus-page-keep": "" };
    answerWith("a", plain);
    await ask("/archives/a");
    answerWith("b", { ...savable(), "set-cookie": "a=b" });
    await ask("/archives/b");
    answerWith("c", savable(), { status: 404 });
    await ask("/archives/c");
    for (const note of [{}, { seconds: 0 }, { seconds: 7 * 3600 }, { seconds: "3600" }]) {
      answerWith("d", savable(note));
      await ask("/archives/d");
    }
    // Another site's name than the address's.
    answerWith("e", savable({ seconds: 3600 }, SITE, "library"));
    await ask("/archives/e");
    expect(pages()).toEqual([]);
  });

  it("forgets every page after any change, whoever makes it", async () => {
    answerWith("before", savable());
    await ask("/archives/about");
    await ask("/archives/");
    expect(pages()).toHaveLength(2);
    answerWith("{}");
    await ask("/api/records/1/withdraw", {}, "POST");
    expect(pages()).toEqual([]);
    answerWith("after", savable());
    expect((await ask("/archives/about")).body).toBe("after");
    // And when Oculus itself takes the copies away (a background change).
    clearCardCopies(web);
    answerWith("later", savable());
    expect((await ask("/archives/about")).body).toBe("later");
  });

  it("keeps them through a bot's request for a program Oculus never had", async () => {
    answerWith("before", savable());
    await ask("/archives/about");
    answerWith("no", {}, { status: 404 });
    await ask("/wp-login.php", {}, "POST");
    await ask("/archives/xmlrpc.php", {}, "POST");
    // Nor for an address nothing changes at, nor asking what may be done (S-1424).
    await ask("/", {}, "POST");
    await ask("/archives/login?next=/api/", {}, "POST");
    await ask("/api/records/1", {}, "OPTIONS");
    await ask("/archives/about", {}, "OPTIONS");
    expect(pages()).toHaveLength(1);
    await ask("/api/x.php", {}, "POST");
    expect(pages()).toEqual([]);
  });

  it("keeps them through the Claude connector's messages that only read (S-1425)", async () => {
    answerWith("before", savable());
    await ask("/archives/about");
    answerWith("{}", { "x-oculus-unchanged": "1" });
    const read = await ask("/api/mcp", {}, "POST");
    expect([read.status, read.headers.get("x-oculus-unchanged")]).toEqual([200, null]);
    expect(pages()).toHaveLength(1);
    // Only the connector's word is taken, and only when it gives it.
    await ask("/api/records/1", {}, "POST");
    expect(pages()).toEqual([]);
    answerWith("before", savable());
    await ask("/archives/about");
    answerWith("{}");
    await ask("/api/mcp", {}, "POST");
    expect(pages()).toEqual([]);
    // Nor when Oculus dies on it.
    answerWith("before", savable());
    await ask("/archives/about");
    writeFileSync(join(home, "answer.json"), "");
    expect((await ask("/api/mcp", {}, "POST")).status).toBe(502);
    expect(pages()).toEqual([]);
  });

  it("keeps them through visitor analytics' own messages, one a visit (T-203)", async () => {
    answerWith("before", savable());
    await ask("/archives/about");
    answerWith("", {}, { status: 204 });
    await ask("/archives/site/insights/hit", {}, "POST");
    await ask("/archives/site/insights/choice", {}, "POST");
    expect(pages()).toHaveLength(1);
    await ask("/archives/site/insights/hit/x", {}, "POST");
    expect(pages()).toEqual([]);
  });

  it("has copies of its own for each answer to the analytics notice (T-203)", async () => {
    const id = "__Host-oculus_insights-archives=abc.def";
    const answered = (choice: string, site = "archives") =>
      `${id}; __Host-oculus_insights_choice-${site}=${choice}`;
    answerWith("with the notice", savable());
    await ask("/archives/about");
    answerWith("no notice", savable());
    // Counted, not answered: the same page as anyone's.
    expect((await ask("/archives/about", { cookie: id })).body).toBe("with the notice");
    expect((await ask("/archives/about", { cookie: answered("all") })).body).toBe("no notice");
    answerWith("nothing counted", savable());
    expect((await ask("/archives/about", { cookie: answered("essential") })).body).toBe(
      "nothing counted",
    );
    expect(pages()).toHaveLength(3);
    answerWith("asked", savable());
    expect((await ask("/archives/about", { cookie: answered("all") })).body).toBe("no notice");
    expect((await ask("/archives/about")).body).toBe("with the notice");
    // Answered on the other site of this address only.
    expect((await ask("/archives/about", { cookie: answered("all", "library") })).body).toBe(
      "with the notice",
    );
    // Any other value, or a sign-in beside it, goes to Oculus.
    for (const cookie of [
      answered("maybe"),
      `${answered("all")}; __Host-oculus_session=x`,
      `${answered("all")}; __Host-oculus_insights_choice-archives=essential`,
    ]) {
      expect((await ask("/archives/about", { cookie })).body, cookie).toBe("asked");
    }
    expect(pages()).toHaveLength(3);
  });

  it("is off while System settings has it off", async () => {
    answerWith("one", savable());
    await ask("/archives/about");
    setSavedPages({ OCULUS_WEB_DIR: web }, false);
    answerWith("two", savable());
    expect((await ask("/archives/about")).body).toBe("two");
    expect(pages()).toEqual([]);
    setSavedPages({ OCULUS_WEB_DIR: web }, true);
    await ask("/archives/about");
    expect(pages()).toHaveLength(1);
  });

  it("never keeps a page drawn while a change was made", async () => {
    answerWith("withdrawn since", savable(), { slow: 1 });
    const slow = ask("/archives/about");
    await new Promise((r) => setTimeout(r, 300));
    answerWith("{}");
    await ask("/api/records/1/withdraw", {}, "POST");
    expect((await slow).body).toBe("withdrawn since");
    expect(pages()).toEqual([]);
  });

  it("never keeps one drawn while an update came (S-1004's second check)", async () => {
    answerWith("drawn by the old version", savable(), { slow: 1 });
    const slow = ask("/archives/about");
    await new Promise((r) => setTimeout(r, 300));
    version("b");
    await slow;
    expect(pages()).toEqual([]);
  });

  it("keeps none in a folder Oculus doesn't take copies away from (S-1004's second check)", async () => {
    // OCULUS_WEB_DIR names another folder: a background job could never clear this one's.
    mkdirSync(join(home, "elsewhere"), { recursive: true });
    settings(`OCULUS_WEB_DIR='${join(home, "elsewhere")}'\n`);
    answerWith("one", savable());
    await ask("/archives/about");
    expect(pages()).toEqual([]);
    settings(`OCULUS_WEB_DIR='${web}'\n`);
    await ask("/archives/about");
    expect(pages()).toHaveLength(1);
  });

  it("shows one only for its time, its version of Oculus and its site", async () => {
    answerWith("one", savable({ seconds: 1 }));
    await ask("/archives/about");
    await new Promise((r) => setTimeout(r, 2100));
    answerWith("two", savable());
    expect((await ask("/archives/about")).body).toBe("two");
    version("b");
    answerWith("three", savable());
    expect((await ask("/archives/about")).body).toBe("three");
    // The name given to another site: its first answer clears the old pages.
    answerWith("not saved", savable({ seconds: 3600 }, OTHER));
    await ask("/archives/new", { cookie: "__Host-oculus_session=x" });
    expect(pages()).toEqual([]);
  });

  it("is off when any of its switches is", async () => {
    answerWith("one", savable());
    await ask("/archives/about");
    answerWith("two", savable());
    for (const name of ["OCULUS_PAGE_COPIES", "OCULUS_CARD_COPIES", "OCULUS_STATIC_CACHE"]) {
      settings(`${name}='off'\n`);
      expect((await ask("/archives/about")).body, name).toBe("two");
    }
    settings();
    expect((await ask("/archives/about")).body).toBe("one");
  });

  it("never reads or writes through a link", async () => {
    answerWith("one", savable());
    await ask("/archives/about");
    const [name = ""] = pages();
    const file = join(cache, "archives", "card", "page", name);
    const outside = join(home, "outside.json");
    writeFileSync(outside, readFileSync(file));
    rmSync(file);
    symlinkSync(outside, file);
    answerWith("two", savable());
    expect((await ask("/archives/about")).body).toBe("two");
    expect(readFileSync(outside, "utf8")).toContain("one");
  });

  it("notes a visit to a saved page, never who made it", async () => {
    answerWith("page", savable({ seconds: 3600, visit: VISIT, bots: BOT_AGENT.source }));
    await ask("/archives/about");
    // Oculus counted that one itself.
    expect(visits()).toEqual([]);
    await ask("/archives/about", { referer: "https://www.Example.org/a?b=c" });
    await ask("/archives/about", { referer: `http://127.0.0.1:${String(port)}/archives/` });
    await ask("/archives/about", {
      "user-agent": "Googlebot/2.1 (+http://www.google.com/bot.html)",
    });
    await ask("/archives/about", { "sec-purpose": "prefetch" });
    expect(starts()).toBe(1);
    const d = new Date().toISOString().slice(0, 10);
    expect(visits()).toEqual([
      { d, visit: VISIT, from: "example.org" },
      { d, visit: VISIT },
    ]);
    expect(statSync(join(home, ".oculus-saved-visits")).mode & 0o077).toBe(0);
  });

  it("tells Oculus it saves pages, only for a request whose page it would", async () => {
    const told = () =>
      (JSON.parse(readFileSync(join(home, "seen.json"), "utf8")) as { pageCopies?: unknown })
        .pageCopies;
    answerWith("x");
    await ask("/archives/about");
    expect(told()).toBe(true);
    await ask("/archives/about", { cookie: "__Host-oculus_session=x" });
    expect(told()).toBe(false);
    expect(existsSync(join(cache, "archives"))).toBe(false);
  });
});
