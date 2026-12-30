/**
 * Sending Oculus's email (T-040, D-085): the SMTP sender, the development
 * sender, their configuration from the environment, and the `Mailer` that
 * gives `@oculus/db` its delivery functions (`PasswordResetDelivery`,
 * `EnrolmentDelivery`, `InvitationDelivery`).
 *
 * **SMTP** through nodemailer (MIT-0, no dependencies), configured only by
 * the environment:
 * - `OCULUS_SMTP_HOST` (a host name or IP address), `OCULUS_SMTP_PORT`
 *   (default 587, or 465 with implicit TLS);
 * - `OCULUS_SMTP_TLS`: `starttls` (the default: STARTTLS **required**, the
 *   send fails if the server doesn't offer it), `implicit` (TLS from the
 *   first byte, port 465), or `none`, allowed only for a mail server on this
 *   machine (localhost, 127.0.0.1, ::1). TLS 1.2 or newer, the certificate
 *   always checked against the host name;
 * - `OCULUS_SMTP_USER` with `OCULUS_SMTP_PASSWORD`, or with
 *   `OCULUS_SMTP_PASSWORD_FILE` naming a file that holds it (a container's
 *   or systemd's secret file; one of the two, not both). The secret keyring
 *   (`OCULUS_SECRET_KEY`, D-077) holds only the sealing key, so the mail
 *   password is not in it;
 * - `OCULUS_MAIL_FROM` (an address) and `OCULUS_MAIL_FROM_NAME` (default
 *   "Oculus");
 * - links use `OCULUS_ADMIN_ORIGIN` (D-081), required with SMTP.
 * Every refusal names the variable and the rule, never the value.
 *
 * **The development sender** (`NODE_ENV=development` or `test` and no
 * `OCULUS_SMTP_HOST`) logs one `mail_dev` record per message (its kind
 * only). With `OCULUS_DEV_MAIL_DIR` it also writes each message to a file
 * there; with `OCULUS_DEV_MAIL_SHOW_TOKENS=1` the file (or, without a
 * folder, standard error) shows the token, otherwise the token is replaced
 * by `[token hidden]`. **It refuses to exist in production**
 * (`devTransport` throws), and `mailerFromEnv` refuses to start in
 * production without SMTP or with either development variable set.
 *
 * **Everything goes through the outbox** (mail-outbox.ts): the delivery
 * functions build and check the message and queue it, so they return in
 * microseconds whether or not the mail server answers; sends, retries and
 * failures happen later and are logged by kind and error class only. A
 * delivery rejects (and D-078 revokes the link) only when the message
 * can't be built (`MailContentError`: CR or LF in a value, a malformed
 * address or token) or isn't queued (`MailRefusedError`: closed, full, or
 * the recipient's hourly limit).
 */
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { normalizeEmail } from "@oculus/core";
import type {
  EnrolmentDelivery,
  EmailCodeDelivery,
  InvitationDelivery,
  LostCodeLinkDelivery,
  LostCodeResetDelivery,
  PasswordChangedDelivery,
  TwoStepChangedDelivery,
  PasswordResetDelivery,
  SecondStepAlertDelivery,
} from "@oculus/db";
import type { Transporter } from "nodemailer";
import { ADMIN_ORIGIN_ENV } from "./admin-files.js";
import { isProduction } from "./environment.js";
import {
  checkAdminOrigin,
  checkHeaderValue,
  MailContentError,
  renderInvitation,
  renderLostCodeLink,
  renderLostCodeReset,
  renderDeedCopy,
  renderCommunityInvitation,
  renderDeedFormLink,
  type DeedCopyMailInput,
  type CommunityInvitationMailInput,
  type DeedFormLinkMailInput,
  type MembershipReminderMailInput,
  renderMembershipReminder,
  type CareReminderMailInput,
  type LoanReminderMailInput,
  renderLoanReminder,
  type DateReminderMailInput,
  type PolicyReminderMailInput,
  renderCareReminder,
  renderDateReminder,
  renderPolicyReminder,
  renderPasswordChanged,
  renderTwoStepChanged,
  renderPasswordReset,
  renderSecondStepAlert,
  renderTwoStepSetup,
  renderTwoStepCode,
  renderUpdateRolledBack,
  renderSystemManagerNotice,
  renderItemMessages,
  renderStaffMessages,
  renderStaffTickets,
  renderVisitorCode,
  renderVisitorMessageCode,
  renderVisitorReply,
  renderSetupTest,
  type ItemMessagesMailInput,
  type StaffMessagesMailInput,
  type StaffTicketsMailInput,
  type VisitorCodeMailInput,
  type VisitorMessageCodeMailInput,
  type VisitorReplyMailInput,
  type SetupTestMailInput,
  type SystemManagerNoticeMailInput,
  renderFixityFailed,
  renderUpdateJobStopped,
  type FixityFailedMailInput,
  type UpdateJobStoppedMailInput,
  type UpdateRolledBackMailInput,
  type MailKind,
  type RenderedMail,
} from "./mail-messages.js";
import { loadPublicWords } from "./public-words.js";
import {
  createOutbox,
  isRealSender,
  MailRefusedError,
  type MailOutbox,
  type MailTransport,
  type OutboxOptions,
} from "./mail-outbox.js";
import type { ApiLogRecord } from "./staff-api.js";

