// The icon beside Windows's clock (S-3790): what the launcher hears from its
// script. The script itself is checked on a real Windows by
// scripts/windows-window-check.mjs.
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { openInFront, startTrayWith, trayArgs } from "./desktop-tray.js";

const ADDRESS = "http://127.0.0.1:4780/";

class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough();
  killed = false;
  kill(): boolean {
    this.killed = true;
    this.emit("exit", null);
    return true;
  }
}

function made(readyWithinMs?: number) {
  const child = new FakeChild();
  const started = startTrayWith(
    () => child as unknown as ChildProcess,
    readyWithinMs,
  )({ address: ADDRESS, open: true });
  return { child, started };
}

describe("the icon beside the clock", () => {
  it("runs files that are there, with the address and who started it", () => {
    const args = trayArgs(ADDRESS, true, 1234);
    for (const name of ["-File", "-Icon"]) {
      expect(existsSync(args[args.indexOf(name) + 1] ?? "")).toBe(true);
    }
    expect(args[args.indexOf("-Address") + 1]).toBe(ADDRESS);
    expect(args[args.indexOf("-Launcher") + 1]).toBe("1234");
    expect(args).toContain("-OpenNow");
    expect(trayArgs(ADDRESS, false, 1)).not.toContain("-OpenNow");
  });

  it("is there once its script says so, and says when Stop Oculus was chosen", async () => {
    const { child, started } = made();
    child.stdout.write("ready\r\nopened\r\n");
    const tray = await started;
    child.stdout.write("stop\r\n");
    expect(await tray?.ended).toBe("stop");
    tray?.close();
    expect(child.killed).toBe(true);
  });

  it("says when it went by itself", async () => {
    const { child, started } = made();
    child.stdout.write("ready\n");
    const tray = await started;
    child.emit("exit", 1);
    expect(await tray?.ended).toBe("lost");
  });

  it("isn't there when PowerShell is missing, refuses the script or says nothing", async () => {
    const missing = made();
    missing.child.emit("error", new Error("ENOENT"));
    expect(await missing.started).toBeUndefined();
    const refused = made();
    refused.child.emit("exit", 1);
    expect(await refused.started).toBeUndefined();
    const silent = made(10);
    expect(await silent.started).toBeUndefined();
    expect(silent.child.killed).toBe(true);
  });

  it("opens a running Oculus in front with the same script, or the plain way if it can't", () => {
    const opened: string[] = [];
    const plain = (address: string) => opened.push(address);
    const calls: (readonly string[])[] = [];
    const open = (platform: NodeJS.Platform) => {
      const child = new FakeChild();
      openInFront(ADDRESS, plain, platform, (_command, args) => {
        calls.push(args);
        return child as unknown as ChildProcess;
      });
      return child;
    };
    open("linux");
    expect(opened).toEqual([ADDRESS]);
    expect(calls).toEqual([]);
    open("win32").emit("exit", 0);
    expect(calls[0]).toContain("-OnlyOpen");
    expect(opened).toHaveLength(1);
    const missing = open("win32");
    missing.emit("error", new Error("ENOENT"));
    missing.emit("exit", 1);
    expect(opened).toHaveLength(2);
  });
});
