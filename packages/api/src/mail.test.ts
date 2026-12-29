// The mail senders (T-040, D-085), against a fake SMTP server in this
// process: the messages' content and escaping, CR/LF refusal, the outbox's
// retries with backoff and a cap, time limits and closing, the per-recipient
// limit, logs that never hold a token or an address, the configuration's
// refusals, and the development sender refused in production. Every
// address, name and token is invented.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  createMailer,
  devTransport,
  mailerFromEnv,
  MailConfigError,
  smtpConfigFromEnv,
  smtpTransport,
  type Mailer,
} from "./mail.js";
import {
  checkAdminOrigin,
  escapeHtml,
  MailContentError,
  MAX_DEED_COPY_BYTES,
  renderDeedCopy,
  renderInvitation,
  renderPasswordChanged,
  renderPasswordReset,
  renderSecondStepAlert,
  renderTwoStepSetup,
  renderTwoStepChanged,
  renderUpdateRolledBack,
  renderTwoStepCode,
  renderSystemManagerNotice,
} from "./mail-messages.js";
import {
  classifyMailError,
  createOutbox,
  isRealSender,
  laneOf,
  MailRefusedError,
} from "./mail-outbox.js";
import { parseMail, startFakeSmtp, type FakeSmtp } from "./smtp-server.fixtures.js";
import type { ApiLogRecord } from "./staff-api.js";

const ORIGIN = "https://admin.invented.example";
const TOKEN = "Inv3nted-T0ken_" + "a".repeat(28);
const TOKEN_2 = "Second-Inv3nted_" + "b".repeat(27);
const TO = "ada.invented@example.org";
const LATER = new Date(Date.now() + 30 * 60_000).toISOString();
const abort = new AbortController();
const SIGNAL = abort.signal;

let smtp: FakeSmtp;
const mailers: Mailer[] = [];
const logs: ApiLogRecord[] = [];

function log(record: ApiLogRecord): void {
  logs.push(record);
}

const ENV = {
  NODE_ENV: "test",
  OCULUS_SMTP_HOST: "127.0.0.1",
  OCULUS_SMTP_TLS: "none",
  OCULUS_MAIL_FROM: "oculus@invented.example",
  OCULUS_ADMIN_ORIGIN: ORIGIN,
};

/** A mailer to the fake server with quick retries. */
function mailer(
  outbox: Parameters<typeof createMailer>[0]["outbox"] = {},
  env: Record<string, string> = {},
): Mailer {
  const config = smtpConfigFromEnv({ ...ENV, OCULUS_SMTP_PORT: String(smtp.port), ...env });
  const made = createMailer({
    transport: smtpTransport(config, { timeoutsMs: 2_000 }),
    adminOrigin: ORIGIN,
    production: false,
    log,
    outbox: { baseDelayMs: 10, maxDelayMs: 40, sendTimeoutMs: 5_000, ...outbox },
  });
  mailers.push(made);
  return made;
}

function reset(email = TO, token = TOKEN) {
  return { email, token, expiresAt: LATER, requestedBy: "self" as const };
}

beforeAll(async () => {
  smtp = await startFakeSmtp();
});

afterEach(async () => {
  await Promise.all(mailers.splice(0).map((m) => m.close()));
  smtp.reset();
  logs.length = 0;
});

afterAll(async () => {
  await smtp.close();
});