export const MAIL_ENV = Object.freeze({
  host: "OCULUS_SMTP_HOST",
  port: "OCULUS_SMTP_PORT",
  tls: "OCULUS_SMTP_TLS",
  user: "OCULUS_SMTP_USER",
  password: "OCULUS_SMTP_PASSWORD",
  passwordFile: "OCULUS_SMTP_PASSWORD_FILE",
  from: "OCULUS_MAIL_FROM",
  fromName: "OCULUS_MAIL_FROM_NAME",
  devDir: "OCULUS_DEV_MAIL_DIR",
  devShowTokens: "OCULUS_DEV_MAIL_SHOW_TOKENS",
});

/** A configuration problem; the message names the variable, never its value. */
export class MailConfigError extends Error {
  override readonly name = "MailConfigError";
}

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly tls: "starttls" | "implicit" | "none";
  readonly user?: string;
  readonly password?: string;
  readonly from: { readonly name: string; readonly address: string };
}

type Env = Readonly<Record<string, string | undefined>>;

const HOST_NAME =
  /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);
// Characters that never belong in a credential typed into a variable.
const CREDENTIAL_REFUSED = /\p{Cc}/u;

function set(env: Env, name: string): string | undefined {
  const value = env[name];
  return value === undefined || value === "" ? undefined : value;
}

