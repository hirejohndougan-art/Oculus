import { spawn } from "node:child_process";
import {
  chmodSync,
  chownSync,
  lchownSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { privateTempFolder, privateTempParent } from "./desktop-folder.fixtures.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadSecretKeyring } from "@oculus/db";
import {
  desktopBackupSettings,
  appWindowArgs,
  browserCandidates,
  changeableByOthers,
  checkSettingsFolder,
  chooseDatabaseUrl,
  choosePort,
  DesktopError,
  ensureSettingsFolder,
  findAppBrowser,
  loadOrCreateSecretKey,
  anyFreePort,
  databaseLabel,
  instanceAnswers,
  instanceProof,
  finishUpdateBackups,
  noteUpdateBackup,
  pruneUpdateBackups,
  aclWriterIn,
  readSettingsAcceptances,
  updateBackupName,
  updateBackupTag,
  opensIn,
  readDesktopSettings,
  readLock,
  settingsFolder,
  windowsSettingsWarning,
  STARTING_LOCK_MS,
  takeLock,
  urlHasPassword,
  windowProfileFolder,
} from "./desktop.js";

let folder: string;
beforeEach(() => {
  folder = privateTempFolder("oculus-desktop-");
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

function codeOf(work: () => unknown): string | undefined {
  try {
    work();
  } catch (error) {
    if (error instanceof DesktopError) return error.code;
    throw error;
  }
  return undefined;
}

describe("settingsFolder", () => {
  it("uses APPDATA on Windows, Application Support on macOS and XDG elsewhere", () => {
    expect(
      settingsFolder("win32", { APPDATA: "C:\\Users\\a\\AppData\\Roaming" }, "C:\\Users\\a"),
    ).toBe(join("C:\\Users\\a\\AppData\\Roaming", "Oculus"));
    expect(settingsFolder("darwin", {}, "/Users/a")).toBe(
      "/Users/a/Library/Application Support/Oculus",
    );
    expect(settingsFolder("linux", {}, "/home/a")).toBe("/home/a/.config/oculus");
    expect(settingsFolder("linux", { XDG_CONFIG_HOME: "/xdg" }, "/home/a")).toBe("/xdg/oculus");
  });

  it("ignores a relative XDG_CONFIG_HOME, as the spec says", () => {
    expect(settingsFolder("linux", { XDG_CONFIG_HOME: "rel" }, "/home/a")).toBe(
      "/home/a/.config/oculus",
    );
  });

  it("takes OCULUS_DESKTOP_HOME first", () => {
    expect(settingsFolder("win32", { OCULUS_DESKTOP_HOME: "/given", APPDATA: "x" }, "/h")).toBe(
      "/given",
    );
  });

  it("warns on Windows when OCULUS_DESKTOP_HOME is outside %APPDATA% (S-050)", () => {
    const appData = "C:\\Users\\a\\AppData\\Roaming";
    const warn = (given: string | undefined, platform: NodeJS.Platform = "win32") =>
      windowsSettingsWarning(platform, { APPDATA: appData, OCULUS_DESKTOP_HOME: given });
    expect(warn("D:\\Shared\\Oculus")).toContain("outside your own AppData folder");
    expect(warn("C:\\Users\\a\\AppData\\Roaming-evil")).toBeDefined();
    expect(warn("C:\\Users\\a\\AppData\\Roaming\\..\\..\\Public")).toBeDefined();
    expect(warn("c:\\users\\A\\appdata\\roaming\\Oculus Test")).toBeUndefined();
    expect(warn(undefined)).toBeUndefined();
    expect(warn("/anywhere", "linux")).toBeUndefined();
    expect(windowsSettingsWarning("win32", { OCULUS_DESKTOP_HOME: "D:\\x" })).toBeDefined();
  });

  it("refuses when there is nowhere to keep settings", () => {
    expect(codeOf(() => settingsFolder("win32", {}, "C:\\h"))).toBe("no_settings_folder");
    expect(codeOf(() => settingsFolder("linux", {}, ""))).toBe("no_settings_folder");
  });

  it("makes the folder readable only by its owner", () => {
    const made = join(folder, "made", "here");
    ensureSettingsFolder(made);
    if (process.platform !== "win32") expect(statSync(made).mode & 0o077).toBe(0);
  });
});

describe("readDesktopSettings", () => {
  const write = (text: string) => {
    writeFileSync(join(folder, "desktop.json"), text);
  };

  it("is empty with no file", () => {
    expect(readDesktopSettings(folder)).toEqual({});
  });

  it("reads the database and the port", () => {
    write('{"databaseUrl":"postgresql://oculus@localhost:5432/oculus","port":4999}');
    expect(readDesktopSettings(folder)).toEqual({
      databaseUrl: "postgresql://oculus@localhost:5432/oculus",
      port: 4999,
    });
  });

  it("reads a file Notepad saved with a byte-order mark", () => {
    write('\uFEFF{"port":4999}');
    expect(readDesktopSettings(folder)).toEqual({ port: 4999 });
  });

  it("refuses a password in the address, without repeating it", () => {
    for (const url of [
      "postgresql://oculus:Invented-pw-77@localhost/oculus",
      "postgresql://oculus@localhost/oculus?password=Invented-pw-77",
    ]) {
      write(JSON.stringify({ databaseUrl: url }));
      let message = "";
      try {
        readDesktopSettings(folder);
      } catch (error) {
        message = (error as DesktopError).message;
        expect((error as DesktopError).code).toBe("password_in_settings");
      }
      expect(message).toContain("pgpass");
      expect(message).not.toContain("Invented-pw-77");
    }
  });

  it("refuses bad JSON, non-objects, unknown settings, bad ports and other addresses", () => {
    for (const [text, code] of [
      ["{", "settings_unreadable"],
      ["[1]", "settings_invalid"],
      ["null", "settings_invalid"],
      ['{"databaseURL":"postgresql://x"}', "settings_invalid"],
      ['{"port":80}', "settings_invalid"],
      ['{"port":4780.5}', "settings_invalid"],
      ['{"port":"4780"}', "settings_invalid"],
      ['{"databaseUrl":"mysql://x"}', "settings_invalid"],
      ['{"databaseUrl":7}', "settings_invalid"],
    ] as const) {
      write(text);
      expect(
        codeOf(() => readDesktopSettings(folder)),
        text,
      ).toBe(code);
    }
  });
});

describe("readDesktopSettings: publicPorts (T-071)", () => {
  const A = "4d6f5b1e-9c3a-4b7e-8f21-0a1b2c3d4e5f";
  const B = "5e7a6c2f-0d4b-4c8f-9a32-1b2c3d4e5f60";
  const write = (value: unknown) => {
    writeFileSync(join(folder, "desktop.json"), JSON.stringify({ publicPorts: value }));
  };

  it("reads site IDs to ports", () => {
    write({ [A]: 4781, [B]: 4782 });
    expect(readDesktopSettings(folder)).toEqual({ publicPorts: { [A]: 4781, [B]: 4782 } });
    write({});
    expect(readDesktopSettings(folder)).toEqual({ publicPorts: {} });
  });

  it("refuses anything but real site IDs to different ports from 1024 to 65535", () => {
    for (const value of [
      [4781],
      null,
      "4781",
      { "not-a-site": 4781 },
      { [A.toUpperCase()]: 4781 },
      { [A]: 80 },
      { [A]: 1023 },
      { [A]: 65_536 },
      { [A]: 4781.5 },
      { [A]: "4781" },
      { [A]: 4781, [B]: 4781 },
    ]) {
      write(value);
      expect(
        codeOf(() => readDesktopSettings(folder)),
        JSON.stringify(value),
      ).toBe("settings_invalid");
    }
  });
});

describe("urlHasPassword", () => {
  it("finds a password in either place, and none in a plain address", () => {
    expect(urlHasPassword("postgresql://a:b@h/d")).toBe(true);
    expect(urlHasPassword("postgresql://a@h/d?password=b")).toBe(true);
    expect(urlHasPassword("postgresql://a@h/d")).toBe(false);
    expect(urlHasPassword("not a url")).toBe(false);
  });
});

describe("chooseDatabaseUrl", () => {
  it("takes OCULUS_DATABASE_URL first, then the settings", () => {
    expect(
      chooseDatabaseUrl(
        { OCULUS_DATABASE_URL: "postgresql://e/d" },
        { databaseUrl: "postgresql://s/d" },
        folder,
      ),
    ).toBe("postgresql://e/d");
    expect(
      chooseDatabaseUrl({ OCULUS_DATABASE_URL: " " }, { databaseUrl: "postgresql://s/d" }, folder),
    ).toBe("postgresql://s/d");
  });

  it("explains how to set one up when there is none", () => {
    try {
      chooseDatabaseUrl({}, {}, folder);
      expect.unreachable();
    } catch (error) {
      expect((error as DesktopError).code).toBe("no_database");
      expect((error as DesktopError).message).toContain("npm run desktop:database");
      expect((error as DesktopError).message).toContain(join(folder, "desktop.json"));
    }
  });
});

describe("loadOrCreateSecretKey", () => {
  const platform = process.platform === "win32" ? "linux" : process.platform;

  it("makes a usable key once, readable only by its owner, and reuses it", () => {
    const first = loadOrCreateSecretKey(folder, {}, platform);
    expect(first.created).toBe(true);
    expect(() => loadSecretKeyring({ OCULUS_SECRET_KEY: first.key })).not.toThrow();
    const file = join(folder, "secret-key");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    const second = loadOrCreateSecretKey(folder, {}, platform);
    expect(second).toEqual({ key: first.key, created: false });
  });

  it("takes OCULUS_SECRET_KEY instead, and makes no file", () => {
    const key = "x".repeat(10);
    expect(loadOrCreateSecretKey(folder, { OCULUS_SECRET_KEY: key }, platform)).toEqual({
      key,
      created: false,
    });
    expect(existsSync(join(folder, "secret-key"))).toBe(false);
  });

  it("refuses a key file other people can read (POSIX)", () => {
    loadOrCreateSecretKey(folder, {}, "linux");
    chmodSync(join(folder, "secret-key"), 0o644);
    expect(codeOf(() => loadOrCreateSecretKey(folder, {}, "linux"))).toBe("secret_key_exposed");
  });

  it("refuses a key file that holds no usable key, without replacing it", () => {
    writeFileSync(join(folder, "secret-key"), "short\n", { mode: 0o600 });
    expect(codeOf(() => loadOrCreateSecretKey(folder, {}, platform))).toBe("secret_key_invalid");
    expect(readFileSync(join(folder, "secret-key"), "utf8")).toBe("short\n");
  });
});

describe("findAppBrowser", () => {
  it("takes OCULUS_DESKTOP_BROWSER first", () => {
    expect(findAppBrowser("linux", { OCULUS_DESKTOP_BROWSER: "/my/browser" }, () => false)).toBe(
      "/my/browser",
    );
  });

  it("prefers Edge, then Chrome, on Windows", () => {
    const env = { ProgramFiles: "C:\\PF", "ProgramFiles(x86)": "C:\\PF86", LOCALAPPDATA: "C:\\L" };
    const all = browserCandidates("win32", env);
    expect(all[0]).toBe(join("C:\\PF86", "Microsoft", "Edge", "Application", "msedge.exe"));
    const chrome = join("C:\\L", "Google", "Chrome", "Application", "chrome.exe");
    expect(findAppBrowser("win32", env, (p) => p === chrome)).toBe(chrome);
  });

  it("finds none when nothing is installed", () => {
    for (const platform of ["win32", "darwin", "linux"] as const) {
      expect(findAppBrowser(platform, {}, () => false)).toBeUndefined();
    }
  });
});

describe("appWindowArgs", () => {
  it("opens an app window with Oculus's own profile and no extensions", () => {
    const args = appWindowArgs("http://127.0.0.1:4780/", "/p/window");
    expect(args).toContain("--app=http://127.0.0.1:4780/");
    expect(args).toContain("--user-data-dir=/p/window");
    expect(args).toContain("--disable-extensions");
  });
});

describe("choosePort", () => {
  let busy: Server | undefined;
  afterEach(async () => {
    const server = busy;
    if (server !== undefined) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
    busy = undefined;
  });

  it("keeps a free port and moves off a taken one", async () => {
    busy = createServer();
    const taken = await new Promise<number>((resolve) => {
      busy?.listen(0, "127.0.0.1", () => {
        const address = busy?.address();
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
    const other = await choosePort(taken);
    expect(other).not.toBe(taken);
    expect(await choosePort(other)).toBe(other);
  });
});

/** A local HTTP server answering `/desktop/instance` with `answer(challenge)` after `delayMs`. */
async function instanceServer(
  answer: (challenge: string) => unknown,
  delayMs = 0,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createHttpServer((request, reply) => {
    const challenge = new URL(request.url ?? "/", "http://x").searchParams.get("challenge") ?? "";
    setTimeout(() => {
      reply.setHeader("content-type", "application/json");
      reply.end(JSON.stringify(answer(challenge)));
    }, delayMs);
  });
  const port = await new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address !== null ? address.port : 0);
    });
  });
  return {
    url: `http://127.0.0.1:${String(port)}/`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}

describe("the launcher lock", () => {
  const lockFile = () => join(folder, "desktop.lock");
  const write = (value: object) => {
    writeFileSync(lockFile(), JSON.stringify(value));
  };
  const token = "t".repeat(43);

  it("is taken once; a second start while the first is still starting is told so", async () => {
    const first = await takeLock(folder, "oculus on localhost");
    expect(first.kind).toBe("taken");
    if (process.platform !== "win32") expect(statSync(lockFile()).mode & 0o777).toBe(0o600);
    // Another process holding a fresh lock with no address yet: starting.
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    try {
      write({ pid: child.pid, token, database: "x", started: Date.now() });
      expect((await takeLock(folder, "x")).kind).toBe("starting");
      // The same lock, but older than a start can take: stale.
      write({ pid: child.pid, token, database: "x", started: Date.now() - STARTING_LOCK_MS - 1 });
      expect((await takeLock(folder, "x")).kind).toBe("taken");
    } finally {
      child.kill();
      await new Promise((resolve) => child.once("exit", resolve));
    }
  });

  it("treats a lock whose process lives but whose address doesn't answer as stale (a reused PID)", async () => {
    // PID 1 always lives (or answers EPERM); nothing listens on the address.
    const port = await anyFreePort();
    write({
      pid: 1,
      token,
      database: "x",
      started: Date.now(),
      url: `http://127.0.0.1:${String(port)}/`,
    });
    const outcome = await takeLock(folder, "x");
    expect(outcome.kind).toBe("taken");
  });

  it("treats a program on the lock's port that doesn't know the token as stale", async () => {
    const impostor = await instanceServer(() => ({ proof: "0".repeat(64) }));
    try {
      const url = impostor.url;
      write({ pid: 1, token, database: "x", started: Date.now(), url });
      expect(await instanceAnswers({ pid: 1, token, database: "x", started: 0, url })).toBe("no");
      expect((await takeLock(folder, "x")).kind).toBe("taken");
    } finally {
      await impostor.close();
    }
  });

  it("finds a running launcher only by a proof of its token", async () => {
    const real = await instanceServer((challenge) => ({ proof: instanceProof(token, challenge) }));
    try {
      const url = real.url;
      write({ pid: 1, token, database: "x", started: Date.now(), url });
      expect(await takeLock(folder, "x")).toEqual({
        kind: "running",
        lock: { pid: 1, token, database: "x", started: expect.any(Number) as number, url },
      });
    } finally {
      await real.close();
    }
  });

  it("never takes a live launcher that's slow to answer for a stale one", async () => {
    const slow = await instanceServer(
      (challenge) => ({ proof: instanceProof(token, challenge) }),
      1500,
    );
    try {
      write({ pid: 1, token, database: "x", started: Date.now(), url: slow.url });
      expect((await takeLock(folder, "x", Date.now, 200)).kind).toBe("busy");
      expect(readLock(folder)?.token).toBe(token);
    } finally {
      await slow.close();
    }
  });

  it("lets only one of two simultaneous starts take over a stale lock", async () => {
    const port = await anyFreePort();
    write({
      pid: 1,
      token,
      database: "x",
      started: Date.now(),
      url: `http://127.0.0.1:${String(port)}/`,
    });
    const outcomes = await Promise.all([
      takeLock(folder, "x"),
      takeLock(folder, "x"),
      takeLock(folder, "x"),
    ]);
    // Exactly one start ends up owning the lock; any other that briefly
    // took it finds it lost when it writes its address, and stops.
    const owners = outcomes.filter((o) => o.kind === "taken" && o.owned());
    expect(owners).toHaveLength(1);
    for (const o of outcomes) {
      if (o.kind === "taken" && o !== owners[0])
        expect(o.setUrl("http://127.0.0.1:2/")).toBe(false);
    }
    expect(outcomes.filter((o) => o.kind === "starting").length).toBeGreaterThanOrEqual(1);
  });

  it("ignores garbage and any address but 127.0.0.1", async () => {
    for (const text of [
      "{",
      "[]",
      JSON.stringify({ pid: 1, token, database: "x", started: 0, url: "http://evil.example/" }),
      JSON.stringify({ pid: 1, token: "short", database: "x", started: 0 }),
    ]) {
      writeFileSync(lockFile(), text);
      expect(readLock(folder), text).toBeUndefined();
    }
    expect((await takeLock(folder, "x")).kind).toBe("taken");
  });

  it("records the address, and releases only its own lock", async () => {
    const outcome = await takeLock(folder, "x");
    if (outcome.kind !== "taken") throw new Error(outcome.kind);
    expect(outcome.setUrl("http://127.0.0.1:4780/")).toBe(true);
    expect(readLock(folder)?.url).toBe("http://127.0.0.1:4780/");
    write({ pid: 1, token, database: "x", started: 0 });
    outcome.release();
    expect(existsSync(lockFile())).toBe(true);
    expect(outcome.setUrl("http://127.0.0.1:1/")).toBe(false);
    expect(readLock(folder)?.token).toBe(token);
  });
});

describe("databaseLabel", () => {
  it("names the database and host, never the password", () => {
    expect(databaseLabel("postgresql://o:Invented-pw-9@db.example:5433/oculus")).toBe(
      "oculus as o on db.example:5433",
    );
    expect(databaseLabel("postgresql://o@localhost/oculus?host=%2Ftmp%2Fs")).toBe(
      "oculus as o on /tmp/s",
    );
    expect(databaseLabel("postgresql://o@localhost/other?host=%2Ftmp%2Fs")).not.toBe(
      databaseLabel("postgresql://o@localhost/oculus?host=%2Ftmp%2Fs"),
    );
  });
});

describe("windowProfileFolder", () => {
  it("puts the window's profile in LOCALAPPDATA on Windows", () => {
    expect(windowProfileFolder("win32", { LOCALAPPDATA: "C:\\L" }, "C:\\R\\Oculus")).toBe(
      join("C:\\L", "Oculus", "window"),
    );
    expect(windowProfileFolder("linux", {}, "/h/.config/oculus")).toBe("/h/.config/oculus/window");
  });
});

describe("loadOrCreateSecretKey after a crash left the key file empty", () => {
  it("makes it again while nothing is sealed, and refuses once something is", () => {
    writeFileSync(join(folder, "secret-key"), "", { mode: 0o600 });
    expect(codeOf(() => loadOrCreateSecretKey(folder, {}, "linux", false))).toBe(
      "secret_key_invalid",
    );
    expect(loadOrCreateSecretKey(folder, {}, "linux", true).created).toBe(true);
  });
});

describe("loadOrCreateSecretKey with two-step set-ups in the database", () => {
  it("refuses to make a new key, which would lock everyone out", () => {
    expect(codeOf(() => loadOrCreateSecretKey(folder, {}, "linux", false))).toBe(
      "secret_key_missing",
    );
    expect(existsSync(join(folder, "secret-key"))).toBe(false);
    loadOrCreateSecretKey(folder, {}, "linux", true);
    expect(loadOrCreateSecretKey(folder, {}, "linux", false).created).toBe(false);
  });
});

describe("checkSettingsFolder (S-034c item 5)", () => {
  const posix = process.platform !== "win32";
  const me = (): number => statSync(folder).uid;
  /**
   * Makes `path` belong to someone else, as far as the check can tell:
   * root really gives it away; anyone else asks the check about another
   * user id. Returns the user id to check with.
   */
  function givenAway(path: string): number {
    if (process.getuid?.() === 0) {
      chownSync(path, 65_534, 65_534);
      return 0;
    }
    return me() + 1;
  }

  it.runIf(posix)("accepts a folder, desktop.json and key only this person can change", () => {
    writeFileSync(join(folder, "desktop.json"), "{}\n", { mode: 0o600 });
    writeFileSync(join(folder, "secret-key"), "x\n", { mode: 0o600 });
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "linux", me());
      }),
    ).toBeUndefined();
  });

  it.runIf(posix)("refuses a folder others can write to", () => {
    chmodSync(folder, 0o777);
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "linux", me());
      }),
    ).toBe("settings_exposed");
    chmodSync(folder, 0o770);
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "linux", me());
      }),
    ).toBe("settings_exposed");
    // A sticky bit doesn't help the folder itself: others could add files to it.
    chmodSync(folder, 0o1777);
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "linux", me());
      }),
    ).toBe("settings_exposed");
    chmodSync(folder, 0o755);
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "linux", me());
      }),
    ).toBeUndefined();
  });

  it.runIf(posix)("refuses a desktop.json or key others can change", () => {
    const settings = join(folder, "desktop.json");
    writeFileSync(settings, "{}\n");
    chmodSync(settings, 0o666);
    let error: unknown;
    try {
      checkSettingsFolder(folder, "linux", me());
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DesktopError);
    expect((error as DesktopError).message).toContain(settings);
    chmodSync(settings, 0o600);
    const key = join(folder, "secret-key");
    writeFileSync(key, "x\n");
    chmodSync(key, 0o620);
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "linux", me());
      }),
    ).toBe("settings_exposed");
  });

  it.runIf(posix)("names the path that is the problem and the remedy that fits it", () => {
    const messageOf = (run: () => void): string => {
      try {
        run();
      } catch (error) {
        return error instanceof DesktopError ? error.message : "";
      }
      return "";
    };
    // A folder above the settings: the remedy names that folder, not the settings.
    const inside = join(folder, "it's shared", "oculus");
    mkdirSync(inside, { recursive: true, mode: 0o700 });
    chmodSync(join(folder, "it's shared"), 0o777);
    const mode = messageOf(() => {
      checkSettingsFolder(inside, "linux", me());
    });
    expect(mode).toContain(`chmod go-w '${join(folder, "it'\\''s shared")}'`);
    expect(mode).not.toContain("chown");
    chmodSync(join(folder, "it's shared"), 0o700);
    // Another account's: changing the mode wouldn't help.
    const settings = join(inside, "desktop.json");
    writeFileSync(settings, "{}\n", { mode: 0o600 });
    const uid = givenAway(settings);
    const owner = messageOf(() => {
      checkSettingsFolder(inside, "linux", uid);
    });
    expect(owner).toContain("belongs to another account");
    expect(owner).toContain("chown");
    expect(owner).not.toContain("chmod");
  });

  it.runIf(posix)("refuses a folder or file that belongs to another account", () => {
    const settings = join(folder, "desktop.json");
    writeFileSync(settings, "{}\n", { mode: 0o600 });
    const uid = givenAway(settings);
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "linux", uid);
      }),
    ).toBe("settings_exposed");
  });

  it.runIf(posix)(
    "refuses a folder inside one others can write to, unless it is sticky (as /tmp)",
    () => {
      const shared = join(folder, "shared");
      const inside = join(shared, "oculus");
      mkdirSync(inside, { recursive: true, mode: 0o700 });
      chmodSync(shared, 0o777);
      expect(
        codeOf(() => {
          checkSettingsFolder(inside, "linux", me());
        }),
      ).toBe("settings_exposed");
      chmodSync(shared, 0o1777);
      expect(
        codeOf(() => {
          checkSettingsFolder(inside, "linux", me());
        }),
      ).toBeUndefined();
    },
  );

  it.runIf(posix)(
    "gives the tests a folder nobody else can change, whatever the temporary folder's mode (S-100)",
    () => {
      const open = join(folder, "open");
      const sticky = join(folder, "sticky");
      const fallback = join(folder, "fallback", "tmp");
      mkdirSync(open);
      mkdirSync(sticky);
      chmodSync(open, 0o777);
      chmodSync(sticky, 0o1777);
      // A sticky temporary folder (as /tmp) or a private one is used as it is.
      expect(privateTempParent(sticky, fallback, me())).toBe(sticky);
      expect(privateTempParent(folder, fallback, me())).toBe(folder);
      expect(existsSync(fallback)).toBe(false);
      // One open to everyone without the sticky bit isn't: the fallback is
      // made, for its owner only, and a settings folder in it passes.
      expect(privateTempParent(open, fallback, me())).toBe(fallback);
      expect(statSync(fallback).mode & 0o777).toBe(0o700);
      const inside = join(fallback, "oculus");
      mkdirSync(inside, { mode: 0o700 });
      expect(
        codeOf(() => {
          checkSettingsFolder(inside, "linux", me());
        }),
      ).toBeUndefined();
      // Nothing is left behind by the look.
      expect(readdirSync(open)).toEqual([]);
      expect(readdirSync(sticky)).toEqual([]);
      // With no safe place at all, one plain message.
      const alsoOpen = join(open, "fallback");
      mkdirSync(alsoOpen);
      chmodSync(alsoOpen, 0o777);
      expect(() => privateTempParent(open, alsoOpen, me())).toThrow(
        /need a folder nobody else on this computer can change.*Set TMPDIR/,
      );
    },
  );

  it.runIf(posix)("follows a symbolic link to where the file really is", () => {
    const elsewhere = join(folder, "elsewhere");
    mkdirSync(elsewhere, { mode: 0o700 });
    const real = join(elsewhere, "desktop.json");
    writeFileSync(real, "{}\n", { mode: 0o600 });
    const inside = join(folder, "oculus");
    mkdirSync(inside, { mode: 0o700 });
    symlinkSync(real, join(inside, "desktop.json"));
    expect(
      codeOf(() => {
        checkSettingsFolder(inside, "linux", me());
      }),
    ).toBeUndefined();
    chmodSync(elsewhere, 0o777);
    expect(
      codeOf(() => {
        checkSettingsFolder(inside, "linux", me());
      }),
    ).toBe("settings_exposed");
    expect(changeableByOthers(join(inside, "desktop.json"), me())).toContain(elsewhere);
  });

  it("has nothing to check for a missing folder, or on Windows", () => {
    expect(
      codeOf(() => {
        checkSettingsFolder(join(folder, "missing"), "linux", 1000);
      }),
    ).toBeUndefined();
    if (posix) chmodSync(folder, 0o777);
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "win32", 1000);
      }),
    ).toBeUndefined();
  });
});

