// T-127b: system managers are emailed once a day while the update job has
// stopped, with the Problems screen's fix; nothing for a database update that
// waits. Every value is invented.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderUpdateJobStopped, type UpdateJobStoppedMailInput } from "./mail-messages.js";
import { laneOf } from "./mail-outbox.js";
import {
  sendUpdateJobNotice,
  startUpdateJobNotice,
  updateJobNoticeFile,
} from "./update-job-notice.js";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const SHA = "a".repeat(40);
let dir: string;
let statusFile: string;

function writeStatus(state: string, checkedAt: string, migrations = 0): void {
  writeFileSync(
    statusFile,
    JSON.stringify({
      version: 1,
      checkedAt,
      state,
      branch: "main",
      running: SHA,
      latest: SHA,
      migrations,
    }),
  );
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-job-notice-"));
  statusFile = join(dir, "oculus-update-status.json");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.useRealTimers();
});

function run(now: number, emails = ["a@example.org", "b@example.org"]) {
  const sent: UpdateJobStoppedMailInput[] = [];
  const promise = sendUpdateJobNotice({
    statusFile,
    recipients: () => Promise.resolve(emails),
    deliver: (m) => {
      sent.push(m);
      return Promise.resolve();
    },
    log: () => undefined,
    now: () => now,
  });
  return { sent, promise };
}

describe("the update job's stopped notice (T-127b)", () => {
  it("says nothing while the job runs, or when only a database update waits", async () => {
    for (const state of ["up_to_date", "updated", "waiting_for_build", "held"]) {
      writeStatus(state, "2026-12-08T11:50:00Z", state === "held" ? 2 : 0);
      const { sent, promise } = run(NOW);
      expect(await promise).toBe(0);
      expect(sent).toEqual([]);
    }
    // Held and long unrun is a stopped job all the same.
    writeStatus("held", "2026-12-08T06:00:00Z", 2);
    expect(await run(NOW).promise).toBe(2);
  });

  it("emails each system manager when the job never ran, can't be read, or went quiet", async () => {
    const { sent, promise } = run(NOW);
    expect(await promise).toBe(2);
    expect(sent.map((m) => [m.email, m.reason])).toEqual([
      ["a@example.org", "never_run"],
      ["b@example.org", "never_run"],
    ]);
    rmSync(updateJobNoticeFile(statusFile));
    writeFileSync(statusFile, "not json");
    expect(await run(NOW).promise).toBe(2);
    rmSync(updateJobNoticeFile(statusFile));
    writeStatus("up_to_date", "2026-12-08T06:00:00Z");
    const stale = run(NOW);
    expect(await stale.promise).toBe(2);
    expect(stale.sent[0]).toMatchObject({ reason: "stale", lastRun: "2026-12-08T06:00:00.000Z" });
  });

  it("sends at most one a day, then again after a day", async () => {
    expect(await run(NOW).promise).toBe(2);
    expect(await run(NOW + 3_600_000).promise).toBe(0);
    expect(await run(NOW + 23 * 3_600_000).promise).toBe(0);
    expect(await run(NOW + 25 * 3_600_000).promise).toBe(2);
    expect(readFileSync(updateJobNoticeFile(statusFile), "utf8")).toContain("2026-12-09");
  });

  it("sends nothing, and keeps no mark, with no system manager to tell", async () => {
    expect(await run(NOW, []).promise).toBe(0);
    expect(await run(NOW).promise).toBe(2);
  });

  it("keeps going when one address fails", async () => {
    const sent: string[] = [];
    const n = await sendUpdateJobNotice({
      statusFile,
      recipients: () => Promise.resolve(["a@example.org", "b@example.org"]),
      deliver: (m) => {
        if (m.email === "a@example.org") return Promise.reject(new Error("refused"));
        sent.push(m.email);
        return Promise.resolve();
      },
      log: () => undefined,
      now: () => NOW,
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["b@example.org"]);
  });

  it("looks after its first delay, then on its interval, and stops", async () => {
    vi.useFakeTimers();
    const recipients = vi.fn(() => Promise.resolve(["a@example.org"]));
    const runner = startUpdateJobNotice({
      statusFile,
      recipients,
      deliver: () => Promise.resolve(),
      log: () => undefined,
      firstAfterMs: 1000,
      everyMs: 5000,
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(recipients).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    // The look reads files, which fake timers don't move.
    await vi.waitFor(() => {
      expect(recipients).toHaveBeenCalledTimes(1);
    });
    await runner.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(recipients).toHaveBeenCalledTimes(1);
  });
});

describe("renderUpdateJobStopped", () => {
  it("gives the fix in fixed words, with only the sign-in link", () => {
    const origin = "https://oculus.example.org";
    const mail = renderUpdateJobStopped(
      { email: "a@example.org", reason: "stale", lastRun: "2026-12-08T06:00:00.000Z" },
      origin,
    );
    expect(mail.kind).toBe("update_job_stopped");
    expect(mail.text).toContain("hasn't run since");
    expect(mail.text).toContain("Site Tools > Devs > Cron Jobs");
    expect(mail.secrets).toEqual([]);
    expect([...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
      `${origin}/sign-in`,
    ]);
    expect(laneOf("update_job_stopped")).toBe("notice");
    expect(() =>
      renderUpdateJobStopped(
        { email: "a@example.org", reason: "stale", lastRun: "yesterday" },
        origin,
      ),
    ).toThrow();
    expect(
      renderUpdateJobStopped({ email: "a@example.org", reason: "never_run" }, origin).text,
    ).toContain("hasn't run yet");
  });
});