/** Reads the SMTP settings; throws a `MailConfigError` naming the variable at fault. */
export function smtpConfigFromEnv(
  env: Env,
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): SmtpConfig {
  const host = set(env, MAIL_ENV.host);
  if (host === undefined) throw new MailConfigError(`${MAIL_ENV.host} is not set.`);
  if (!HOST_NAME.test(host) && isIP(host) === 0) {
    throw new MailConfigError(`${MAIL_ENV.host} must be a host name or an IP address.`);
  }
  const tlsText = set(env, MAIL_ENV.tls) ?? "starttls";
  if (tlsText !== "starttls" && tlsText !== "implicit" && tlsText !== "none") {
    throw new MailConfigError(`${MAIL_ENV.tls} must be starttls, implicit or none.`);
  }
  if (tlsText === "none" && !LOOPBACK.has(host.toLowerCase())) {
    throw new MailConfigError(
      `${MAIL_ENV.tls}=none is allowed only for a mail server on this machine (localhost); use starttls or implicit.`,
    );
  }
  const portText = set(env, MAIL_ENV.port) ?? (tlsText === "implicit" ? "465" : "587");
  const port = /^\d{1,5}$/.test(portText) ? Number(portText) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new MailConfigError(`${MAIL_ENV.port} must be a port number.`);
  }
  const user = set(env, MAIL_ENV.user);
  const inline = set(env, MAIL_ENV.password);
  const file = set(env, MAIL_ENV.passwordFile);
  if (inline !== undefined && file !== undefined) {
    throw new MailConfigError(`Set ${MAIL_ENV.password} or ${MAIL_ENV.passwordFile}, not both.`);
  }
  let password = inline;
  if (file !== undefined) {
    try {
      // One trailing line break is the file's, not the password's.
      password = readFile(file).replace(/\r?\n$/, "");
    } catch {
      throw new MailConfigError(`${MAIL_ENV.passwordFile} names a file that can't be read.`);
    }
  }
  if ((user === undefined) !== (password === undefined || password === "")) {
    throw new MailConfigError(
      `${MAIL_ENV.user} and its password (${MAIL_ENV.password} or ${MAIL_ENV.passwordFile}) go together.`,
    );
  }
  if (user !== undefined && (CREDENTIAL_REFUSED.test(user) || user.length > 512)) {
    throw new MailConfigError(`${MAIL_ENV.user} holds a control character or is too long.`);
  }
  if (password !== undefined && (CREDENTIAL_REFUSED.test(password) || password.length > 1024)) {
    throw new MailConfigError("The SMTP password holds a control character or is too long.");
  }
  const fromText = set(env, MAIL_ENV.from);
  const address = normalizeEmail(fromText);
  if (fromText === undefined || address === undefined) {
    throw new MailConfigError(`${MAIL_ENV.from} must be an email address.`);
  }
  const name = set(env, MAIL_ENV.fromName) ?? "Oculus";
  try {
    checkHeaderValue(name);
  } catch {
    throw new MailConfigError(`${MAIL_ENV.fromName} holds a line break or control character.`);
  }
  if (name.length > 100 || name.trim() !== name) {
    throw new MailConfigError(`${MAIL_ENV.fromName} must be 1 to 100 characters, trimmed.`);
  }
  return Object.freeze({
    host,
    port,
    tls: tlsText,
    ...(user === undefined || password === undefined ? {} : { user, password }),
    from: Object.freeze({ name, address }),
  });
}

/** Test-only settings for the SMTP sender: a CA to trust, shorter waits. Never weaker TLS. */
export interface SmtpTestingOptions {
  readonly ca?: string;
  readonly timeoutsMs?: number;
}

/**
 * The SMTP sender. One connection per message (no pool: messages are few,
 * and nothing lingers between them); the outbox's signal stops a send at
 * once (nodemailer closes the connection).
 */
export function smtpTransport(config: SmtpConfig, testing: SmtpTestingOptions = {}): MailTransport {
  const wait = testing.timeoutsMs ?? 10_000;
  // nodemailer is loaded when the first message goes out, never at start:
  // in one-request mode every request would otherwise pay for it (about
  // 14 ms and 3 MB measured) though few send mail (S-188e, D-313).
  let made: Promise<Transporter> | undefined;
  const transporter = (): Promise<Transporter> =>
    (made ??= import("nodemailer")
      .then(({ default: nodemailer }) =>
        nodemailer.createTransport({
          host: config.host,
          port: config.port,
          secure: config.tls === "implicit",
          requireTLS: config.tls === "starttls",
          ignoreTLS: config.tls === "none",
          ...(config.user === undefined || config.password === undefined
            ? {}
            : { auth: { user: config.user, pass: config.password } }),
          tls: {
            ...(testing.ca === undefined ? {} : { ca: testing.ca }),
            ...(isIP(config.host) === 0 ? { servername: config.host } : {}),
            // Last, so nothing can turn them off (review L6).
            minVersion: "TLSv1.2",
            rejectUnauthorized: true,
          },
          connectionTimeout: wait,
          greetingTimeout: wait,
          socketTimeout: 2 * wait,
          dnsTimeout: wait,
          // Nodemailer's own log would write addresses and, with debug, the
          // message itself: off (D-085).
          logger: false,
          debug: false,
          disableFileAccess: true,
          disableUrlAccess: true,
        }),
      )
      .catch((error: unknown) => {
        // Tried again with the next message.
        made = undefined;
        throw error;
      }));
  return {
    sender: "smtp",
    async send(mail: RenderedMail, signal: AbortSignal): Promise<void> {
      await (
        await transporter()
      ).sendMail({
        from: { name: config.from.name, address: config.from.address },
        // As an object, so nodemailer's address parser never splits or
        // reinterprets it (it is core's stored form, checked again by the
        // message builder).
        to: { name: "", address: mail.to },
        ...(mail.replyTo === undefined ? {} : { replyTo: { name: "", address: mail.replyTo } }),
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        // Bytes only (never a path or URL), each named and typed as built.
        ...(mail.attachments === undefined
          ? {}
          : {
              attachments: mail.attachments.map((a) => ({
                filename: a.fileName,
                content: Buffer.from(a.content),
                contentType: a.contentType,
                contentDisposition: "attachment" as const,
              })),
            }),
        disableFileAccess: true,
        disableUrlAccess: true,
        signal,
      });
    },
  };
}