describe("checkSettingsFolder: links on the way, and a check that can't be made (S-088)", () => {
  const posix = process.platform !== "win32";
  const me = (): number => statSync(folder).uid;
  const codeOf = (run: () => void): string => {
    try {
      run();
    } catch (error) {
      return error instanceof DesktopError ? error.code : "threw";
    }
    return "passed";
  };

  it.runIf(posix)(
    "refuses a link that sits in a folder others can change, however safe its target",
    () => {
      const real = join(folder, "real");
      mkdirSync(real, { mode: 0o700 });
      writeFileSync(join(real, "desktop.json"), "{}\n", { mode: 0o600 });
      const shared = join(folder, "shared");
      mkdirSync(shared);
      chmodSync(shared, 0o777);
      const link = join(shared, "oculus");
      symlinkSync(real, link);
      // The place it points to is fine on its own.
      expect(
        codeOf(() => {
          checkSettingsFolder(real, "linux", me());
        }),
      ).toBe("passed");
      // Through the link: whoever can write to `shared` can point it elsewhere.
      let message = "";
      try {
        checkSettingsFolder(link, "linux", me());
      } catch (error) {
        message = error instanceof DesktopError ? `${error.code}: ${error.message}` : "threw";
      }
      expect(message).toContain("settings_exposed");
      expect(message).toContain(shared);
      // A link one level further in is found too (a link to a link).
      const second = join(folder, "second");
      symlinkSync(link, second);
      expect(
        codeOf(() => {
          checkSettingsFolder(second, "linux", me());
        }),
      ).toBe("settings_exposed");
      // With the sticky bit nobody else can replace this person's link.
      chmodSync(shared, 0o1777);
      expect(
        codeOf(() => {
          checkSettingsFolder(link, "linux", me());
        }),
      ).toBe("passed");
      // Nor is a relative link in a private folder refused.
      chmodSync(shared, 0o700);
      const relative = join(folder, "relative");
      symlinkSync("real", relative);
      expect(
        codeOf(() => {
          checkSettingsFolder(relative, "linux", me());
        }),
      ).toBe("passed");
    },
  );

  it.runIf(posix && process.getuid?.() === 0)("refuses a link another account owns", () => {
    const real = join(folder, "real");
    mkdirSync(real, { mode: 0o700 });
    const link = join(folder, "theirs");
    symlinkSync(real, link);
    lchownSync(link, 65_534, 65_534);
    expect(
      codeOf(() => {
        checkSettingsFolder(link, "linux", 0);
      }),
    ).toBe("settings_exposed");
  });

  it.runIf(posix)("gives up, as the system does, on links that go round in circles", () => {
    const real = join(folder, "real");
    mkdirSync(real, { mode: 0o700 });
    const a = join(folder, "a");
    const b = join(folder, "b");
    symlinkSync(b, a);
    symlinkSync(a, b);
    expect(changeableByOthersThrows(join(a, "x"))).toBe("ELOOP");
  });

  it("says it couldn't check, and doesn't start, when the file system fails during the check", () => {
    writeFileSync(join(folder, "desktop.json"), "{}\n", { mode: 0o600 });
    const failing = (code: string) => (): undefined => {
      throw Object.assign(new Error("invented failure"), { code });
    };
    let message = "";
    try {
      checkSettingsFolder(folder, "linux", 1000, failing("EACCES"));
    } catch (error) {
      message = error instanceof DesktopError ? `${error.code}: ${error.message}` : "threw";
    }
    expect(message).toContain("settings_unchecked");
    expect(message).toContain("EACCES");
    expect(message).toContain(folder);
    expect(message).not.toContain("invented failure");
    // Gone between the look and the check: nothing to refuse.
    expect(
      codeOf(() => {
        checkSettingsFolder(folder, "linux", 1000, failing("ENOENT"));
      }),
    ).toBe("passed");
  });
});