describe("the messages", () => {
  it("builds the reset link from the configured origin only, with the token in the fragment", () => {
    const mail = renderPasswordReset(reset(), ORIGIN);
    expect(mail.text).toContain(`${ORIGIN}/reset#${TOKEN}`);
    expect(mail.html).toContain(`<a href="${ORIGIN}/reset#${TOKEN}">`);
    expect(mail.subject).toBe("Reset your Oculus password");
    expect(mail.subject).not.toContain(TOKEN);
    // Every link in the HTML is on the admin's origin, and nothing is loaded.
    for (const [, url] of mail.html.matchAll(/(?:href|src)="([^"]*)"/g)) {
      expect(url?.startsWith(`${ORIGIN}/`)).toBe(true);
    }
    expect(mail.html).not.toMatch(/<img|<link|<style|<script|src=|url\(/i);
    expect(mail.secrets).toEqual([TOKEN]);
    expect(mail.notAfter).toBe(Date.parse(LATER));
  });

  it("words a system admin's link differently, and says when it stops working", () => {
    const mail = renderPasswordReset(
      { ...reset(), requestedBy: "system_admin", expiresAt: "2026-11-24T17:35:00.000Z" },
      ORIGIN,
    );
    expect(mail.text).toContain("system administrator sent you this link");
    expect(mail.text).toContain("17:35 UTC on 24 November 2026");
  });

  it("shows the set-up code as text, never in a URL, and links to the sign-in page", () => {
    const mail = renderTwoStepSetup({ email: TO, token: TOKEN, expiresAt: LATER }, ORIGIN);
    expect(mail.subject).toBe("Your Oculus set-up code");
    expect(mail.text).toContain(`\n\n${TOKEN}\n\n`);
    expect(mail.text).toContain(`${ORIGIN}/sign-in`);
    for (const [, url] of mail.html.matchAll(/href="([^"]*)"/g)) {
      expect(url).not.toContain(TOKEN);
    }
  });

  it("sends an emailed two-step code as text with what it is for, how long it lasts and who never asks (T-104b)", () => {
    const mail = renderTwoStepCode(
      { email: TO, code: "042917", expiresAt: LATER, purpose: "sign_in" },
      ORIGIN,
    );
    expect(mail.kind).toBe("two_step_code");
    expect(mail.subject).toBe("Your Oculus code");
    expect(mail.text).toContain("\n\n042917\n\n");
    expect(mail.text).toContain("to finish signing in");
    expect(mail.text).toContain("10 minutes");
    expect(mail.text).toContain("Nobody from your organization or from Oculus will ever ask you");
    expect(mail.secrets).toEqual(["042917"]);
    for (const [, url] of mail.html.matchAll(/href="([^"]*)"/g)) {
      expect(url).not.toContain("042917");
    }
    expect(
      renderTwoStepCode({ email: TO, code: "042917", expiresAt: LATER, purpose: "reauth" }, ORIGIN)
        .text,
    ).toContain("before a change");
    expect(laneOf("two_step_code")).toBe("link");
    for (const code of ["42917", "0429170", "04291a", ""]) {
      expect(() =>
        renderTwoStepCode({ email: TO, code, expiresAt: LATER, purpose: "sign_in" }, ORIGIN),
      ).toThrow();
    }
  });

  it("tells the person their password was changed, with no token and only the sign-in link", () => {
    const mail = renderPasswordChanged(
      { email: TO, changedAt: "2026-11-24T17:35:00.000Z" },
      ORIGIN,
    );
    expect(mail.subject).toBe("Your Oculus password was changed");
    expect(mail.text).toContain("17:35 UTC on 24 November 2026");
    expect(mail.secrets).toEqual([]);
    expect([...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
      `${ORIGIN}/sign-in`,
    ]);
    expect(mail.text).not.toContain("#");
  });

  it("tells system managers an automatic update was rolled back at start, naming both versions (S-168)", () => {
    const mail = renderUpdateRolledBack(
      { email: TO, at: "2026-12-02T09:35:00.000Z", version: "0.3.0", to: "0.2.1" },
      ORIGIN,
    );
    expect(mail.kind).toBe("update_rolled_back");
    expect(mail.subject).toBe("Oculus went back to the previous version after an automatic update");
    expect(mail.text).toContain(
      "Oculus 0.3.0, installed by an automatic update, didn't start cleanly",
    );
    expect(mail.text).toContain("went back to 0.2.1");
    expect(mail.secrets).toEqual([]);
    expect([...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
      `${ORIGIN}/sign-in`,
    ]);
    expect(laneOf("update_rolled_back")).toBe("notice");
    // Only version numbers are put in the text.
    expect(() =>
      renderUpdateRolledBack(
        { email: TO, at: "2026-12-02T09:35:00.000Z", version: "0.3.0 <b>", to: "0.2.1" },
        ORIGIN,
      ),
    ).toThrow();
  });

  it("tells the person two-step sign-in was set up from their account (S-318)", () => {
    const mail = renderTwoStepChanged(
      { email: TO, changedAt: "2026-12-08T10:00:00.000Z", change: "set_up" },
      ORIGIN,
    );
    expect(mail.subject).toBe("Two-step sign-in was set up for your Oculus account");
    expect(mail.text).not.toContain("Emailed codes");
    expect(mail.secrets).toEqual([]);
  });

  it("tells every system manager who was made or asked about, with names as text (S-290)", () => {
    const made = renderSystemManagerNotice(
      {
        email: TO,
        what: "made",
        subjectName: "Bea <b>Invented</b>",
        byName: "Ada Invented",
        at: "2026-12-08T10:00:00.000Z",
      },
      ORIGIN,
    );
    expect(made.kind).toBe("system_manager_notice");
    expect(made.subject).toBe("Someone was made an Oculus system manager");
    expect(made.text).toContain("Ada Invented made Bea <b>Invented</b> a system manager");
    expect(made.html).not.toContain("<b>Invented</b>");
    expect(laneOf("system_manager_notice")).toBe("notice");
    const removal = renderSystemManagerNotice(
      {
        email: TO,
        what: "removal_asked",
        action: "disable",
        subjectName: "Bea Invented",
        byName: "Ada Invented",
        at: "2026-12-08T10:00:00.000Z",
      },
      ORIGIN,
    );
    expect(removal.text).toContain("asked to disable the account of Bea Invented");
    expect([...removal.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
      `${ORIGIN}/sign-in`,
    ]);
  });

  it("tells the person their two-step sign-in moved to an app, with no code and only the sign-in link (T-104d)", () => {
    const mail = renderTwoStepChanged({ email: TO, changedAt: "2026-11-24T17:35:00.000Z" }, ORIGIN);
    expect(mail.kind).toBe("two_step_changed");
    expect(mail.subject).toBe("Your Oculus two-step sign-in now uses an authenticator app");
    expect(mail.text).toContain("17:35 UTC on 24 November 2026");
    expect(mail.text).toContain("Emailed codes and the old recovery codes no longer work");
    expect(mail.secrets).toEqual([]);
    expect(mail.text).not.toMatch(/\b\d{6}\b/);
    expect([...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
      `${ORIGIN}/sign-in`,
    ]);
    expect(laneOf("two_step_changed")).toBe("notice");
    const code = renderTwoStepCode(
      { email: TO, code: "042917", expiresAt: LATER, purpose: "move" },
      ORIGIN,
    );
    expect(code.text).toContain("to start using an authenticator app for Oculus");
  });

  it("warns the person, and sends admins one summary by address only with a cap", () => {
    const at = "2026-11-24T17:35:00.000Z";
    const own = renderSecondStepAlert({ to: "person", email: TO, failures: 15, at }, ORIGIN);
    expect(own.subject).toBe("Someone may know your Oculus password");
    expect(own.text).toContain("15 wrong codes by 17:35 UTC on 24 November 2026");
    expect(own.text).toContain(`${ORIGIN}/sign-in`);
    const people = Array.from({ length: 50 }, (_, i) => ({
      email: `person${String(i)}.invented@example.org`,
      failures: 1 + i,
      at,
    }));
    const admin = renderSecondStepAlert(
      { to: "system_admin", email: "admin.invented@example.org", people, more: 7 },
      ORIGIN,
    );
    expect(admin.to).toBe("admin.invented@example.org");
    expect(admin.subject).toBe("Oculus: someone is guessing two-step codes");
    expect(admin.text).toContain("these 57 Oculus accounts");
    expect(admin.text).toContain("person0.invented@example.org: 1 wrong code by 17:35 UTC");
    expect(admin.text).toContain("person49.invented@example.org: 50 wrong codes by");
    expect(admin.text).toContain("And 7 more.");
    for (const mail of [own, admin]) {
      expect([...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
        `${ORIGIN}/sign-in`,
      ]);
      expect(mail.html).not.toMatch(/<img|src=/i);
    }
    // No more than 50 lines, no empty summary, no malformed address or count.
    const bad: unknown[] = [
      { to: "system_admin", email: TO, people: [...people, people[0]], more: 0 },
      { to: "system_admin", email: TO, people: [], more: 3 },
      {
        to: "system_admin",
        email: TO,
        people: [{ email: "Ada <a@example.org>", failures: 1, at }],
        more: 0,
      },
      {
        to: "system_admin",
        email: TO,
        people: [{ email: `${TO}\r\nBcc: x@example.net`, failures: 1, at }],
        more: 0,
      },
      { to: "system_admin", email: TO, people: [{ email: TO, failures: 1, at }], more: -1 },
      { to: "person", email: TO, failures: 0, at },
    ];
    for (const input of bad) {
      expect(() => renderSecondStepAlert(input as never, ORIGIN)).toThrow(MailContentError);
    }
  });

  it("gives when the codes were typed, while the email lives from the alert's time (S-054c)", () => {
    const at = "2026-11-25T18:00:00.000Z";
    const codesAt = "2026-11-24T17:35:00.000Z";
    const own = renderSecondStepAlert(
      { to: "person", email: TO, failures: 2, at, codesAt },
      ORIGIN,
    );
    expect(own.text).toContain("2 wrong codes by 17:35 UTC on 24 November 2026");
    // Codes told a day on (a first code, a rare cleanup) still get a day to go out.
    expect(own.notAfter).toBe(Date.parse(at) + 24 * 60 * 60 * 1000);
    const admin = renderSecondStepAlert(
      {
        to: "system_admin",
        email: "admin.invented@example.org",
        people: [{ email: TO, failures: 2, at, codesAt }],
        more: 0,
      },
      ORIGIN,
    );
    expect(admin.text).toContain(`${TO}: 2 wrong codes by 17:35 UTC on 24 November 2026`);
    expect(admin.notAfter).toBe(own.notAfter);
    // A code time after the alert's is never given; a malformed one is refused.
    const after = renderSecondStepAlert(
      { to: "person", email: TO, failures: 1, at: codesAt, codesAt: at },
      ORIGIN,
    );
    expect(after.text).toContain("1 wrong code by 17:35 UTC on 24 November 2026");
    expect(() =>
      renderSecondStepAlert({ to: "person", email: TO, failures: 1, at, codesAt: "soon" }, ORIGIN),
    ).toThrow(MailContentError);
  });

  it("escapes every value in the HTML", () => {
    const name = `<script>alert("x")</script> & 'Friends'`;
    const mail = renderInvitation(
      { email: TO, organizationName: name, token: TOKEN, expiresAt: LATER },
      ORIGIN,
    );
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;Friends&#39;",
    );
    expect(mail.text).toContain(name);
    expect(mail.text).toContain(`${ORIGIN}/invitation#${TOKEN}`);
    expect(escapeHtml(`"'<>&`)).toBe("&quot;&#39;&lt;&gt;&amp;");
  });

  it("refuses CR, LF and other controls in any value, a malformed address, token or expiry", () => {
    const bad: [() => unknown, string][] = [
      [() => renderPasswordReset(reset(`${TO}\r\nBcc: spy@example.net`), ORIGIN), "bad_address"],
      [() => renderPasswordReset(reset(`${TO}\n`), ORIGIN), "bad_address"],
      [() => renderPasswordReset(reset("Ada <ada@example.org>"), ORIGIN), "bad_address"],
      [() => renderPasswordReset(reset("ADA@example.org"), ORIGIN), "bad_address"],
      [() => renderPasswordReset(reset(TO, `${TOKEN.slice(1)}\n`), ORIGIN), "bad_token"],
      [() => renderPasswordReset(reset(TO, "short"), ORIGIN), "bad_token"],
      [() => renderPasswordReset({ ...reset(), expiresAt: "tomorrow" }, ORIGIN), "bad_expiry"],
      [
        () => renderPasswordReset({ ...reset(), expiresAt: "2026-02-30T10:00:00.000Z" }, ORIGIN),
        "bad_expiry",
      ],
      [
        () =>
          renderInvitation(
            {
              email: TO,
              organizationName: "Archive\r\nBcc: x@example.net",
              token: TOKEN,
              expiresAt: LATER,
            },
            ORIGIN,
          ),
        "bad_value",
      ],
      [
        () =>
          renderInvitation(
            { email: TO, organizationName: "Archive‮", token: TOKEN, expiresAt: LATER },
            ORIGIN,
          ),
        "bad_value",
      ],
    ];
    for (const [make, code] of bad) {
      let caught: unknown;
      try {
        make();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(MailContentError);
      expect((caught as MailContentError).code).toBe(code);
      // The error names the rule, never the value.
      expect(String(caught)).not.toContain("example");
      expect(String(caught)).not.toContain(TOKEN.slice(1));
    }
  });

  it("takes only a bare https origin (http only for localhost outside production)", () => {
    expect(checkAdminOrigin(ORIGIN, true)).toBe(ORIGIN);
    expect(checkAdminOrigin("http://localhost:3000", false)).toBe("http://localhost:3000");
    for (const bad of [
      "http://localhost:3000",
      "http://admin.invented.example",
      `${ORIGIN}/`,
      `${ORIGIN}/x`,
      "https://user:pw@admin.invented.example",
      "https://admin.invented.example\r\n",
      "javascript:alert(1)",
      "",
    ]) {
      expect(() => checkAdminOrigin(bad, true), bad).toThrow(MailContentError);
    }
    expect(() => checkAdminOrigin("http://evil.example", false)).toThrow(MailContentError);
  });
});

