/**
 * Automatic updates (T-106b, D-208), off by default. A system manager turns
 * them on in the Updates tab (with the password and a fresh code, as for
 * installing, D-084) and chooses a window of hours in the server's time.
 * While on, in the window, the release the GitHub check found and trusted
 * (update-github.ts, D-207) is:
 *
 * - downloaded and checked exactly as an uploaded package (D-092);
 * - installed, as an ordinary install by "automatic", when the **checked
 *   package's own manifest** brings no migrations the running release lacks
 *   (never decided from the notice or GitHub);
 * - otherwise left waiting, never installed: the server doesn't hold the
 *   database owner's password (John, 2026-11-25), so a release that changes
 *   the database is installed with `npm run release -- install` on the
 *   server, and the notice says it is ready for that.
 *
 * Every step is written to the change log (D-104) as `automatic`. A failed
 * step is recorded and not tried again for that version for a while, so a
 * broken release doesn't loop, and a release the server went back from is not
 * installed again (S-1861). Nothing here can make a package trusted: the
 * update manager's own check and install are the only paths.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compareVersions, isVersion } from "./update-package.js";
import { AUTOMATIC, UpdateRefusal, type UpdateManager } from "./update-manager.js";
import type { UpdateChecker } from "./update-github.js";
import type { AutomaticChangeLog } from "./update-change-log.js";

/** How often automatic updates look for work (the check itself is the checker's). */
export const AUTOMATIC_EVERY_MS = 15 * 60_000;
/** After a failed download, the same version is tried again after this. */
export const RETRY_DOWNLOAD_MS = 60 * 60_000;
/** After a failed check or install, the same version waits this long. */
export const RETRY_INSTALL_MS = 24 * 60 * 60_000;

export interface AutomaticSettings {
  readonly enabled: boolean;
  /** The window's first hour (0 to 23), in the server's time. */
  readonly windowStart: number;
  /** The hour the window ends (0 to 23, not included); may be before the start (over midnight). */
  readonly windowEnd: number;
  readonly changedAt: string | null;
  /** The system manager who last changed them (a user ID). */
  readonly changedBy: string | null;
}

export interface AutomaticRun {
  readonly at: string;
  readonly version: string;
  readonly outcome: "installed" | "waiting_for_command" | "failed";
  /** For a failure: the step (`download`, `install`) and its fixed code and message. */
  readonly step?: "download" | "install";
  readonly code?: string;
  readonly message?: string;
}

export interface AutomaticStatus extends AutomaticSettings {
  /** The server's time zone, in which the window's hours are. */
  readonly timeZone: string;
  readonly inWindow: boolean;
  readonly last: AutomaticRun | null;
}

const DEFAULTS: AutomaticSettings = Object.freeze({
  enabled: false,
  windowStart: 2,
  windowEnd: 5,
  changedAt: null,
  changedBy: null,
});