function changeableByOthersThrows(path: string): string {
  try {
    // As whoever runs the test: as root (0), a link this account owns is
    // refused as another account's before the loop is ever reached.
    changeableByOthers(path, statSync(folder).uid);
  } catch (error) {
    return String((error as NodeJS.ErrnoException).code);
  }
  return "no error";
}

describe("pruneUpdateBackups (S-034c item 13)", () => {
  // Named for one database (S-088b): the label X's tag, as the launcher names them.
  const name = (month: number): string =>
    `before-update-2026-${String(month).padStart(2, "0")}-01T00-00-00-000Z-${updateBackupTag("oculus as me on localhost")}.oculus-backup`;

  it("keeps the newest, by the time in the name, and removes the rest", () => {
    for (const month of [3, 1, 2, 5, 4]) writeFileSync(join(folder, name(month)), "x");
    expect(pruneUpdateBackups(folder, 2).sort()).toEqual([name(1), name(2), name(3)]);
    expect(readdirSync(folder).sort()).toEqual([name(4), name(5)]);
  });

  it("never touches other names, folders or symbolic links", () => {
    for (const month of [1, 2, 3]) writeFileSync(join(folder, name(month)), "x");
    const others = [
      "my-backup.oculus-backup",
      "before-update-2025-12-01T00-00-00-000Z.oculus-backup.tmp",
      "before-update-renamed.oculus-backup",
    ];
    for (const other of others) writeFileSync(join(folder, other), "x");
    mkdirSync(join(folder, name(0)));
    const target = join(folder, "target");
    writeFileSync(target, "x");
    symlinkSync(target, join(folder, "before-update-2025-11-01T00-00-00-000Z.oculus-backup"));
    expect(pruneUpdateBackups(folder, 1).sort()).toEqual([name(1), name(2)]);
    const left = readdirSync(folder);
    for (const other of [...others, name(0), name(3), "target"]) expect(left).toContain(other);
    expect(left).toContain("before-update-2025-11-01T00-00-00-000Z.oculus-backup");
  });

  it("always keeps the backup just made, and at least one", () => {
    for (const month of [1, 2, 3]) writeFileSync(join(folder, name(month)), "x");
    expect(pruneUpdateBackups(folder, 0, name(1)).sort()).toEqual([name(2)]);
    expect(readdirSync(folder).sort()).toEqual([name(1), name(3)]);
  });

  it("does nothing for a missing folder", () => {
    expect(pruneUpdateBackups(join(folder, "missing"), 5)).toEqual([]);
  });

  // From S-034c's reviews: migrations commit one file at a time, so each
  // retry of a failing update backed up a half-updated database and pruned;
  // after `keep` retries the backup of the database as it was had gone.
  const NOTE = "update-not-finished";
  const X = "oculus as me on localhost";
  const noted = (): string => readFileSync(join(folder, NOTE), "utf8").split("\n")[0] ?? "";

  it("keeps the backup made before an update's first try, however many retries it took", () => {
    writeFileSync(join(folder, name(1)), "an earlier update");
    // The first try: its backup is noted. Nothing is pruned while it fails.
    writeFileSync(join(folder, name(2)), "the database as it was");
    noteUpdateBackup(folder, name(2), X);
    for (const month of [3, 4, 5, 6]) {
      writeFileSync(join(folder, name(month)), "half updated");
      noteUpdateBackup(folder, name(month), X);
    }
    expect(noted()).toBe(name(2));
    // The update goes in at last.
    expect(finishUpdateBackups(folder, 2, X, name(6)).sort()).toEqual([name(1), name(3), name(4)]);
    expect(readdirSync(folder).sort()).toEqual([name(2), name(5), name(6)]);
    // The next update starts its own note.
    writeFileSync(join(folder, name(7)), "x");
    noteUpdateBackup(folder, name(7), X);
    expect(noted()).toBe(name(7));
    expect(finishUpdateBackups(folder, 2, X, name(7)).sort()).toEqual([name(2), name(5)]);
    expect(readdirSync(folder).sort()).toEqual([name(6), name(7)]);
  });

  it("an update finished by hand takes the note away, and a start with nothing to update prunes nothing", () => {
    for (const month of [1, 2, 3]) writeFileSync(join(folder, name(month)), "x");
    expect(finishUpdateBackups(folder, 1, X)).toEqual([]);
    expect(readdirSync(folder).sort()).toEqual([name(1), name(2), name(3)]);
    noteUpdateBackup(folder, name(1), X);
    expect(finishUpdateBackups(folder, 1, X).sort()).toEqual([name(2)]);
    expect(readdirSync(folder).sort()).toEqual([name(1), name(3)]);
  });

  it("with backups turned off, a finished update still takes the note away and removes no backup", () => {
    for (const month of [1, 2, 3]) writeFileSync(join(folder, name(month)), "x");
    noteUpdateBackup(folder, name(1), X);
    // As the launcher calls it when "backupBeforeUpdate" is false.
    expect(finishUpdateBackups(folder, Number.MAX_SAFE_INTEGER, X)).toEqual([]);
    expect(readdirSync(folder).sort()).toEqual([name(1), name(2), name(3)]);
    // So the next update's first backup is noted, not mistaken for a retry's.
    noteUpdateBackup(folder, name(3), X);
    expect(noted()).toBe(name(3));
  });

  it("a note cut short, empty, or naming a backup that is gone is replaced by the next try's", () => {
    for (const month of [1, 2]) writeFileSync(join(folder, name(month)), "x");
    for (const broken of ["", "before-update-2026", `${name(9)}\n${X}\n`]) {
      writeFileSync(join(folder, NOTE), broken);
      noteUpdateBackup(folder, name(1), X);
      expect(noted()).toBe(name(1));
      rmSync(join(folder, NOTE));
    }
  });

  it("an unusable note prunes nothing, removes nothing but itself, and never follows a link", () => {
    for (const month of [1, 2, 3]) writeFileSync(join(folder, name(month)), "x");
    writeFileSync(join(folder, "mine.oculus-backup"), "x");
    const all = [name(1), name(2), name(3), "mine.oculus-backup"].sort();
    // Naming something that isn't the launcher's.
    writeFileSync(join(folder, NOTE), "../mine.oculus-backup\n");
    expect(finishUpdateBackups(folder, 1, X, name(3))).toEqual([]);
    expect(readdirSync(folder).sort()).toEqual(all);
    // A link: removed itself, its target untouched, nothing pruned.
    symlinkSync(join(folder, name(1)), join(folder, NOTE));
    expect(finishUpdateBackups(folder, 1, X)).toEqual([]);
    expect(readdirSync(folder).sort()).toEqual(all);
    // A folder can't be removed or replaced: nothing is ever pruned past it.
    mkdirSync(join(folder, NOTE));
    writeFileSync(join(folder, NOTE, "kept"), "x");
    noteUpdateBackup(folder, name(3), X);
    expect(finishUpdateBackups(folder, 1, X, name(3))).toEqual([]);
    expect(readdirSync(folder).sort()).toEqual([...all, NOTE].sort());
    expect(readdirSync(join(folder, NOTE))).toEqual(["kept"]);
  });

  it("another database's unfinished update keeps its note and its first backup", () => {
    for (const month of [1, 2, 3, 4]) writeFileSync(join(folder, name(month)), "x");
    noteUpdateBackup(folder, name(1), X);
    const other = "another as me on localhost";
    // A start on an up-to-date database changes nothing.
    expect(finishUpdateBackups(folder, 1, other)).toEqual([]);
    expect(noted()).toBe(name(1));
    // An update of the other database prunes only its own backups (S-088b:
    // each database keeps its own count), never X's, and not X's way back.
    expect(finishUpdateBackups(folder, 1, other, name(4))).toEqual([]);
    expect(noted()).toBe(name(1));
    expect(readdirSync(folder).sort()).toEqual([name(1), name(2), name(3), name(4), NOTE].sort());
  });

  it("reads keepUpdateBackups from desktop.json, a whole number from 1 to 1000", () => {
    writeFileSync(join(folder, "desktop.json"), JSON.stringify({ keepUpdateBackups: 3 }));
    expect(readDesktopSettings(folder).keepUpdateBackups).toBe(3);
    for (const bad of [0, 1001, 2.5, "3", null]) {
      writeFileSync(join(folder, "desktop.json"), JSON.stringify({ keepUpdateBackups: bad }));
      expect(codeOf(() => readDesktopSettings(folder))).toBe("settings_invalid");
    }
  });

  it("reads updateFromGitHub from desktop.json, true or false", () => {
    writeFileSync(join(folder, "desktop.json"), JSON.stringify({ updateFromGitHub: false }));
    expect(readDesktopSettings(folder).updateFromGitHub).toBe(false);
    for (const bad of [0, "false", null]) {
      writeFileSync(join(folder, "desktop.json"), JSON.stringify({ updateFromGitHub: bad }));
      expect(codeOf(() => readDesktopSettings(folder))).toBe("settings_invalid");
    }
  });
});