/** What `devTransport` needs. */
export interface DevTransportOptions {
  readonly env: Env;
  readonly log: (record: ApiLogRecord) => void;
  /** Where to show a message when no folder is set and tokens are shown (default: standard error). */
  readonly write?: (text: string) => void;
}

/**
 * The development sender: logs `mail_dev` (the kind only), and writes the
 * message to `OCULUS_DEV_MAIL_DIR` if set, the token hidden unless
 * `OCULUS_DEV_MAIL_SHOW_TOKENS=1`. **Throws in production**, here and again
 * at every send.
 */
export function devTransport(options: DevTransportOptions): MailTransport {
  const { env, log } = options;
  if (isProduction(env)) {
    throw new MailConfigError(
      "refusing to start: the development mail sender can't run in production (set NODE_ENV=development, or configure OCULUS_SMTP_HOST).",
    );
  }
  const dir = set(env, MAIL_ENV.devDir);
  const showText = set(env, MAIL_ENV.devShowTokens);
  if (showText !== undefined && showText !== "1") {
    throw new MailConfigError(`${MAIL_ENV.devShowTokens} may only be 1.`);
  }
  const show = showText === "1";
  const write =
    options.write ??
    ((text: string) => {
      process.stderr.write(text);
    });
  return {
    sender: "development",
    send(mail: RenderedMail): Promise<void> {
      if (isProduction(env)) {
        return Promise.reject(
          new MailConfigError("The development mail sender can't send in production."),
        );
      }
      log({ event: "mail_dev", operation: mail.kind });
      if (dir === undefined && !show) return Promise.resolve();
      let body = `To: ${mail.to}\n${
        mail.replyTo === undefined ? "" : `Reply-To: ${mail.replyTo}\n`
      }Subject: ${mail.subject}\n\n${mail.text}`;
      for (const a of mail.attachments ?? []) {
        body += `[attached: ${a.fileName}, ${String(a.content.byteLength)} bytes]\n`;
      }
      if (!show) {
        for (const secret of mail.secrets) body = body.replaceAll(secret, "[token hidden]");
      }
      if (dir === undefined) {
        write(`--- Oculus development email (${mail.kind}) ---\n${body}---\n`);
      } else {
        writeFileSync(join(dir, `${String(Date.now())}-${mail.kind}-${randomUUID()}.txt`), body, {
          flag: "wx",
          mode: 0o600,
        });
      }
      return Promise.resolve();
    },
  };
}