function hour(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 23;
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRun(v: unknown): v is AutomaticRun {
  return (
    plainObject(v) &&
    typeof v.at === "string" &&
    !Number.isNaN(Date.parse(v.at)) &&
    (v.step === undefined || v.step === "download" || v.step === "install") &&
    isVersion(v.version) &&
    (v.outcome === "installed" || v.outcome === "waiting_for_command" || v.outcome === "failed")
  );
}

/** Whether `h` is inside the window from `start` to `end` (over midnight when `end < start`). */
export function inWindow(h: number, start: number, end: number): boolean {
  return start < end ? h >= start && h < end : h >= start || h < end;
}

export interface AutomaticUpdatesOptions {
  readonly manager: UpdateManager;
  readonly checker: UpdateChecker;
  readonly changeLog?: AutomaticChangeLog;
  readonly clock?: () => number;
  /** The hour (0 to 23) of a time, in the server's time zone (tests give their own). */
  readonly hourOf?: (ms: number) => number;
  readonly timeZone?: string;
  readonly log?: (event: string, fields: Readonly<Record<string, string>>) => void;
}

export class AutomaticUpdates {
  private readonly manager: UpdateManager;
  private readonly checker: UpdateChecker;
  private readonly changeLog: AutomaticChangeLog | undefined;
  private readonly clock: () => number;
  private readonly hourOf: (ms: number) => number;
  private readonly timeZone: string;
  private readonly log: (event: string, fields: Readonly<Record<string, string>>) => void;
  private settings: AutomaticSettings = DEFAULTS;
  private last: AutomaticRun | null = null;
  private loaded: Promise<void> | undefined;
  private running: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(options: AutomaticUpdatesOptions) {
    this.manager = options.manager;
    this.checker = options.checker;
    this.changeLog = options.changeLog;
    this.clock = options.clock ?? Date.now;
    this.hourOf = options.hourOf ?? ((ms) => new Date(ms).getHours());
    this.timeZone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    this.log =
      options.log ??
      (() => {
        // No log by default.
      });
  }

  private get file(): string {
    return join(this.manager.home, "automatic.json");
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        const parsed: unknown = JSON.parse(await readFile(this.file, "utf8"));
        if (!plainObject(parsed)) return;
        const s = parsed.settings;
        if (
          plainObject(s) &&
          typeof s.enabled === "boolean" &&
          hour(s.windowStart) &&
          hour(s.windowEnd) &&
          s.windowStart !== s.windowEnd
        ) {
          this.settings = Object.freeze({
            enabled: s.enabled,
            windowStart: s.windowStart,
            windowEnd: s.windowEnd,
            changedAt: typeof s.changedAt === "string" ? s.changedAt : null,
            changedBy: typeof s.changedBy === "string" ? s.changedBy : null,
          });
        }
        this.last = isRun(parsed.last) ? parsed.last : null;
      } catch {
        // Never set: off.
      }
    })();
    return this.loaded;
  }

  private saving: Promise<void> = Promise.resolve();

  /**
   * Writes the settings and the last step, one write at a time and each
   * with the values as they are when it runs, so overlapping changes can't
   * leave an older setting on disk (review).
   */
  private save(): Promise<void> {
    const write = async () => {
      await mkdir(this.manager.home, { recursive: true, mode: 0o700 });
      const temp = `${this.file}.${randomBytes(6).toString("hex")}`;
      await writeFile(
        temp,
        JSON.stringify({ settings: this.settings, last: this.last }, null, 1) + "\n",
        { mode: 0o600 },
      );
      await rename(temp, this.file);
    };
    const next = this.saving.then(write, write);
    this.saving = next.catch(() => undefined);
    return next;
  }

  async status(): Promise<AutomaticStatus> {
    await this.load();
    return {
      ...this.settings,
      timeZone: this.timeZone,
      inWindow: inWindow(
        this.hourOf(this.clock()),
        this.settings.windowStart,
        this.settings.windowEnd,
      ),
      last: this.last,
    };
  }

  /** The last automatic step for `version`, for the notice. */
  async lastFor(version: string): Promise<AutomaticRun | null> {
    await this.load();
    return this.last?.version === version ? this.last : null;
  }

  /**
   * Changes the settings. The caller has checked that `userId` is a system
   * manager who entered the password and a code in the last 10 minutes.
   * Exactly `{ enabled, windowStart, windowEnd }`.
   */
  async set(userId: string, body: Readonly<Record<string, unknown>>): Promise<AutomaticStatus> {
    await this.load();
    const { enabled, windowStart, windowEnd } = body;
    if (typeof enabled !== "boolean") {
      throw new UpdateRefusal("invalid_setting", 422, "Say whether automatic updates are on.");
    }
    if (!hour(windowStart) || !hour(windowEnd) || windowStart === windowEnd) {
      throw new UpdateRefusal(
        "invalid_window",
        422,
        "The window is two different whole hours from 0 to 23.",
      );
    }
    const turned = enabled !== this.settings.enabled;
    this.settings = Object.freeze({
      enabled,
      windowStart,
      windowEnd,
      changedAt: new Date(this.clock()).toISOString(),
      changedBy: userId,
    });
    await this.save();
    this.log(enabled ? "automatic_updates_on" : "automatic_updates_off", {});
    if (turned && this.changeLog !== undefined) {
      try {
        await this.changeLog.setting(userId, enabled);
      } catch {
        this.log("update_change_log_failed", {});
      }
    }
    return this.status();
  }

  private async record(run: AutomaticRun): Promise<void> {
    this.last = run;
    try {
      await this.save();
    } catch {
      this.log("update_bookkeeping_failed", { version: run.version });
    }
    if (run.outcome === "installed" || this.changeLog === undefined) return;
    try {
      const from = (await this.manager.status()).runningVersion;
      await this.changeLog.step(
        run.outcome === "failed" ? "update_failed" : "update_downloaded",
        run.version,
        from,
      );
    } catch {
      this.log("update_change_log_failed", { version: run.version });
    }
  }

  /** Looks for work now; a run in progress is joined. Never throws. */
  tick(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.running ??= (async () => {
      let version: string | undefined;
      try {
        await this.load();
        version = (await this.checker.state()).available?.version;
        await this.once();
      } catch (error) {
        const code = error instanceof UpdateRefusal ? error.code : "automatic_failed";
        this.log("update_failed", { code });
        // Recorded and logged like a failed download, so it waits an hour (review).
        if (version !== undefined) {
          await this.record({
            at: new Date(this.clock()).toISOString(),
            version,
            outcome: "failed",
            step: "download",
            code,
            message: "Automatic updates couldn't go on. They try again later.",
          }).catch(() => undefined);
        }
      } finally {
        this.running = undefined;
      }
    })();
    return this.running;
  }

  private async once(): Promise<void> {
    const s = this.settings;
    const now = this.clock();
    if (!s.enabled || !inWindow(this.hourOf(now), s.windowStart, s.windowEnd)) return;
    const available = (await this.checker.state()).available;
    if (available === null) return;
    const version = available.version;
    const last = this.last?.version === version ? this.last : null;
    if (last?.outcome === "installed" || last?.outcome === "waiting_for_command") {
      // Done for this version, or waiting for a person: but a waiting release
      // removed from the folder (discarded by hand) is not downloaded again.
      return;
    }
    if (last?.outcome === "failed") {
      const wait = last.step === "download" ? RETRY_DOWNLOAD_MS : RETRY_INSTALL_MS;
      if (now - Date.parse(last.at) < wait) return;
    }
    let status = await this.manager.status();
    // A server not running from the updates folder can't install anything,
    // so it doesn't download over and over to fail (T-106c's review).
    if (!status.runningFromCurrent) return;
    // A person's upload, check, install or rollback goes first.
    if (status.job?.state === "running" || status.upload !== null) return;
    // A release someone went back from isn't put back, whoever installed it
    // (S-1861); a person still can. Nor is a newer package they left waiting
    // replaced by this older one.
    if (status.history.some((h) => h.kind === "rollback" && h.from === version)) return;
    if (status.pending !== null && compareVersions(status.pending.version, version) > 0) return;
    if (status.pending?.version !== version) {
      this.log("update_downloading", { version });
      try {
        await this.checker.startDownload(this.manager, version);
      } catch (error) {
        // Busy, or the check moved on meanwhile: the next round looks again.
        if (
          error instanceof UpdateRefusal &&
          (error.code === "busy" || error.code === "not_available")
        ) {
          return;
        }
        throw error;
      }
      await this.manager.idle();
      status = await this.manager.status();
      if (status.job?.kind === "download" && status.job.error === "busy") return;
      if (status.job?.kind === "download" && status.job.state === "failed") {
        await this.record({
          at: new Date(this.clock()).toISOString(),
          version,
          outcome: "failed",
          step: "download",
          code: status.job.error ?? "failed",
          message: status.job.message ?? "",
        });
        return;
      }
    }
    const pending = status.pending;
    if (pending?.version !== version) return;
    // Decided from the checked package's own manifest (D-207's review).
    if (pending.newMigrations.length > 0) {
      this.log("update_waiting_for_command", { version });
      await this.record({
        at: new Date(this.clock()).toISOString(),
        version,
        outcome: "waiting_for_command",
      });
      return;
    }
    // Turned off, or the window closed, while it downloaded (review).
    if (
      !this.settings.enabled ||
      !inWindow(this.hourOf(this.clock()), this.settings.windowStart, this.settings.windowEnd)
    ) {
      return;
    }
    this.log("update_installing", { version });
    try {
      this.manager.startInstall(version, AUTOMATIC);
    } catch (error) {
      if (error instanceof UpdateRefusal && error.code === "busy") return;
      throw error;
    }
    await this.manager.idle();
    const after = await this.manager.status();
    // The folder was busy with the release command: not a failure (review).
    if (after.job?.kind === "install" && after.job.error === "busy") return;
    if (after.job?.kind === "install" && after.job.error === "automatic_needs_command") {
      await this.record({
        at: new Date(this.clock()).toISOString(),
        version,
        outcome: "waiting_for_command",
      });
      return;
    }
    if (after.job?.kind === "install" && after.job.state === "done") {
      // The manager wrote the change log's row (as automatic) after the switch.
      await this.record({
        at: new Date(this.clock()).toISOString(),
        version,
        outcome: "installed",
      });
      return;
    }
    await this.record({
      at: new Date(this.clock()).toISOString(),
      version,
      outcome: "failed",
      step: "install",
      code: after.job?.error ?? "failed",
      message: after.job?.message ?? "",
    });
  }

  /** Looks for work every `everyMs` (default 15 minutes), the first time after `firstAfterMs`. */
  start(everyMs: number = AUTOMATIC_EVERY_MS, firstAfterMs: number = 5 * 60_000): void {
    if (this.timer !== undefined || this.stopped) return;
    const schedule = (ms: number) => {
      this.timer = setTimeout(() => {
        void this.tick().finally(() => {
          if (!this.stopped) schedule(everyMs);
        });
      }, ms);
      this.timer.unref();
    };
    schedule(firstAfterMs);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running?.catch(() => undefined);
  }
}