describe("update backups per database (S-088b item 4)", () => {
  const A = "oculus as me on localhost";
  const B = "archive as me on /var/run/postgresql";
  const named = (month: number, database: string | undefined): string =>
    `before-update-2026-${String(month).padStart(2, "0")}-01T00-00-00-000Z${database === undefined ? "" : `-${updateBackupTag(database)}`}.oculus-backup`;

  it("names a backup by its time and a tag of its database, never the address", () => {
    const at = new Date("2026-12-01T04:05:06.789Z");
    const made = updateBackupName(at, "oculus as alice on db.example.test:5432");
    expect(made).toMatch(/^before-update-2026-12-01T04-05-06-789Z-[0-9a-f]{12}\.oculus-backup$/);
    expect(made).not.toContain("alice");
    expect(made).not.toContain("example");
    expect(updateBackupTag(A)).toBe(updateBackupTag(A));
    expect(updateBackupTag(A)).not.toBe(updateBackupTag(B));
  });

  it("keeps each database's own count, and never prunes another's or an untagged backup", () => {
    for (const month of [1, 2, 3, 4]) {
      writeFileSync(join(folder, named(month, A)), "a");
      writeFileSync(join(folder, named(month, B)), "b");
      writeFileSync(join(folder, named(month, undefined)), "from before S-088b");
    }
    expect(finishUpdateBackups(folder, 2, A, named(4, A)).sort()).toEqual(
      [named(1, A), named(2, A)].sort(),
    );
    const left = readdirSync(folder);
    for (const month of [1, 2, 3, 4]) {
      expect(left).toContain(named(month, B));
      expect(left).toContain(named(month, undefined));
    }
    expect(pruneUpdateBackups(folder, 1, undefined, [], B).sort()).toEqual(
      [named(1, B), named(2, B), named(3, B)].sort(),
    );
    expect(readdirSync(folder)).toContain(named(4, A));
  });

  it("keeps another database's unfinished update's backup, and prunes only its own", () => {
    for (const month of [1, 2, 3]) {
      writeFileSync(join(folder, named(month, A)), "a");
      writeFileSync(join(folder, named(month, B)), "b");
    }
    noteUpdateBackup(folder, named(1, B), B);
    expect(finishUpdateBackups(folder, 1, A, named(3, A)).sort()).toEqual(
      [named(1, A), named(2, A)].sort(),
    );
    expect(readdirSync(folder)).toContain(named(1, B));
    expect(readFileSync(join(folder, "update-not-finished"), "utf8")).toContain(named(1, B));
  });
});

