/**
 * Emails in the reader's own language (S-467): the mailer asks for it by the
 * address, waits a moment at most, and sends in English when it can't know.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { EN_BASE, loadCatalog } from "@oculus/core/i18n";
import { MAIL_LANGUAGE_WAIT_MS, createMailer, type Mailer } from "./mail.js";
import {
  renderCareReminder,
  renderInvitation,
  renderItemMessages,
  renderLoanReminder,
  renderSecondStepAlert,
  renderEndedPassword,
  renderSystemManagerNotice,
  renderTwoStepCode,
  type RenderedMail,
} from "./mail-messages.js";
import { CRON_FIX } from "./update-git-status.js";

const TO = "ana@example.org";
const TOKEN = "A".repeat(43);
const ORIGIN = "https://admin.example.org";
const LATER = "2099-11-24T17:35:00.000Z";
const SITE = "0f9d7b52-3c1e-4a57-9a55-0a6f3a1c2b3d";

let mailer: Mailer | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await mailer?.close();
});

function sending(): { mailer: Mailer; sent: RenderedMail[] } {
  const sent: RenderedMail[] = [];
  mailer = createMailer({
    transport: {
      sender: "smtp",
      send: (mail) => {
        sent.push(mail);
        return Promise.resolve();
      },
    },
    adminOrigin: ORIGIN,
    production: true,
    log: () => undefined,
  });
  return { mailer, sent };
}

const reset = { email: TO, token: TOKEN, expiresAt: LATER, requestedBy: "self" } as const;

describe("an email in the reader's language (S-467)", () => {
  it("writes a reset in the language of the person at the address, and says so", async () => {
    const { mailer: m, sent } = sending();
    const asked: string[] = [];
    m.writeIn((email) => {
      asked.push(email);
      return Promise.resolve("es");
    });
    await m.deliverReset(reset, new AbortController().signal);
    await m.outbox.idle();
    expect(asked).toEqual([TO]);
    expect(sent[0]?.subject).toBe("Restablezca su contraseña de Oculus");
    expect(sent[0]?.html).toContain('<html lang="es">');
    expect(sent[0]?.text).toContain("a las 17:35 UTC del 24 de noviembre de 2099");
    // The link and the token are the same in any language.
    expect(sent[0]?.text).toContain(`${ORIGIN}/reset#${TOKEN}`);
    expect(sent[0]?.secrets).toEqual([TOKEN]);
  });

  it("writes in English for someone who follows their browser, or when the language can't be read", async () => {
    const { mailer: m, sent } = sending();
    await m.deliverReset(reset, new AbortController().signal);
    m.writeIn(() => Promise.resolve(null));
    await m.deliverReset(reset, new AbortController().signal);
    m.writeIn(() => Promise.reject(new Error("the database is away")));
    await m.deliverReset(reset, new AbortController().signal);
    // A language with no catalog.
    m.writeIn(() => Promise.resolve("xx"));
    await m.deliverReset(reset, new AbortController().signal);
    await m.outbox.idle();
    expect(sent.map((mail) => mail.subject)).toEqual(Array(4).fill("Reset your Oculus password"));
  });

  it("doesn't hold an email back while the language is looked up", async () => {
    vi.useFakeTimers();
    const { mailer: m } = sending();
    m.writeIn(() => new Promise(() => undefined));
    const handed = m.deliverReset(reset, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(MAIL_LANGUAGE_WAIT_MS);
    await expect(handed).resolves.toBeUndefined();
  });

  it("has Spanish for every email word, with nothing of English left in one", async () => {
    const spanish = (await loadCatalog("es")) ?? {};
    const mails = [
      renderInvitation(
        { email: TO, organizationName: "Casa Museo", token: TOKEN, expiresAt: LATER },
        ORIGIN,
        "es",
      ),
      renderTwoStepCode(
        { email: TO, code: "123456", expiresAt: LATER, purpose: "reauth" },
        ORIGIN,
        "es",
      ),
      renderSecondStepAlert(
        { to: "system_admin", email: TO, people: [{ email: TO, failures: 1, at: LATER }], more: 2 },
        ORIGIN,
        "es",
      ),
      renderSystemManagerNotice(
        {
          email: TO,
          what: "removal_asked",
          action: "disable",
          subjectName: "Luis",
          byName: "Ana",
          at: LATER,
        },
        ORIGIN,
        "es",
      ),
      renderCareReminder(
        {
          email: TO,
          organizationName: "Casa Museo",
          lines: [{ what: "Limpiar", target: "Caja 1", dueOn: "2099-01-01" }],
        },
        ORIGIN,
        "es",
      ),
      renderLoanReminder(
        {
          email: TO,
          organizationName: "Casa Museo",
          loans: [{ number: "P1", direction: "out", endOn: "2099-01-01", owed: 1 }],
        },
        ORIGIN,
        "es",
      ),
      renderItemMessages(
        {
          email: TO,
          siteName: "Casa Museo",
          siteId: SITE,
          kinds: { wrong: 2 },
          urgent: 0,
          items: ["", "Puente"],
          itemCount: 3,
        },
        ORIGIN,
        "es",
      ),
      renderEndedPassword({ email: TO }, ORIGIN, "es"),
    ];
    const english = Object.entries(EN_BASE).filter(
      ([key, words]) => key.startsWith("mail.") && !words.includes("{"),
    );
    for (const mail of mails) {
      expect(mail.html).toContain('lang="es"');
      expect(english.filter(([, words]) => mail.text.includes(words))).toEqual([]);
      expect(`${mail.subject}${mail.text}`).not.toMatch(/mail\.[a-z]|\{[a-z]/);
    }
    expect(mails[3]?.text).toContain("Ana pidió desactivar la cuenta de Luis.");
    expect(mails[5]?.subject).toBe("Vence un préstamo");
    expect(mails[6]?.text).toContain("Sobre: Objeto sin título; Puente; y 1 más.");
    expect(Object.keys(EN_BASE).filter((k) => k.startsWith("mail.") && !(k in spanish))).toEqual(
      [],
    );
  });

  it("gives the same fix for a stopped update job as the Problems screen", () => {
    expect(EN_BASE["mail.job_stopped.fix"]).toBe(CRON_FIX);
  });
});
