/**
 * Emails whose first try failed, where each request is its own process
 * (S-1412, D-1190): the process's outbox ends with it, so what it still had
 * to try again is sealed with the server's key and kept for the host's cron
 * run, which sends it. Loaded only when there is something to keep, and by
 * the cron run.
 */
import { loadSecretKeyring, type Database } from "@oculus/db";
import { keepUnsentMail, takeUnsentMail } from "@oculus/db/on-demand";
import type { Mailer } from "./mail.js";
import type { RenderedMail } from "./mail-messages.js";
import type { LeftMail } from "./mail-outbox.js";

type Env = Readonly<Record<string, string | undefined>>;

const toText = (mail: RenderedMail): string =>
  JSON.stringify({
    ...mail,
    ...(mail.attachments === undefined
      ? {}
      : {
          attachments: mail.attachments.map((a) => ({
            ...a,
            content: Buffer.from(a.content).toString("base64"),
          })),
        }),
  });

function fromText(text: string): RenderedMail {
  const { attachments, ...mail } = JSON.parse(text) as Omit<RenderedMail, "attachments"> & {
    readonly attachments?: readonly { readonly fileName: string; readonly content: string }[];
  };
  if (attachments === undefined) return mail;
  return {
    ...mail,
    attachments: attachments.map((a) => ({
      fileName: a.fileName,
      contentType: "application/pdf" as const,
      content: Buffer.from(a.content, "base64"),
    })),
  };
}

/** Keeps one message for the next cron run; false when it can't be. */
export async function keepForLater(db: Database, env: Env, left: LeftMail): Promise<boolean> {
  return keepUnsentMail(db, loadSecretKeyring(env), {
    message: toText(left.mail),
    attempts: left.attempts,
    nextAt: left.nextAt,
    notAfter: left.mail.notAfter,
  });
}

/** Hands the messages kept by earlier processes, whose time has come, to this one's outbox. */
export async function sendKept(db: Database, env: Env, mailer: Mailer): Promise<void> {
  for (const kept of await takeUnsentMail(db, loadSecretKeyring(env))) {
    mailer.outbox.resume(fromText(kept.message), kept.attempts);
  }
}