describe("the settings check: groups, drives without permissions, access lists (S-088b)", () => {
  const posix = process.platform !== "win32";
  const root = process.getuid?.() === 0;
  const me = (): number => statSync(folder).uid;
  const outcome = (run: () => unknown): string => {
    try {
      run();
    } catch (error) {
      return error instanceof DesktopError ? `${error.code}: ${error.message}` : "threw";
    }
    return "passed";
  };
  /** An accept file in its own folder, as the administrator would write it. */
  function acceptFile(lines: string): string {
    const dir = join(folder, "etc-oculus");
    mkdirSync(dir, { recursive: true, mode: 0o755 });
    const file = join(dir, "desktop-settings-accept");
    writeFileSync(file, lines, { mode: 0o644 });
    return file;
  }
  /** No accept file: the default check. */
  const NONE = "/nonexistent/oculus-test/desktop-settings-accept";

  it.runIf(posix)("says what to do about a folder only its group can change", () => {
    const settings = join(folder, "settings");
    mkdirSync(settings, { mode: 0o700 });
    chmodSync(settings, 0o770);
    const said = outcome(() => checkSettingsFolder(settings, "linux", me(), undefined, NONE));
    expect(said).toContain("settings_exposed");
    expect(said).toContain("members of its group");
    expect(said).toContain("chmod g-w");
    expect(said).toContain("/etc/oculus/desktop-settings-accept");
    // Still refused by default: the safest answer until John says otherwise (Q-25).
    chmodSync(settings, 0o750);
    expect(outcome(() => checkSettingsFolder(settings, "linux", me(), undefined, NONE))).toBe(
      "passed",
    );
  });

  it.runIf(posix && root)(
    "accepts exactly the path the administrator named, for what they named it, and says so every time",
    () => {
      const settings = join(folder, "on-a-shared-group");
      mkdirSync(settings, { mode: 0o700 });
      chmodSync(settings, 0o770);
      const file = acceptFile(`# Accepted by the administrator\ngroup ${settings}\n`);
      expect(readSettingsAcceptances(file)).toEqual([{ kind: "group", path: settings }]);
      let notes: readonly string[] = [];
      expect(
        outcome(() => {
          notes = checkSettingsFolder(settings, "linux", me(), undefined, file);
        }),
      ).toBe("passed");
      expect(notes).toHaveLength(1);
      expect(notes[0]).toContain(settings);
      expect(notes[0]).toContain(file);
      // `group` doesn't cover writing by everyone.
      chmodSync(settings, 0o777);
      expect(
        outcome(() => checkSettingsFolder(settings, "linux", me(), undefined, file)),
      ).toContain("settings_exposed");
      // `no-permissions` does (a FAT or exFAT drive shows every file as 777).
      writeFileSync(file, `no-permissions ${settings}\n`);
      expect(outcome(() => checkSettingsFolder(settings, "linux", me(), undefined, file))).toBe(
        "passed",
      );
      // The files inside are judged on their own: a desktop.json others can
      // write to, not named, is still refused.
      const json = join(settings, "desktop.json");
      writeFileSync(json, "{}\n", { mode: 0o666 });
      chmodSync(json, 0o666);
      expect(
        outcome(() => checkSettingsFolder(settings, "linux", me(), undefined, file)),
      ).toContain(json);
      rmSync(json);
      // Naming the folder above, or a path below, accepts nothing here.
      writeFileSync(file, `no-permissions ${folder}\nno-permissions ${json}\n`);
      expect(
        outcome(() => checkSettingsFolder(settings, "linux", me(), undefined, file)),
      ).toContain("settings_exposed");
    },
  );

  it.runIf(posix && root)(
    "ignores an accept file that anyone but root owns or could change (the attack)",
    () => {
      const settings = join(folder, "exposed");
      mkdirSync(settings, { mode: 0o700 });
      chmodSync(settings, 0o777);
      const file = acceptFile(`no-permissions ${settings}\n`);
      expect(readSettingsAcceptances(file)).toHaveLength(1);
      const refused = (): string =>
        outcome(() => checkSettingsFolder(settings, "linux", me(), undefined, file));
      // Written by someone else (not root).
      chownSync(file, 65_534, 65_534);
      expect(readSettingsAcceptances(file)).toEqual([]);
      expect(refused()).toContain("settings_exposed");
      chownSync(file, 0, 0);
      // Root's, but others could change it, or the folder holding it.
      chmodSync(file, 0o664);
      expect(refused()).toContain("settings_exposed");
      chmodSync(file, 0o644);
      chmodSync(join(folder, "etc-oculus"), 0o777);
      expect(refused()).toContain("settings_exposed");
      chmodSync(join(folder, "etc-oculus"), 0o755);
      // A link to a root-owned file, in a folder someone else owns.
      const theirs = join(folder, "theirs");
      mkdirSync(theirs, { mode: 0o755 });
      chownSync(theirs, 65_534, 65_534);
      // A link to root's folder, in a folder someone else owns: they could
      // point it at a folder of their own after the check.
      const link = join(theirs, "etc-link");
      symlinkSync(join(folder, "etc-oculus"), link);
      expect(readSettingsAcceptances(join(link, "desktop-settings-accept"))).toEqual([]);
      chownSync(theirs, 0, 0);
      expect(readSettingsAcceptances(join(link, "desktop-settings-accept"))).toHaveLength(1);
      // The file itself a link: never read.
      const fileLink = join(folder, "etc-oculus", "accept-link");
      symlinkSync(file, fileLink);
      expect(readSettingsAcceptances(fileLink)).toEqual([]);
      // As written by root, it is used.
      expect(refused()).toBe("passed");
    },
  );

  it.runIf(posix && root)("never accepts a path another account owns", () => {
    const settings = join(folder, "someone-elses");
    mkdirSync(settings, { mode: 0o755 });
    chownSync(settings, 65_534, 65_534);
    const file = acceptFile(`no-permissions ${settings}\ngroup ${settings}\n`);
    expect(outcome(() => checkSettingsFolder(settings, "linux", 0, undefined, file))).toContain(
      "belongs to another account",
    );
  });

  it("reads the access list entries that let someone else change a path (macOS)", () => {
    const listing = [
      "drwx------+ 5 alice  staff  160 Dec  1 04:00 /Users/alice/Library/Application Support/Oculus",
      " 0: group:everyone deny delete",
      " 1: user:alice allow add_file,delete_child",
      " 2: group:staff allow list,search,readattr",
      "",
    ].join("\n");
    expect(aclWriterIn(listing, "alice")).toBeUndefined();
    expect(aclWriterIn(`${listing} 3: user:bob allow list,add_file,search\n`, "alice")).toBe(
      "user:bob",
    );
    expect(aclWriterIn(" 0: group:staff inherited allow write,append\n", "alice")).toBe(
      "group:staff",
    );
    // Names with spaces, as a Windows domain's groups have (S-1869).
    expect(aclWriterIn(" 0: group:ARCHIVE\\Domain Users allow write\n", "alice")).toBe(
      "group:ARCHIVE\\Domain Users",
    );
    expect(aclWriterIn(" 0: group:Office Staff inherited deny write\n", "alice")).toBeUndefined();
    expect(aclWriterIn(" 0: group:everyone deny write,delete\n", "alice")).toBeUndefined();
    expect(aclWriterIn("-rw-------  1 alice  staff  2 Dec  1 04:00 desktop.json\n", "alice")).toBe(
      undefined,
    );
  });

  it.runIf(posix)("refuses a path whose access list lets someone else change it (macOS)", () => {
    writeFileSync(join(folder, "secret-key"), "x\n", { mode: 0o600 });
    const key = join(folder, "secret-key");
    const aclOn = (target: string) => (path: string) => (path === target ? "user:bob" : undefined);
    const said = outcome(() =>
      checkSettingsFolder(folder, "darwin", me(), undefined, NONE, aclOn(key)),
    );
    expect(said).toContain("settings_exposed");
    expect(said).toContain("access list");
    expect(said).toContain("chmod -N");
    // On a folder above the settings too, unless it has the sticky bit.
    const above = join(folder, "above");
    const settings = join(above, "oculus");
    mkdirSync(settings, { recursive: true, mode: 0o700 });
    expect(
      outcome(() => checkSettingsFolder(settings, "darwin", me(), undefined, NONE, aclOn(above))),
    ).toContain(above);
    chmodSync(above, 0o1755);
    expect(
      outcome(() => checkSettingsFolder(settings, "darwin", me(), undefined, NONE, aclOn(above))),
    ).toBe("passed");
    // An administrator's acceptance never covers an access list.
    if (root) {
      const file = acceptFile(`no-permissions ${key}\n`);
      expect(
        outcome(() => checkSettingsFolder(folder, "darwin", me(), undefined, file, aclOn(key))),
      ).toContain("access list");
    }
  });
});

