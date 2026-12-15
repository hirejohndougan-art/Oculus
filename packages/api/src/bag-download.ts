/**
 * Downloading a finished bag (T-144b5, D-547), in parts as a backup is
 * (D-285): each part its own request, sized for this server
 * (`partBytesFor`), so shared hosts' request and time limits don't cut a
 * large bag off. Loaded only by the download route, never at start-up.
 *
 * The file is found only by the name the database recorded (a shape it
 * checks), directly in the bag folder, opened with `O_NOFOLLOW`, and must
 * be a regular file of exactly the recorded size; anything else is `410
 * removed` or `409 changed`.
 */
import { constants as fsConstants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { Refusal } from "./errors.js";

const BAG_NAME = /^oculus-bag-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$/;

/** How many parts a bag of `bytes` downloads in. */
export function bagPartCount(bytes: number, partBytes: number): number {
  return Math.max(1, Math.ceil(bytes / partBytes));
}

/** One part of a finished bag: its length and a stream of it; `ended` closes it when unread. */
export async function openBagPart(
  dir: string,
  name: string,
  bytes: number,
  part: number,
  partBytes: number,
): Promise<{ readonly length: number; readonly body: () => Readable; readonly ended: () => void }> {
  if (!BAG_NAME.test(name)) throw new Refusal(410, "removed");
  const count = bagPartCount(bytes, partBytes);
  if (!Number.isInteger(part) || part < 1 || part > count) throw new Refusal(404, "not_found");
  let handle;
  try {
    handle = await open(join(dir, `${name}.tar`), fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch {
    throw new Refusal(410, "removed");
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Refusal(410, "removed");
    if (stat.size !== bytes) throw new Refusal(409, "changed");
  } catch (error) {
    await handle.close();
    throw error;
  }
  const from = (part - 1) * partBytes;
  const length = Math.min(partBytes, bytes - from);
  const kept = handle;
  let opened = false;
  return {
    length,
    body: () => {
      opened = true;
      return kept.createReadStream({ start: from, end: from + length - 1, autoClose: true });
    },
    ended: () => {
      if (!opened) void kept.close().catch(() => undefined);
    },
  };
}
