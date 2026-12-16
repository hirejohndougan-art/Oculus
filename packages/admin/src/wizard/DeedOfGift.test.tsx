// @vitest-environment jsdom
// "Get a deed of gift signed" (T-183): from an accession to a deed that is
// out for signing: a QR code, an emailed link, the tablet or a printed form.
// Every name here is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import {
  DEED_GIFT_STEPS,
  decodeDeedGift,
  deedGiftAnswerText,
  linkBody,
  tabletUrl,
} from "./DeedOfGift";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCESSION = "a1111111-1111-4111-8111-111111111111";
const TEMPLATE = "b2222222-2222-4222-8222-222222222222";

const accession = (deedStatus: string) => ({
  id: ACCESSION,
  organizationId: "00000000-0000-4000-8000-0000000000aa",
  number: { type: "accession_number", value: "2026.014" },
  sourceAgent: { recordId: "e3333333-3333-4333-8333-333333333333", label: "Invented Donor" },
  receivedOn: "2026-12-01",
  method: "gift",
  materials: "2 × Tin lantern\nBox of letters",
  deedStatus,
  records: [],
});

const answers = (extra: Record<string, unknown> = {}) => {
  const a = decodeDeedGift({
    accessionId: ACCESSION,
    accessionLabel: "2026.014: Invented Donor",
    templateId: TEMPLATE,
    templateLabel: "Standard deed (en)",
    how: "qr",
    ...extra,
  });
  if (a === undefined) throw new Error("expected answers");
  return a;
};

describe("Get a deed of gift signed (T-183)", () => {
  it("walks to a QR code for a one-time link and marks the deed sent", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/accessions": () => [
        200,
        { accessions: [{ accession: accession("missing"), version: 3 }], next: null },
      ],
      [`GET /api/accessions/${ACCESSION}`]: () => [
        200,
        { accession: accession("missing"), version: 3 },
      ],
      [`PUT /api/accessions/${ACCESSION}`]: () => [
        200,
        { accession: accession("sent"), version: 4, nowHeld: [] },
      ],
      "GET /api/deed-templates": () => [
        200,
        {
          templates: [{ id: TEMPLATE, title: "Standard deed", language: "en", status: "approved" }],
        },
      ],
      "POST /api/deed-form-links": () => [
        201,
        {
          link: {
            id: "c4444444-4444-4444-8444-444444444444",
            siteId: SITE_1,
            templateId: TEMPLATE,
            note: "2026.014",
            createdAt: "2026-12-16T10:00:00.000Z",
            expiresAt: "2026-12-30T10:00:00.000Z",
            usedAt: null,
            revokedAt: null,
          },
          path: "/deed-of-gift/link?t=secret",
          url: "https://example.org/deed-of-gift/link?t=secret",
          emailed: false,
        },
      ],
      "GET /api/deed-form-links": () => [200, { links: [] }],
      [`GET /api/accessions/${ACCESSION}/files`]: () => [200, { files: [], maxFileBytes: null }],
    });
    renderAt(`/sites/${SITE_1}/wizards/deed-of-gift`);
    await screen.findByRole("heading", { name: "Which accession is the deed for? (required)" });
    await user.click(await screen.findByRole("button", { name: "Choose" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Which deed of gift form? (required)" });
    await user.click(await screen.findByRole("button", { name: /Deed of gift form/ }));
    await user.click(await screen.findByRole("option", { name: "Standard deed (en)" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Does the deed cover the right things?" });
    expect(await screen.findByText("Box of letters")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "How will the donor sign? (required)" });
    await user.click(screen.getByRole("button", { name: /How will the donor sign\?/ }));
    await user.click(await screen.findByRole("option", { name: /Scan a QR code/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Send the deed" }));
    expect(await screen.findByText(/Saved the deed for accession 2026.014/)).toBeTruthy();
    expect(
      await screen.findByRole("img", { name: "QR code that opens the deed of gift form" }),
    ).toBeTruthy();
    const link = sent.find((s) => s.method === "POST" && s.path === "/api/deed-form-links");
    expect(link?.body).toMatchObject({
      siteId: SITE_1,
      templateId: TEMPLATE,
      days: 14,
      note: "2026.014",
    });
    expect(link?.body).not.toHaveProperty("emailTo");
    const put = sent.find((s) => s.method === "PUT" && s.path === `/api/accessions/${ACCESSION}`);
    expect(put?.body).toMatchObject({ accession: { deedStatus: "sent" } });
    expect(JSON.stringify(put?.headers).toLowerCase()).toContain("if-match");
  });

  it("builds the link's body: emailed only for the email way, never signed", () => {
    expect(linkBody(answers(), "2026.014", SITE_1)).toEqual({
      siteId: SITE_1,
      templateId: TEMPLATE,
      days: 14,
      note: "2026.014",
    });
    expect(
      linkBody(answers({ how: "email", emailTo: " donor@example.org ", days: "30" }), "N", "s"),
    ).toMatchObject({ emailTo: "donor@example.org", days: 30, siteId: "s" });
    expect(linkBody(answers({ days: "900" }), "N", "s")).toMatchObject({ days: 14 });
    expect(tabletUrl("https://example.org/x?t=1")).toBe("https://example.org/x?t=1&tablet=1");
  });

  it("reads stored answers back only when they fit, and says them in the review", () => {
    expect(decodeDeedGift({ how: 3 })).toBeUndefined();
    expect(decodeDeedGift(null)).toBeUndefined();
    const a = answers({ how: "email", emailTo: "donor@example.org" });
    const text = DEED_GIFT_STEPS.map((s) => deedGiftAnswerText(s, a));
    expect(text[0]).toBe("2026.014: Invented Donor");
    expect(text[1]).toBe("Standard deed (en)");
    expect(text[3]).toContain("donor@example.org");
  });
});