describe("scheduled backups on this computer (S-3750)", () => {
  const app = "postgresql://oculus_app@localhost:5432/oculus";
  const owner = "postgresql://oculus_owner@localhost:5432/oculus";

  it("use the owner's address the launcher has, unless one is set by hand", () => {
    expect(desktopBackupSettings({}, app, owner)).toEqual({
      OCULUS_DATABASE_URL: app,
      OCULUS_BACKUP_DATABASE_URL: owner,
    });
    const hand = { OCULUS_BACKUP_DATABASE_URL: "postgresql://other@localhost/oculus" };
    expect({ ...hand, ...desktopBackupSettings(hand, app, owner) }).toMatchObject(hand);
  });

  it("leave it to the Backups tab when there is none", () => {
    expect(desktopBackupSettings({}, app, undefined)).toEqual({ OCULUS_DATABASE_URL: app });
  });
});

describe("asking for the password on this computer (S-3760)", () => {
  it("is off unless desktop.json turns it on, and takes only true or false", () => {
    const folder = privateTempFolder("oculus-desktop-asks-");
    try {
      const file = join(folder, "desktop.json");
      expect(readDesktopSettings(folder).askForPassword).toBeUndefined();
      writeFileSync(file, JSON.stringify({ askForPassword: true }));
      expect(readDesktopSettings(folder).askForPassword).toBe(true);
      writeFileSync(file, JSON.stringify({ askForPassword: "yes" }));
      expect(() => readDesktopSettings(folder)).toThrow(/askForPassword/);
      // S-3790: no account, and where it opens (the person's browser unless told).
      writeFileSync(file, JSON.stringify({ noAccount: true, openIn: "window" }));
      const settings = readDesktopSettings(folder);
      expect(settings.noAccount).toBe(true);
      expect(opensIn({}, {})).toBe("browser");
      expect(opensIn({}, settings)).toBe("window");
      expect(opensIn({ OCULUS_DESKTOP_OPEN_IN: "browser" }, settings)).toBe("browser");
      for (const wrong of [{ noAccount: 1 }, { openIn: "tab" }]) {
        writeFileSync(file, JSON.stringify(wrong));
        expect(() => readDesktopSettings(folder)).toThrow(/noAccount|openIn/);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