/** The delivery functions `@oculus/db` takes, over one outbox. */
export interface Mailer {
  /** For `requestPasswordReset` and `sendPasswordReset` (D-078). */
  readonly deliverReset: PasswordResetDelivery;
  /** For `resetSecondFactor` (D-077): the one-time set-up code. */
  readonly deliverEnrolment: EnrolmentDelivery;
  /** For `startEmailEnrolment` and `sendSecondStepCode` (T-104b, D-215): an emailed code. */
  readonly deliverTwoStepCode: EmailCodeDelivery;
  /** For `createInvitation` (D-068). */
  readonly deliverInvitation: InvitationDelivery;
  /** For `completePasswordReset`'s `notifyChanged`: the notice after a reset. */
  readonly deliverPasswordChanged: PasswordChangedDelivery;
  /** After a move to an authenticator app (T-104d, D-220): the notice, never a code. */
  readonly deliverTwoStepChanged: TwoStepChangedDelivery;
  /** For `sendSecondStepAlertNotices` (D-077): someone is guessing codes. */
  readonly deliverAlert: SecondStepAlertDelivery;
  /** For `requestLostCodeLink` (S-422, D-414): the link that starts two-step sign-in over. */
  readonly deliverLostCodeLink: LostCodeLinkDelivery;
  /** For `useLostCodeLink` (S-422): the notices after a reset by link, never a token. */
  readonly deliverLostCodeReset: LostCodeResetDelivery;
  /** The donor's copy of a deed signed online (T-067f4a, D-157): queued, never awaited. */
  readonly deliverDeedCopy: (message: DeedCopyMailInput) => Promise<void>;
  /** To each system manager after an automatic update was rolled back at start (S-168). */
  readonly deliverUpdateRolledBack: (message: UpdateRolledBackMailInput) => Promise<void>;
  /** To each active system manager when one is made or asked to be made or removed (S-290). */
  readonly deliverSystemManagerNotice: (message: SystemManagerNoticeMailInput) => Promise<void>;
  /** To each system manager once a day while the update job has stopped (T-127b). */
  readonly deliverUpdateJobStopped: (message: UpdateJobStoppedMailInput) => Promise<void>;
  /** To each system manager, once for each failed fixity check (S-596). */
  readonly deliverFixityFailed: (message: FixityFailedMailInput) => Promise<void>;
  /** "Check my setup"'s test message, to the system manager who asked (T-189). */
  readonly deliverSetupTest: (message: SetupTestMailInput) => Promise<void>;
  /** To a site's managers when messages from the public arrive (T-196c3): no message text. */
  readonly deliverItemMessages: (message: ItemMessagesMailInput) => Promise<void>;
  /** News of tickets (S-3310). */
  readonly deliverStaffTickets: (message: StaffTicketsMailInput) => Promise<void>;
  /** Someone wrote to a person who signs in (S-3300). */
  readonly deliverStaffMessages: (message: StaffMessagesMailInput) => Promise<void>;
  /** A visitor's code for signing in to a public site (T-172c, D-658): queued, never awaited. */
  readonly deliverVisitorCode: (message: VisitorCodeMailInput) => Promise<void>;
  /** The code for a visitor's message with a web link, and staff's reply to one (S-3360). */
  readonly deliverVisitorMessageCode: (message: VisitorMessageCodeMailInput) => Promise<void>;
  readonly deliverVisitorReply: (message: VisitorReplyMailInput) => Promise<void>;
  /** A donor's one-time deed form link (T-067d2). */
  /** A membership renewal reminder (T-142g2): a notice, no token. */
  readonly deliverMembershipReminder: (message: MembershipReminderMailInput) => Promise<void>;
  /** An insurance policy renewal reminder to staff (T-170c2b): a notice, no token. */
  readonly deliverPolicyReminder: (message: PolicyReminderMailInput) => Promise<void>;
  /** Recurring care due, to a member of staff (S-555): a notice, no token. */
  readonly deliverCareReminder: (message: CareReminderMailInput) => Promise<void>;
  /** Loans due back, to staff (S-472): a notice, no token. */
  readonly deliverLoanReminder: (message: LoanReminderMailInput) => Promise<void>;
  /** Other dates coming up, to a member of staff (S-629): a notice, no token. */
  readonly deliverDateReminder: (message: DateReminderMailInput) => Promise<void>;
  /** An invitation to describe an item (T-174), to the community, family or person. */
  readonly deliverCommunityInvitation: (
    message: CommunityInvitationMailInput,
    signal?: AbortSignal,
  ) => Promise<void>;
  readonly deliverDeedFormLink: (
    message: DeedFormLinkMailInput,
    signal?: AbortSignal,
  ) => Promise<void>;
  /**
   * Whether mail really reaches people (S-169, D-280): `isRealSender` of the
   * transport's declared kind (SMTP or an email service over HTTPS, never
   * the development sender). The two-step alert notices run only with one,
   * and only then is email "set up" for emailed codes and for sending
   * invitation and reset links instead of showing them.
   */
  readonly realSender: boolean;
  /**
   * How to learn the admin language of the person at an address (S-467), so
   * their emails are in it. Set once by the server, which has the database;
   * until then, and for anyone unknown or slow to look up, English.
   */
  readonly writeIn: (languageOf: LanguageOfAddress) => void;
  readonly outbox: MailOutbox;
  /**
   * Waits until every email handed over so far has been tried once, at most
   * `maxMs`: for a process that ends once it has answered (one-request mode,
   * the host's cron run), whose outbox ends with it (S-1410).
   */
  flush(maxMs: number): Promise<void>;
  /** Stops the outbox (drops what is waiting, or hands it to `keep`; aborts sends in progress). */
  close: MailOutbox["close"];
}

