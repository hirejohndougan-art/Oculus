/**
 * Visits to saved pages (S-1004, D-983). index.php answers those without
 * starting Oculus, and notes each in `~/.oculus-saved-visits`: the page, the
 * day and the referring site's host, nothing about the visitor. The
 * background job adds them to the same counts (S-626) and deletes the file.
 * Loaded only by that job.
 */
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { UsageCount } from "@oculus/db/on-demand";

/** The file index.php writes (`oculusNoteVisit`), in the account's own folder. */
export function savedVisitsFile(env: Readonly<Record<string, string | undefined>>): string {
  const home = env.HOME?.trim() ?? "";
  return join(home.startsWith("/") ? home : homedir(), ".oculus-saved-visits");
}

/** More than index.php ever writes (4 MiB): anything larger isn't its file. */
const MAX_BYTES = 8 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOST = /^[a-z0-9.:[\]-]{1,200}$/;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The counts a file of notes adds up to; a line of any other shape is passed over. */
export function savedVisitCounts(notes: string): UsageCount[] {
  const counts = new Map<string, UsageCount>();
  const add = (row: Omit<UsageCount, "count">): void => {
    const key = [row.organizationId, row.siteId, row.day, row.kind, row.subject].join("\u0000");
    counts.set(key, { ...row, count: (counts.get(key)?.count ?? 0) + 1 });
  };
  for (const line of notes.split("\n")) {
    if (line === "") continue;
    let note: { d?: unknown; from?: unknown; visit?: Record<string, unknown> | null } | null;
    try {
      note = JSON.parse(line) as typeof note;
    } catch {
      continue;
    }
    if (typeof note !== "object" || note === null) continue;
    const day = text(note.d);
    const organizationId = text(note.visit?.organizationId);
    const siteId = text(note.visit?.siteId);
    const kind = note.visit?.kind;
    const subject = text(note.visit?.subject);
    if (!DAY.test(day) || !UUID.test(organizationId) || !UUID.test(siteId)) continue;
    if ((kind !== "view" && kind !== "page") || subject === "" || subject.length > 700) continue;
    if (kind === "view" && !UUID.test(subject)) continue;
    add({ organizationId, siteId, day, kind, subject });
    const from = text(note.from);
    if (HOST.test(from)) add({ organizationId, siteId, day, kind: "referrer", subject: from });
  }
  return [...counts.values()];
}

/**
 * Takes the notes written so far and adds them up through `write`; returns
 * how many counts. The file is moved aside first, so a visit noted meanwhile
 * starts a new one, and it is deleted whatever happens: a count is lost
 * sooner than counted twice.
 */
export async function countSavedVisits(
  file: string,
  write: (rows: readonly UsageCount[]) => Promise<unknown>,
): Promise<number> {
  const rows = savedVisitCounts(takeNotes(file));
  if (rows.length > 0) await write(rows);
  return rows.length;
}

/** What index.php wrote to a file so far, moved aside and deleted; "" for none, or for anything but its file. */
export function takeNotes(file: string): string {
  const taken = `${file}.counting`;
  try {
    renameSync(file, taken);
  } catch {
    return "";
  }
  try {
    const handle = openSync(taken, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = fstatSync(handle);
      return info.isFile() && info.size <= MAX_BYTES ? readFileSync(handle, "utf8") : "";
    } finally {
      closeSync(handle);
    }
  } catch {
    return "";
  } finally {
    rmSync(taken, { force: true });
  }
}
