/**
 * One file saved as drafts once (S-1461, on T-116's same-file guard): the
 * file is noted before its first draft and its count kept as drafts are made,
 * so a save the host stopped partway, or a second one asked for meanwhile,
 * is told of instead of making the same records again. Loaded on first use.
 */
import { createHash } from "node:crypto";
import type { RecordService, ServiceContext, ServiceRefusal } from "@oculus/service";
import { issue } from "@oculus/core";
import { Refusal } from "./errors.js";
import type { OculusReply } from "./routes.js";

/** How many drafts are made between two notes of the count. */
export const NOTE_EVERY = 25;

export const sha256Of = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** Keeps a started file's count. */
export interface FileSaving {
  /** After each draft made. */
  readonly made: () => Promise<void>;
  /** At the end, whatever came of it. Never throws. */
  readonly end: () => Promise<void>;
}

/** Starts saving a file, or answers why it isn't: saved before (409), or being saved now (503). */
export async function startSaving(
  service: RecordService,
  context: ServiceContext,
  sha256: string,
  again: boolean,
  reply: OculusReply,
  refused: (result: ServiceRefusal) => unknown,
): Promise<{ readonly saving: FileSaving } | { readonly reply: unknown }> {
  const begun = await service.startSpreadsheetFile(context, sha256, again);
  if (!begun.ok) return { reply: refused(begun) };
  if (!begun.value.started) {
    if (begun.value.saved === null) throw new Refusal(503, "busy");
    reply.status(409);
    const { created } = begun.value.saved;
    const message = `This same file was saved as drafts here before (${String(created)} so far, if it was stopped partway). Check the file again before saving it.`;
    return {
      reply: {
        error: "same_file",
        ...begun.value.saved,
        issues: [issue(["file"], "same_file", message)],
      },
    };
  }
  let count = 0;
  const note = async () => {
    await service.noteSpreadsheetFile(context, sha256, count);
  };
  return {
    saving: {
      made: async () => {
        count += 1;
        if (count === 1 || count % NOTE_EVERY === 0) await note();
      },
      end: () => note().catch(() => undefined),
    },
  };
}
