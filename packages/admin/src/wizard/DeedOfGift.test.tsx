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
  formSiteId,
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
      "GET /api/accessions?deed=waiting": () => [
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
      // Asked for by the accession, so a changed note never loses it (S-617).
      [`GET /api/deed-form-links?accessionId=${ACCESSION}`]: () => [
        200,
        {
          links: [
            {
              id: "c5555555-5555-4555-8555-555555555555",
              siteId: SITE_1,
              templateId: TEMPLATE,
              note: "Something else entirely",
              accessionId: ACCESSION,
              createdAt: "2026-12-10T10:00:00.000Z",
              expiresAt: "2099-12-30T10:00:00.000Z",
              openedAt: "2026-12-11T10:00:00.000Z",
              usedAt: null,
              revokedAt: null,
            },
          ],
        },
      ],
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
    expect(screen.getByText(/2026-12-10: .*, opened 2026-12-11/)).toBeTruthy();
    expect(link?.body).toMatchObject({
      accessionId: ACCESSION,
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

  it("changes what the deed covers without leaving, saving only the list (S-617)", async () => {
    const user = userEvent.setup();
    let materials = accession("missing").materials;
    let tries = 0;
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/accessions?deed=waiting": () => [200, { accessions: [], next: null }],
      [`GET /api/accessions/${ACCESSION}`]: () => [
        200,
        {
          accession: { ...accession("missing"), materials, note: "Kept" },
          version: 3 + tries,
        },
      ],
      [`PUT /api/accessions/${ACCESSION}`]: (s) => {
        tries += 1;
        if (tries === 1) return [412, { error: "version_conflict" }];
        materials = (s.body as { accession: { materials: string } }).accession.materials;
        return [200, { accession: accession("missing"), version: 5, nowHeld: [] }];
      },
      "GET /api/deed-templates": () => [
        200,
        { templates: [{ id: TEMPLATE, title: "D", language: "en", status: "approved" }] },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/deed-of-gift?accession=${ACCESSION}&number=2026.014`);
    await screen.findByText("2026.014");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(await screen.findByRole("button", { name: /Deed of gift form/ }));
    await user.click(await screen.findByRole("option", { name: "D (en)" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(await screen.findByRole("button", { name: "Change the list" }));
    const list = screen.getByRole("textbox", { name: "What the deed covers" });
    expect((list as HTMLTextAreaElement).value).toBe("2 × Tin lantern\nBox of letters");
    await user.type(list, "{Enter}A quilt");
    await user.click(screen.getByRole("button", { name: "Save the list on the accession" }));
    // Someone changed it meanwhile: said, and what was typed stays.
    expect(await screen.findByText(/Someone else changed this accession/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save the list on the accession" }));
    expect(await screen.findByText("Saved on the accession.")).toBeTruthy();
    expect(await screen.findByText("A quilt")).toBeTruthy();
    const put = sent.filter((s) => s.method === "PUT" && s.path.startsWith("/api/accessions/"));
    expect(put[1]?.body).toMatchObject({
      accession: {
        materials: "2 × Tin lantern\nBox of letters\nA quilt",
        deedStatus: "missing",
        note: "Kept",
        method: "gift",
      },
    });
  });

  it("builds the link's body: emailed only for the email way, never signed", () => {
    expect(linkBody(answers(), "2026.014", SITE_1)).toEqual({
      siteId: SITE_1,
      templateId: TEMPLATE,
      days: 14,
      note: "2026.014",
      accessionId: ACCESSION,
    });
    expect(
      linkBody(answers({ how: "email", emailTo: " donor@example.org ", days: "30" }), "N", "s"),
    ).toMatchObject({ emailTo: "donor@example.org", days: 30, siteId: "s" });
    expect(linkBody(answers({ days: "900" }), "N", "s")).toMatchObject({ days: 14 });
    // The server keeps a link open 30 days at most.
    expect(linkBody(answers({ days: "31" }), "N", "s")).toMatchObject({ days: 14 });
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

describe("which accession the deed is for (S-1805)", () => {
  it("looks past the newest page of accessions waiting for a deed when asked", async () => {
    const user = userEvent.setup();
    const NEWEST = "a2222222-2222-4222-8222-222222222222";
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/accessions?deed=waiting": () => [
        200,
        {
          accessions: [
            {
              accession: {
                ...accession("missing"),
                id: NEWEST,
                number: { type: "accession_number", value: "2026.200" },
              },
              version: 1,
            },
          ],
          next: NEWEST,
        },
      ],
      [`GET /api/accessions?deed=waiting&before=${NEWEST}`]: () => [
        200,
        { accessions: [{ accession: accession("missing"), version: 3 }], next: null },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/deed-of-gift`);
    await user.type(
      await screen.findByLabelText("Find an accession by number or donor"),
      "2026.014",
    );
    expect(await screen.findByText(/None in the newest 1 accession waiting/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Look in older accessions" }));
    expect(await screen.findByRole("button", { name: "Choose" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Look in older accessions" })).toBeNull();
  });

  it("opens the form on the site the wizard is in, until another is chosen", () => {
    const sites = [{ siteId: "one" }, { siteId: "two" }];
    expect(formSiteId(sites, "two")).toBe("two");
    expect(formSiteId(sites, "elsewhere")).toBe("one");
    expect(formSiteId([], "two")).toBe("two");
  });
});