/** The language of the person at an address, or null for English. */
export type LanguageOfAddress = (email: string) => Promise<string | null>;

/** The longest an email waits to learn its reader's language; then it goes in English. */
export const MAIL_LANGUAGE_WAIT_MS = 2_000;

/**
 * The longest a process that ends with its work stays to send the emails it
 * was handed (S-1410).
 */
export const MAIL_WAIT_MS = 20_000;

export interface MailerOptions {
  readonly transport: MailTransport;
  /** The admin's origin, checked by `checkAdminOrigin`; links are built from it alone. */
  readonly adminOrigin: string;
  readonly production: boolean;
  readonly log: (record: ApiLogRecord) => void;
  readonly outbox?: Omit<OutboxOptions, "transport" | "log">;
}

/** Makes the delivery functions over an outbox. */
export function createMailer(options: MailerOptions): Mailer {
  const origin = checkAdminOrigin(options.adminOrigin, options.production);
  const { log } = options;
  const outbox = createOutbox({ ...options.outbox, transport: options.transport, log });

  let languageOf: LanguageOfAddress | undefined;
  /** The reader's language: English when there is nothing to say otherwise, soon enough. */
  const languageFor = async (email: string | undefined): Promise<string | undefined> => {
    if (email === undefined || languageOf === undefined) return undefined;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(resolve, MAIL_LANGUAGE_WAIT_MS, null);
    });
    try {
      return (await Promise.race([languageOf(email), late])) ?? undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  };

  /**
   * Builds and queues; rejects (never throws) if it can't. Nothing waits for
   * the mail server. `reader` is the address of a person with an account,
   * whose language the email is written in.
   */
  const handing = new Set<Promise<void>>();
  const hand = (...given: Parameters<typeof build>): Promise<void> => {
    const work = build(...given).finally(() => handing.delete(work));
    handing.add(work);
    return work;
  };
  const build = async (
    kind: MailKind,
    signal: AbortSignal | undefined,
    render: (language?: string) => RenderedMail,
    reader?: string,
  ): Promise<void> => {
    const checkAsked = () => {
      if (signal?.aborted === true) throw new MailRefusedError("aborted");
    };
    try {
      checkAsked();
      const language = await languageFor(reader);
      await loadPublicWords(language);
      checkAsked();
      outbox.enqueue(render(language));
    } catch (error) {
      if (error instanceof MailContentError) {
        try {
          log({ event: "mail_refused", operation: kind, code: error.code });
        } catch {
          // Logging can't stop the caller.
        }
      }
      // A fixed error: the caller drops it unread anyway (D-078).
      throw error instanceof MailContentError || error instanceof MailRefusedError
        ? error
        : new Error("The message was not queued.");
    }
  };

  return Object.freeze({
    deliverReset: (message, signal) =>
      hand(
        "password_reset",
        signal,
        (language) => renderPasswordReset(message, origin, language),
        message.email,
      ),
    deliverEnrolment: (message) =>
      hand(
        "two_step_setup",
        undefined,
        (language) => renderTwoStepSetup(message, origin, language),
        message.email,
      ),
    deliverTwoStepCode: (message) =>
      hand(
        "two_step_code",
        undefined,
        (language) => renderTwoStepCode(message, origin, language),
        message.email,
      ),
    deliverInvitation: (message, signal) =>
      hand(
        "invitation",
        signal,
        (language) => renderInvitation(message, origin, language),
        message.email,
      ),
    deliverCommunityInvitation: (message, signal) =>
      hand("community_invitation", signal, () =>
        renderCommunityInvitation(message, options.production),
      ),
    deliverDeedFormLink: (message, signal) =>
      hand("deed_form_link", signal, () => renderDeedFormLink(message, options.production)),
    deliverPasswordChanged: (message) =>
      hand(
        "password_changed",
        undefined,
        (language) => renderPasswordChanged(message, origin, language),
        message.email,
      ),
    deliverTwoStepChanged: (message) =>
      hand(
        "two_step_changed",
        undefined,
        (language) => renderTwoStepChanged(message, origin, language),
        message.email,
      ),
    deliverAlert: (message) =>
      hand(
        "two_step_alert",
        undefined,
        (language) => renderSecondStepAlert(message, origin, language),
        message.email,
      ),
    deliverLostCodeLink: (message) =>
      hand(
        "two_step_lost_code",
        undefined,
        (language) => renderLostCodeLink(message, origin, language),
        message.email,
      ),
    deliverLostCodeReset: (message) =>
      hand(
        "two_step_reset_by_link",
        undefined,
        (language) => renderLostCodeReset(message, origin, language),
        message.email,
      ),
    deliverDeedCopy: (message) => hand("deed_copy", undefined, () => renderDeedCopy(message)),
    deliverMembershipReminder: (message) =>
      hand("membership_reminder", undefined, () => renderMembershipReminder(message)),
    deliverCareReminder: (message) =>
      hand(
        "care_reminder",
        undefined,
        (language) => renderCareReminder(message, origin, language),
        message.email,
      ),
    deliverDateReminder: (message) =>
      hand(
        "date_reminder",
        undefined,
        (language) => renderDateReminder(message, origin, language),
        message.email,
      ),
    deliverPolicyReminder: (message) =>
      hand(
        "policy_reminder",
        undefined,
        (language) => renderPolicyReminder(message, origin, language),
        message.email,
      ),
    deliverLoanReminder: (message) =>
      hand(
        "loan_reminder",
        undefined,
        (language) => renderLoanReminder(message, origin, language),
        message.email,
      ),
    deliverUpdateRolledBack: (message) =>
      hand(
        "update_rolled_back",
        undefined,
        (language) => renderUpdateRolledBack(message, origin, language),
        message.email,
      ),
    deliverSystemManagerNotice: (message) =>
      hand(
        "system_manager_notice",
        undefined,
        (language) => renderSystemManagerNotice(message, origin, language),
        message.email,
      ),
    deliverUpdateJobStopped: (message) =>
      hand(
        "update_job_stopped",
        undefined,
        (language) => renderUpdateJobStopped(message, origin, language),
        message.email,
      ),
    deliverFixityFailed: (message) =>
      hand(
        "fixity_failed",
        undefined,
        (language) => renderFixityFailed(message, origin, language),
        message.email,
      ),
    deliverSetupTest: (message) =>
      hand(
        "setup_test",
        undefined,
        (language) => renderSetupTest(message, origin, language),
        message.email,
      ),
    deliverItemMessages: (message) =>
      hand(
        "item_messages",
        undefined,
        (language) => renderItemMessages(message, origin, language),
        message.email,
      ),
    deliverStaffTickets: (message) =>
      hand(
        "staff_tickets",
        undefined,
        (language) => renderStaffTickets(message, origin, language),
        message.email,
      ),
    deliverStaffMessages: (message) =>
      hand(
        "staff_messages",
        undefined,
        (language) => renderStaffMessages(message, origin, language),
        message.email,
      ),
    deliverVisitorCode: (message) =>
      // In the language of the page they asked on (S-467).
      hand("visitor_code", undefined, () => renderVisitorCode(message, message.language)),
    // Both in the language of the page they wrote on (S-3360).
    deliverVisitorMessageCode: async (message) => {
      await loadPublicWords(message.language ?? "en");
      return hand("visitor_message_code", undefined, () => renderVisitorMessageCode(message));
    },
    deliverVisitorReply: async (message) => {
      await loadPublicWords(message.language ?? "en");
      return hand("visitor_reply", undefined, () => renderVisitorReply(message));
    },
    realSender: isRealSender(options.transport.sender),
    writeIn: (ask) => {
      languageOf = ask;
    },
    outbox,
    flush: async (maxMs) => {
      let timer: NodeJS.Timeout | undefined;
      let late = false;
      const limit = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          late = true;
          resolve();
        }, maxMs);
      });
      const tried = async () => {
        // One being written may not be in the outbox yet, and may add another.
        while (!late && handing.size > 0) await Promise.allSettled([...handing]);
        await outbox.tried();
      };
      await Promise.race([tried(), limit]);
      clearTimeout(timer);
    },
    close: (keep) => outbox.close(keep),
  } satisfies Mailer);
}