describe("sending over SMTP", () => {
  it("sends plain text plus HTML, with no token in any header", async () => {
    const m = mailer();
    await m.deliverReset(reset(), SIGNAL);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(1);
    const received = smtp.messages[0];
    expect(received?.to).toEqual([TO]);
    expect(received?.from).toBe("oculus@invented.example");
    const mail = parseMail(received?.data ?? "");
    expect(mail.headers.get("subject")).toBe("Reset your Oculus password");
    expect(mail.headers.get("to")).toBe(TO);
    expect(mail.headers.get("from")).toBe("Oculus <oculus@invented.example>");
    expect(mail.headers.get("content-type")).toMatch(/^multipart\/alternative/);
    expect(mail.headerText).not.toContain(TOKEN);
    const expected = renderPasswordReset(reset(), ORIGIN);
    expect(mail.text.replace(/\r\n/g, "\n")).toBe(expected.text);
    expect(mail.html.replace(/\r\n/g, "\n")).toBe(expected.html);
    expect(logs).toEqual([{ event: "mail_sent", operation: "password_reset" }]);
  });

  it("delivers the set-up code and invitations the same way", async () => {
    const m = mailer();
    await m.deliverEnrolment({ email: TO, token: TOKEN, expiresAt: LATER });
    await m.deliverInvitation(
      {
        email: TO,
        organizationId: "00000000-0000-4000-8000-000000000001" as never,
        organizationName: "Invented Archive",
        token: TOKEN_2,
        expiresAt: LATER,
      },
      SIGNAL,
    );
    await m.outbox.idle();
    const subjects = smtp.messages.map((r) => parseMail(r.data).headers.get("subject"));
    expect(subjects.sort()).toEqual(["You're invited to Oculus", "Your Oculus set-up code"]);
  });

  it("delivers the alert and the password-changed notice", async () => {
    const m = mailer();
    await m.deliverAlert({ to: "person", email: TO, failures: 5, at: LATER });
    await m.deliverPasswordChanged({ email: TO, changedAt: LATER });
    await m.outbox.idle();
    const subjects = smtp.messages.map((r) => parseMail(r.data).headers.get("subject"));
    expect(subjects.sort()).toEqual([
      "Someone may know your Oculus password",
      "Your Oculus password was changed",
    ]);
  });

  it("refuses a message with CR or LF before anything reaches the server", async () => {
    const m = mailer();
    await expect(
      m.deliverReset(reset(`${TO}\r\nBcc: spy@example.net`), SIGNAL),
    ).rejects.toBeInstanceOf(MailContentError);
    await expect(
      m.deliverInvitation(
        {
          email: TO,
          organizationId: "00000000-0000-4000-8000-000000000001" as never,
          organizationName: "A\nB",
          token: TOKEN,
          expiresAt: LATER,
        },
        SIGNAL,
      ),
    ).rejects.toBeInstanceOf(MailContentError);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(0);
    expect(smtp.commands.join("\n")).not.toContain("spy@");
    expect(logs.map((r) => r.code)).toEqual(["bad_address", "bad_value"]);
  });

  it("returns before the mail server answers: the send is off the caller's path", async () => {
    smtp.delayGreeting(800);
    const m = mailer();
    const started = performance.now();
    await m.deliverReset(reset(), SIGNAL);
    expect(performance.now() - started).toBeLessThan(100);
    expect(smtp.messages).toHaveLength(0);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(1);
  });

  it("retries a temporary refusal with backoff, then sends", async () => {
    smtp.refuseNext(2, "451 4.3.0 try again later");
    const m = mailer();
    await m.deliverReset(reset(), SIGNAL);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(1);
    expect(logs).toEqual([
      { event: "mail_retry", operation: "password_reset", code: "rejected_temporary" },
      { event: "mail_retry", operation: "password_reset", code: "rejected_temporary" },
      { event: "mail_sent", operation: "password_reset" },
    ]);
  });

  it("stops after the cap", async () => {
    smtp.refuseNext(10, "451 4.3.0 try again later");
    const m = mailer({ maxAttempts: 3 });
    await m.deliverReset(reset(), SIGNAL);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(0);
    expect(smtp.commands.filter((c) => c === "DATA")).toHaveLength(3);
    expect(logs.at(-1)).toEqual({
      event: "mail_failed",
      operation: "password_reset",
      code: "rejected_temporary",
    });
  });

  it("doesn't retry a permanent refusal, and logs no address the server quoted", async () => {
    smtp.refuseNext(1, `550 5.1.1 <${TO}>: Recipient address rejected: ${TOKEN}`);
    const m = mailer();
    await m.deliverReset(reset(), SIGNAL);
    await m.outbox.idle();
    expect(smtp.commands.filter((c) => c === "DATA")).toHaveLength(1);
    expect(logs).toEqual([
      { event: "mail_failed", operation: "password_reset", code: "rejected_permanent" },
    ]);
  });

  it("doesn't retry once the link would have expired", async () => {
    smtp.refuseNext(1, "451 4.3.0 try again later");
    const m = mailer({ baseDelayMs: 60_000, maxDelayMs: 60_000 });
    await m.deliverReset(
      { ...reset(), expiresAt: new Date(Date.now() + 90_000).toISOString() },
      SIGNAL,
    );
    await m.outbox.idle();
    expect(logs).toEqual([
      { event: "mail_failed", operation: "password_reset", code: "rejected_temporary" },
    ]);
  });

  it("gives a stalled server a time limit, and retries it", async () => {
    smtp.stallNext(1);
    const m = mailer({ sendTimeoutMs: 300 });
    await m.deliverReset(reset(), SIGNAL);
    await m.outbox.idle();
    expect(logs[0]).toEqual({ event: "mail_retry", operation: "password_reset", code: "timeout" });
    expect(smtp.messages).toHaveLength(1);
  });

  it("requires STARTTLS by default: a server without it gets no message", async () => {
    const config = smtpConfigFromEnv({
      ...ENV,
      OCULUS_SMTP_TLS: undefined,
      OCULUS_SMTP_HOST: "localhost",
      OCULUS_SMTP_PORT: String(smtp.port),
    });
    expect(config.tls).toBe("starttls");
    const m = createMailer({
      transport: smtpTransport(config, { timeoutsMs: 2_000 }),
      adminOrigin: ORIGIN,
      production: false,
      log,
      outbox: { baseDelayMs: 10 },
    });
    mailers.push(m);
    await m.deliverReset(reset(), SIGNAL);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(0);
    expect(smtp.commands.some((c) => c.startsWith("MAIL"))).toBe(false);
    expect(logs).toEqual([{ event: "mail_failed", operation: "password_reset", code: "tls" }]);
  });

  it("signs in to the mail server when configured, and fails closed on bad credentials", async () => {
    const authed = await startFakeSmtp({
      auth: { user: "oculus-sender", pass: "invented-smtp-pw" },
    });
    try {
      const make = (pass: string) => {
        const config = smtpConfigFromEnv({
          ...ENV,
          OCULUS_SMTP_PORT: String(authed.port),
          OCULUS_SMTP_USER: "oculus-sender",
          OCULUS_SMTP_PASSWORD: pass,
        });
        const m = createMailer({
          transport: smtpTransport(config, { timeoutsMs: 2_000 }),
          adminOrigin: ORIGIN,
          production: false,
          log,
          outbox: { baseDelayMs: 10 },
        });
        mailers.push(m);
        return m;
      };
      const wrong = make("not-the-pw");
      await wrong.deliverReset(reset(), SIGNAL);
      await wrong.outbox.idle();
      expect(authed.messages).toHaveLength(0);
      expect(logs).toEqual([{ event: "mail_failed", operation: "password_reset", code: "auth" }]);
      const right = make("invented-smtp-pw");
      await right.deliverReset(reset(), SIGNAL);
      await right.outbox.idle();
      expect(authed.messages).toHaveLength(1);
      expect(JSON.stringify(logs)).not.toContain("invented-smtp-pw");
    } finally {
      await authed.close();
    }
  });

  it("limits messages per recipient", async () => {
    const m = mailer({ perRecipientPerHour: 2 });
    await m.deliverReset(reset(), SIGNAL);
    await m.deliverReset(reset(), SIGNAL);
    await expect(m.deliverReset(reset(), SIGNAL)).rejects.toBeInstanceOf(MailRefusedError);
    // Another recipient isn't held back.
    await m.deliverReset(reset("grace.invented@example.org"), SIGNAL);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(3);
    expect(logs).toContainEqual({
      event: "mail_refused",
      operation: "password_reset",
      code: "recipient_limit",
    });
  });

  it("refuses when full or closed, and an aborted hand-over", async () => {
    smtp.delayGreeting(300);
    const m = mailer({ maxQueued: 1 });
    const before = smtp.connections();
    await m.deliverReset(reset(), SIGNAL);
    await expect(m.deliverReset(reset("grace.invented@example.org"), SIGNAL)).rejects.toThrow(
      /queue_full/,
    );
    const gone = new AbortController();
    gone.abort();
    await expect(m.deliverReset(reset(), gone.signal)).rejects.toThrow(/aborted/);
    // Closed while the first is being sent (connected, waiting for the greeting).
    while (smtp.connections() === before) await new Promise((r) => setTimeout(r, 5));
    await m.close();
    await expect(m.deliverReset(reset(), SIGNAL)).rejects.toThrow(/closed/);
    // The send in progress was stopped.
    expect(smtp.messages).toHaveLength(0);
    expect(logs).toContainEqual({
      event: "mail_dropped",
      operation: "password_reset",
      code: "aborted",
    });
  });

  it("never logs a token or an address", async () => {
    smtp.refuseNext(1, `451 4.2.0 <${TO}> mailbox busy ${TOKEN}`);
    const m = mailer();
    await m.deliverReset(reset(), SIGNAL);
    await m.deliverEnrolment({ email: TO, token: TOKEN_2, expiresAt: LATER });
    await m.outbox.idle();
    const text = JSON.stringify(logs);
    expect(logs.length).toBeGreaterThan(2);
    for (const secret of [TOKEN, TOKEN_2, TO, "example.org", "invented.example"]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("two lanes, longer retries for notices, TLS failures and closing (review M1, M2, L2 to L4, L6)", () => {
  const notice = (email = TO) => ({ to: "person" as const, email, failures: 5, at: LATER });

  it("puts notices in their own lane, so they never use up a person's link limit or the queue", async () => {
    expect(laneOf("password_reset")).toBe("link");
    expect(laneOf("two_step_setup")).toBe("link");
    expect(laneOf("invitation")).toBe("link");
    expect(laneOf("two_step_alert")).toBe("notice");
    expect(laneOf("password_changed")).toBe("notice");
    smtp.delayGreeting(200);
    const m = mailer({
      perRecipientPerHour: 2,
      maxQueued: 5,
      notices: { perRecipientPerHour: 3, maxQueued: 4 },
    });
    for (let i = 0; i < 3; i++) await m.deliverAlert(notice());
    await expect(m.deliverAlert(notice())).rejects.toThrow(/recipient_limit/);
    await m.deliverAlert(notice("grace.invented@example.org"));
    await expect(m.deliverAlert(notice("grace.invented@example.org"))).rejects.toThrow(
      /queue_full/,
    );
    expect(m.outbox.room("notice")).toBe(0);
    // The person's own reset links still go: their lane is untouched.
    await m.deliverReset(reset(), SIGNAL);
    await m.deliverReset(reset(), SIGNAL);
    expect(m.outbox.room("link")).toBe(3);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(6);
  });

  it("retries notices far longer than links", async () => {
    smtp.refuseNext(7, "451 4.3.0 try again later");
    const m = mailer({ notices: { baseDelayMs: 5, maxDelayMs: 20 } });
    await m.deliverAlert(notice());
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(1);
    expect(logs.filter((r) => r.event === "mail_retry")).toHaveLength(7);
    smtp.reset();
    logs.length = 0;
    smtp.refuseNext(7, "451 4.3.0 try again later");
    const l = mailer();
    await l.deliverReset(reset(), SIGNAL);
    await l.outbox.idle();
    expect(smtp.messages).toHaveLength(0);
    expect(logs.at(-1)).toMatchObject({ event: "mail_failed", code: "rejected_temporary" });
  });

  it("never sends a message whose time is up, the first try included", async () => {
    const m = mailer();
    await m.deliverReset(
      { ...reset(), expiresAt: new Date(Date.now() + 30_000).toISOString() },
      SIGNAL,
    );
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(0);
    expect(logs).toEqual([{ event: "mail_failed", operation: "password_reset", code: "expired" }]);
  });

  it("classifies a TLS failure under ESOCKET as tls and doesn't retry it", async () => {
    expect(
      classifyMailError({ code: "ESOCKET", originalCode: "DEPTH_ZERO_SELF_SIGNED_CERT" }),
    ).toBe("tls");
    expect(
      classifyMailError({ code: "ESOCKET", cause: { code: "ERR_TLS_CERT_ALTNAME_INVALID" } }),
    ).toBe("tls");
    expect(classifyMailError({ code: "ESOCKET", originalCode: "EPROTO" })).toBe("tls");
    expect(classifyMailError({ code: "ESOCKET", originalCode: "ECONNREFUSED" })).toBe("network");
    // Implicit TLS against a server that speaks plain text: a handshake failure.
    const m = mailer({}, { OCULUS_SMTP_TLS: "implicit", OCULUS_SMTP_HOST: "localhost" });
    await m.deliverReset(reset(), SIGNAL);
    await m.outbox.idle();
    expect(logs).toEqual([{ event: "mail_failed", operation: "password_reset", code: "tls" }]);
  });

  it("refuses a certificate it can't verify, without retrying, and accepts one from a trusted CA", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-smtp-tls-"));
    try {
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey",
          "ec",
          "-pkeyopt",
          "ec_paramgen_curve:prime256v1",
          "-nodes",
          "-keyout",
          join(dir, "key.pem"),
          "-out",
          join(dir, "cert.pem"),
          "-days",
          "1",
          "-subj",
          "/CN=localhost",
          "-addext",
          "subjectAltName=DNS:localhost",
        ],
        { stdio: "ignore" },
      );
      const key = readFileSync(join(dir, "key.pem"), "utf8");
      const cert = readFileSync(join(dir, "cert.pem"), "utf8");
      const secure = await startFakeSmtp({ tls: { key, cert } });
      try {
        const config = smtpConfigFromEnv({
          ...ENV,
          OCULUS_SMTP_HOST: "localhost",
          OCULUS_SMTP_TLS: "implicit",
          OCULUS_SMTP_PORT: String(secure.port),
        });
        const make = (ca?: string) => {
          const made = createMailer({
            transport: smtpTransport(config, {
              timeoutsMs: 2_000,
              ...(ca === undefined ? {} : { ca }),
            }),
            adminOrigin: ORIGIN,
            production: false,
            log,
            outbox: { baseDelayMs: 10 },
          });
          mailers.push(made);
          return made;
        };
        const untrusted = make();
        await untrusted.deliverReset(reset(), SIGNAL);
        await untrusted.outbox.idle();
        expect(logs).toEqual([{ event: "mail_failed", operation: "password_reset", code: "tls" }]);
        expect(secure.messages).toHaveLength(0);
        const trusted = make(cert);
        await trusted.deliverReset(reset(), SIGNAL);
        await trusted.outbox.idle();
        expect(secure.messages).toHaveLength(1);
      } finally {
        await secure.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("gives up waiting on close after its deadline, even if a send ignores the signal", async () => {
    const stuck = { send: () => new Promise<void>(() => undefined) };
    const outbox = createOutbox({ transport: stuck, log, closeTimeoutMs: 100 });
    outbox.enqueue(renderPasswordReset(reset(), ORIGIN));
    await new Promise((r) => setTimeout(r, 20));
    const started = performance.now();
    await outbox.close();
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe("classifyMailError", () => {
  it("reads only the error's own code and responseCode, never a getter", () => {
    expect(classifyMailError({ code: "ECONNECTION" })).toBe("network");
    expect(classifyMailError({ code: "ETIMEDOUT" })).toBe("timeout");
    expect(classifyMailError({ code: "EAUTH", responseCode: 535 })).toBe("auth");
    // RFC 4954's "Temporary authentication failure" says nothing of the password (S-2004).
    expect(classifyMailError({ code: "EAUTH", responseCode: 454 })).toBe("rejected_temporary");
    expect(classifyMailError({ code: "EENVELOPE", responseCode: 550 })).toBe("rejected_permanent");
    expect(classifyMailError({ code: "EMESSAGE", responseCode: 451 })).toBe("rejected_temporary");
    expect(classifyMailError({ code: "EPROTOCOL", responseCode: 503 })).toBe("rejected_temporary");
    expect(classifyMailError(new Error("x"))).toBe("unknown");
    expect(classifyMailError(null)).toBe("unknown");
    let read = false;
    const sly = {
      get code() {
        read = true;
        return "EAUTH";
      },
    };
    expect(classifyMailError(sly)).toBe("unknown");
    expect(read).toBe(false);
  });

  it("validates the outbox's settings", () => {
    const transport = { send: () => Promise.resolve() };
    expect(() => createOutbox({ transport, log, maxAttempts: 0 })).toThrow(TypeError);
    expect(() => createOutbox({ transport, log, concurrency: 1.5 })).toThrow(TypeError);
  });
});

describe("configuration from the environment", () => {
  const SECRET = "invented-secret-value";

  function refusal(env: Record<string, string | undefined>, readFile?: (p: string) => string) {
    try {
      smtpConfigFromEnv(env, readFile);
    } catch (error) {
      expect(error).toBeInstanceOf(MailConfigError);
      expect(String(error)).not.toContain(SECRET);
      return String(error);
    }
    throw new Error("not refused");
  }

  it("requires TLS by default and allows none only for this machine", () => {
    const base = {
      OCULUS_SMTP_HOST: "smtp.invented.example",
      OCULUS_MAIL_FROM: "o@invented.example",
    };
    const config = smtpConfigFromEnv(base);
    expect(config).toMatchObject({ tls: "starttls", port: 587 });
    expect(smtpConfigFromEnv({ ...base, OCULUS_SMTP_TLS: "implicit" }).port).toBe(465);
    expect(refusal({ ...base, OCULUS_SMTP_TLS: "none" })).toMatch(/this machine/);
    expect(refusal({ ...base, OCULUS_SMTP_TLS: "maybe" })).toMatch(/OCULUS_SMTP_TLS/);
    expect(refusal({ ...base, OCULUS_SMTP_PORT: "99999" })).toMatch(/OCULUS_SMTP_PORT/);
    expect(refusal({ ...base, OCULUS_SMTP_HOST: `smtp.example\r\n${SECRET}` })).toMatch(
      /OCULUS_SMTP_HOST/,
    );
    expect(refusal({ OCULUS_SMTP_HOST: "smtp.invented.example" })).toMatch(/OCULUS_MAIL_FROM/);
    expect(refusal({ ...base, OCULUS_MAIL_FROM_NAME: `Oculus\r\nBcc: ${SECRET}` })).toMatch(
      /OCULUS_MAIL_FROM_NAME/,
    );
  });

  it("takes the password from the environment or a file, never both, never shown", () => {
    const base = {
      OCULUS_SMTP_HOST: "smtp.invented.example",
      OCULUS_MAIL_FROM: "o@invented.example",
      OCULUS_SMTP_USER: "sender",
    };
    expect(smtpConfigFromEnv({ ...base, OCULUS_SMTP_PASSWORD: SECRET }).password).toBe(SECRET);
    const fromFile = smtpConfigFromEnv(
      { ...base, OCULUS_SMTP_PASSWORD_FILE: "/run/x" },
      () => `${SECRET}\n`,
    );
    expect(fromFile.password).toBe(SECRET);
    expect(
      refusal({ ...base, OCULUS_SMTP_PASSWORD: SECRET, OCULUS_SMTP_PASSWORD_FILE: "/run/x" }),
    ).toMatch(/not both/);
    expect(refusal(base)).toMatch(/go together/);
    expect(
      refusal({ ...base, OCULUS_SMTP_PASSWORD_FILE: `/nonexistent/${SECRET}` }, () => {
        throw new Error(`ENOENT /nonexistent/${SECRET}`);
      }),
    ).toMatch(/can't be read/);
    expect(refusal({ ...base, OCULUS_SMTP_PASSWORD: `${SECRET}\r\n` })).toMatch(/password/);
  });
});

describe("the development sender", () => {
  const DEV = { NODE_ENV: "development" };

  it("is refused in production, however it is asked for", () => {
    expect(() => devTransport({ env: {}, log })).toThrow(/production/);
    expect(() => devTransport({ env: { NODE_ENV: "production" }, log })).toThrow(/production/);
    expect(() => mailerFromEnv({ NODE_ENV: "production" }, { log })).toThrow(/reset sender/);
    expect(() =>
      mailerFromEnv({ ...ENV, NODE_ENV: "production", OCULUS_DEV_MAIL_SHOW_TOKENS: "1" }, { log }),
    ).toThrow(/development only/);
    expect(() =>
      mailerFromEnv({ ...ENV, NODE_ENV: "production", OCULUS_DEV_MAIL_DIR: "/tmp" }, { log }),
    ).toThrow(/development only/);
  });

  it("refuses to send if the environment turns to production", async () => {
    const env: Record<string, string> = { ...DEV };
    const transport = devTransport({ env, log });
    env.NODE_ENV = "production";
    await expect(
      transport.send(renderPasswordReset(reset(), ORIGIN), SIGNAL),
    ).rejects.toBeInstanceOf(MailConfigError);
  });

  it("logs the kind only, and shows the token only with the explicit flag", async () => {
    const written: string[] = [];
    const quiet = mailerFromEnv(DEV, { log, write: (t) => written.push(t) });
    mailers.push(quiet);
    await quiet.deliverReset(reset(), SIGNAL);
    await quiet.outbox.idle();
    expect(written).toEqual([]);
    expect(logs).toContainEqual({ event: "mail_dev", operation: "password_reset" });
    expect(JSON.stringify(logs)).not.toContain(TOKEN);

    const loud = mailerFromEnv(
      { ...DEV, OCULUS_DEV_MAIL_SHOW_TOKENS: "1" },
      { log, write: (t) => written.push(t) },
    );
    mailers.push(loud);
    await loud.deliverReset(reset(), SIGNAL);
    await loud.outbox.idle();
    expect(written.join("")).toContain(`http://localhost/reset#${TOKEN}`);
    expect(() => mailerFromEnv({ ...DEV, OCULUS_DEV_MAIL_SHOW_TOKENS: "yes" }, { log })).toThrow(
      /may only be 1/,
    );
  });

  it("writes messages to a folder with the token hidden unless asked", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-dev-mail-"));
    try {
      const hidden = mailerFromEnv({ ...DEV, OCULUS_DEV_MAIL_DIR: dir }, { log });
      mailers.push(hidden);
      await hidden.deliverReset(reset(), SIGNAL);
      await hidden.outbox.idle();
      const shown = mailerFromEnv(
        { ...DEV, OCULUS_DEV_MAIL_DIR: dir, OCULUS_DEV_MAIL_SHOW_TOKENS: "1" },
        { log },
      );
      mailers.push(shown);
      await shown.deliverReset(reset(TO, TOKEN_2), SIGNAL);
      await shown.outbox.idle();
      const files = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8"));
      expect(files).toHaveLength(2);
      expect(files.join("\n")).not.toContain(TOKEN);
      expect(files.join("\n")).toContain("[token hidden]");
      expect(files.join("\n")).toContain(TOKEN_2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the donor's copy of a signed deed (T-067f4a)", () => {
  const PDF = Buffer.concat([
    Buffer.from("%PDF-1.7\n% invented signed deed\n"),
    Buffer.alloc(3000, 0x41),
    Buffer.from("\n%%EOF\n"),
  ]);
  const copy = (over: Record<string, unknown> = {}) => ({
    email: TO,
    organizationName: "Invented Historical Society",
    signedAt: "2026-11-29T15:04:00.000Z",
    digest: "ab".repeat(32),
    fileName: "signed-deed-2026-11-29-0123abcd.pdf",
    pdf: new Uint8Array(PDF),
    ...over,
  });

  it("thanks the donor, gives the digest, has no link, and attaches the PDF", () => {
    const mail = renderDeedCopy(copy());
    expect(mail.kind).toBe("deed_copy");
    expect(mail.to).toBe(TO);
    expect(mail.subject).toBe("Your signed deed of gift");
    expect(mail.text).toContain("Thank you for your gift to Invented Historical Society.");
    expect(mail.text).toContain("ab".repeat(32));
    expect(mail.text).not.toMatch(/https?:/);
    expect(mail.html).not.toContain("<a ");
    expect(mail.secrets).toEqual([]);
    expect(mail.attachments).toHaveLength(1);
    expect(mail.attachments?.[0]?.fileName).toBe("signed-deed-2026-11-29-0123abcd.pdf");
    expect(mail.attachments?.[0]?.contentType).toBe("application/pdf");
    expect(Buffer.from(mail.attachments?.[0]?.content ?? []).equals(PDF)).toBe(true);
    expect(laneOf("deed_copy")).toBe("notice");
    // Every other message has none.
    expect(renderPasswordChanged({ email: TO, changedAt: LATER }, ORIGIN).attachments).toBe(
      undefined,
    );
  });

  it("refuses a malformed address, name, digest, file name or PDF", () => {
    const bad: Record<string, unknown>[] = [
      { email: "Ada <ada@example.org>" },
      { email: `${TO}\r\nBcc: spy@example.net` },
      { organizationName: "Society\r\nBcc: x@example.net" },
      { organizationName: "" },
      { signedAt: "yesterday" },
      { digest: "AB".repeat(32) },
      { digest: "ab" },
      { fileName: "../signed.pdf" },
      { fileName: "signed deed.pdf" },
      { fileName: "signed-deed.exe" },
      { fileName: 'a".pdf' },
      { pdf: new Uint8Array(Buffer.from("<html>not a pdf</html>")) },
      { pdf: new Uint8Array(0) },
      { pdf: "%PDF-1.7" },
      { pdf: new Uint8Array(MAX_DEED_COPY_BYTES + 1).fill(0x25) },
    ];
    for (const over of bad) {
      expect(() => renderDeedCopy(copy(over)), JSON.stringify(Object.keys(over))).toThrow(
        MailContentError,
      );
    }
  });

  it("is sent over SMTP with the PDF as an attachment, and logs the kind only", async () => {
    const m = mailer();
    await m.deliverDeedCopy(copy());
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(1);
    const raw = smtp.messages[0]?.data ?? "";
    const parsed = parseMail(raw);
    expect(parsed.headers.get("subject")).toBe("Your signed deed of gift");
    expect(raw).toMatch(
      /Content-Type: application\/pdf; name="?signed-deed-2026-11-29-0123abcd\.pdf/,
    );
    expect(raw.replace(/\r\n[ \t]+/g, " ")).toContain(
      "Content-Disposition: attachment; filename=signed-deed-2026-11-29-0123abcd.pdf",
    );
    // The PDF's bytes, base64 in the message, come back whole.
    const part = raw.split(/\r\n--/).find((p) => p.includes("application/pdf")) ?? "";
    const body = part.slice(part.indexOf("\r\n\r\n") + 4);
    expect(Buffer.from(body.replace(/\s+/g, ""), "base64").equals(PDF)).toBe(true);
    expect(logs).toContainEqual({ event: "mail_sent", operation: "deed_copy" });
    expect(JSON.stringify(logs)).not.toContain(TO);
  });

  it("is refused before queueing when it can't be built", async () => {
    const m = mailer();
    await expect(m.deliverDeedCopy(copy({ digest: "x" }))).rejects.toBeInstanceOf(MailContentError);
    await m.outbox.idle();
    expect(smtp.messages).toHaveLength(0);
    expect(logs).toContainEqual({
      event: "mail_refused",
      operation: "deed_copy",
      code: "bad_value",
    });
  });

  it("is noted, not attached, by the development sender", async () => {
    const written: string[] = [];
    const dev = mailerFromEnv(
      {
        NODE_ENV: "development",
        OCULUS_ADMIN_ORIGIN: "http://localhost",
        OCULUS_DEV_MAIL_SHOW_TOKENS: "1",
      },
      { log, write: (t) => written.push(t) },
    );
    mailers.push(dev);
    await dev.deliverDeedCopy(copy());
    await dev.outbox.idle();
    expect(written.join("")).toContain(
      `[attached: signed-deed-2026-11-29-0123abcd.pdf, ${String(PDF.length)} bytes]`,
    );
    expect(written.join("")).not.toContain("%PDF-");
  });
});

// S-169 (D-280): "a real sender" is decided in one place, by the transport.
describe("which senders really reach people", () => {
  const closing: Mailer[] = [];
  afterAll(async () => {
    for (const m of closing) await m.close();
  });
  const nothing = (): Promise<void> => Promise.resolve();
  const made = (transport: Parameters<typeof createMailer>[0]["transport"]): Mailer => {
    const m = createMailer({ transport, adminOrigin: ORIGIN, production: false, log });
    closing.push(m);
    return m;
  };

  it("decides each kind in isRealSender", () => {
    expect(isRealSender("smtp")).toBe(true);
    expect(isRealSender("https")).toBe(true);
    expect(isRealSender("development")).toBe(false);
    expect(isRealSender(undefined)).toBe(false);
  });

  it("counts SMTP", () => {
    const config = smtpConfigFromEnv({ ...ENV, OCULUS_SMTP_PORT: "2525" });
    expect(made(smtpTransport(config)).realSender).toBe(true);
    const fromEnv = mailerFromEnv(ENV, { log });
    closing.push(fromEnv);
    expect(fromEnv.realSender).toBe(true);
  });

  it("counts an email service over HTTPS", () => {
    expect(made({ sender: "https", send: nothing }).realSender).toBe(true);
  });

  it("doesn't count the development sender, even with OCULUS_SMTP_HOST in its environment", () => {
    const dev = { NODE_ENV: "development", OCULUS_SMTP_HOST: "smtp.invented.example" };
    expect(made(devTransport({ env: dev, log })).realSender).toBe(false);
    const fromEnv = mailerFromEnv({ NODE_ENV: "development" }, { log, write: () => undefined });
    closing.push(fromEnv);
    expect(fromEnv.realSender).toBe(false);
  });

  it("doesn't count a transport that declares no kind", () => {
    expect(made({ send: nothing }).realSender).toBe(false);
  });
});