/** Options for `mailerFromEnv`. */
export interface MailerFromEnvOptions {
  readonly log: (record: ApiLogRecord) => void;
  readonly outbox?: MailerOptions["outbox"];
  /** For tests: read the password file. */
  readonly readFile?: (path: string) => string;
  /** For tests: the development sender's standard-error writer. */
  readonly write?: (text: string) => void;
}

/**
 * The mailer the environment asks for: SMTP when `OCULUS_SMTP_HOST` is set,
 * otherwise the development sender outside production. **Refuses** (throws
 * a `MailConfigError`) in production without SMTP, or with
 * `OCULUS_DEV_MAIL_DIR` or `OCULUS_DEV_MAIL_SHOW_TOKENS` set.
 */
export function mailerFromEnv(env: Env, options: MailerFromEnvOptions): Mailer {
  const production = isProduction(env);
  if (
    production &&
    (set(env, MAIL_ENV.devDir) !== undefined || set(env, MAIL_ENV.devShowTokens) !== undefined)
  ) {
    throw new MailConfigError(
      `refusing to start: ${MAIL_ENV.devDir} and ${MAIL_ENV.devShowTokens} are for development only.`,
    );
  }
  const originText = set(env, ADMIN_ORIGIN_ENV);
  if (set(env, MAIL_ENV.host) !== undefined) {
    const config = smtpConfigFromEnv(env, options.readFile);
    if (originText === undefined) {
      throw new MailConfigError(`${ADMIN_ORIGIN_ENV} must be set: email links are built from it.`);
    }
    return createMailer({
      transport: smtpTransport(config),
      adminOrigin: originOrThrow(originText, production),
      production,
      log: options.log,
      ...(options.outbox === undefined ? {} : { outbox: options.outbox }),
    });
  }
  if (production) {
    throw new MailConfigError(
      `refusing to start: no password reset sender (mail) is configured: set ${MAIL_ENV.host} and ${MAIL_ENV.from} (D-085).`,
    );
  }
  return createMailer({
    transport: devTransport({
      env,
      log: options.log,
      ...(options.write === undefined ? {} : { write: options.write }),
    }),
    // Development without an admin origin: links point at localhost.
    adminOrigin: originOrThrow(originText ?? "http://localhost", production),
    production,
    log: options.log,
    ...(options.outbox === undefined ? {} : { outbox: options.outbox }),
  });
}

function originOrThrow(origin: string, production: boolean): string {
  try {
    return checkAdminOrigin(origin, production);
  } catch {
    throw new MailConfigError(
      `${ADMIN_ORIGIN_ENV} must be a bare https origin (http only for localhost in development).`,
    );
  }
}
