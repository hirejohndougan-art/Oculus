// @vitest-environment jsdom
// T-073c3b (D-214): Generate deed and Mark as signed on the accession's deed
// screen. Only approved templates are offered; the paper form downloads from
// the template's PDF route with this accession; a donor link is made with the
// accession's number as its staff note and its address is shown once; the
// server's refusals are said in words. Marking saves the whole accession
// again from the version read with only the status and signing day changed;
// a signed or not-needed deed offers neither panel. Every name is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { ApiError } from "../api";
import {
  characterText,
  localToday,
  paperCheckUrl,
  paperFileName,
  paperFormUrl,
  paperProblem,
} from "./GenerateDeed";
import { markedInput } from "./MarkDeed";
import type { AccessionView } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACC = "a1111111-1111-4111-8111-111111111111";
const DONOR = "d1111111-1111-4111-8111-111111111111";
const REC = "e1111111-1111-4111-8111-111111111111";
const APPROVED = "00000000-0000-4000-8000-0000000000d1";
const DRAFT = "00000000-0000-4000-8000-0000000000d2";

function view(change: Record<string, unknown> = {}, version = 3) {
  return {
    accession: {
      id: ACC,
      organizationId: ORG_A,
      number: { type: "accession_number", value: "2026.014" },
      sourceAgent: { recordId: DONOR, label: "Invented Family" },
      receivedOn: "2026-10-01",
      method: "gift",
      materials: "Invented letters",
      deedStatus: "missing",
      records: [{ recordId: REC, label: "Invented lantern" }],
      ...change,
    },
    version,
    createdAt: "2026-10-01T12:00:00.000Z",
    updatedAt: "2026-10-02T12:00:00.000Z",
  };
}

function server(
  change: Record<string, unknown> = {},
  more: Record<string, Reply | ((s: Sent) => Reply)> = {},
): Sent[] {
  return fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented Reading Room",
          organizationName: "Invented Archive",
        },
      ]),
    ],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    [`GET /api/accessions/${ACC}`]: [200, view(change)],
    [`GET /api/accessions/${ACC}/files`]: [200, { files: [], maxFileBytes: null }],
    [`GET /api/accessions/${ACC}/deed-history`]: [200, { events: [] }],
    "GET /api/deed-templates": [
      200,
      {
        templates: [
          { id: DRAFT, title: "Invented draft deed", language: "en", status: "draft" },
          { id: APPROVED, title: "Invented standard deed", language: "en", status: "approved" },
        ],
      },
    ],
    ...more,
  });
}

const DEED = `/accessions/${ACC}/deed`;

describe("markedInput with a signing day", () => {
  it("sets the day given on a signed deed, keeps the stored one when none is given, and never sends it otherwise", () => {
    const v = view({ deedStatus: "sent", deedSignedOn: "2026-10-05" }) as unknown as AccessionView;
    expect(markedInput(v, "signed", "2026-11-02")).toHaveProperty("deedSignedOn", "2026-11-02");
    expect(markedInput(v, "signed")).toHaveProperty("deedSignedOn", "2026-10-05");
    expect(markedInput(v, "signed", "")).not.toHaveProperty("deedSignedOn");
    expect(markedInput(v, "sent", "2026-11-02")).not.toHaveProperty("deedSignedOn");
  });

  it("today is the browser's own calendar day", () => {
    expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("Generate a deed (T-073c3b)", () => {
  it("offers approved templates only, and the paper form for this accession", async () => {
    server();
    renderAt(DEED);
    expect(await screen.findByRole("heading", { name: "Generate a deed" })).toBeTruthy();
    const choice = await screen.findByRole("combobox", { name: "Deed template" });
    const options = Array.from(choice.querySelectorAll("option")).map((o) => o.textContent);
    expect(options).toEqual(["Invented standard deed (en)"]);
    expect(screen.getByRole("button", { name: "Download the paper form (PDF)" })).toBeTruthy();
    expect(paperFormUrl(APPROVED, ACC)).toBe(
      `/api/deed-templates/${APPROVED}/pdf?accessionId=${ACC}`,
    );
  });

  it("says so when no template is approved yet", async () => {
    server({}, { "GET /api/deed-templates": [200, { templates: [] }] });
    renderAt(DEED);
    expect(await screen.findByText(/no approved deed of gift template yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /paper form/ })).toBeNull();
  });

  it("makes a donor link noted with the accession's number and shows its address once", async () => {
    const sent = server(
      {},
      {
        "POST /api/deed-form-links": [
          201,
          {
            link: { id: "00000000-0000-4000-8000-0000000000f1" },
            path: "/deed-of-gift/link?t=secret",
            url: "https://archive.invented.example/deed-of-gift/link?t=secret",
            emailed: false,
          },
        ],
      },
    );
    renderAt(DEED);
    await userEvent.click(await screen.findByRole("button", { name: "Make a donor link" }));
    expect(
      await screen.findByText("https://archive.invented.example/deed-of-gift/link?t=secret"),
    ).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/deed-form-links");
    expect(post?.body).toEqual({
      siteId: SITE_1,
      templateId: APPROVED,
      days: 14,
      note: "2026.014",
      accessionId: ACC,
    });
    expect(screen.getByRole("link", { name: "Open on this tablet" }).getAttribute("href")).toBe(
      "https://archive.invented.example/deed-of-gift/link?t=secret&tablet=1",
    );
  });

  it("says plainly why a link couldn't be emailed", async () => {
    server({}, { "POST /api/deed-form-links": [409, { error: "mail_not_set_up" }] });
    renderAt(DEED);
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Email it to the donor/ }),
      "donor@example.org",
    );
    await userEvent.click(screen.getByRole("button", { name: "Make a donor link" }));
    expect(await screen.findByText(/Email isn't set up for Oculus/)).toBeTruthy();
  });

  it("isn't offered for a signed deed, nor a deed not needed", async () => {
    server({ deedStatus: "signed", deedSignedOn: "2026-10-05" });
    renderAt(DEED);
    expect(await screen.findByRole("heading", { name: /Deed of gift for 2026.014/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Generate a deed" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Mark the deed" })).toBeNull();
    cleanup();
    server({ deedStatus: "not_needed" });
    renderAt(DEED);
    expect(await screen.findByRole("heading", { name: /Deed of gift for 2026.014/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Generate a deed" })).toBeNull();
  });
});

describe("Mark the deed (T-073c3b)", () => {
  it("marks it signed on the day chosen, from the version read, nothing else changed", async () => {
    const sent = server(
      { deedStatus: "sent" },
      {
        [`PUT /api/accessions/${ACC}`]: [
          200,
          { ...view({ deedStatus: "signed", deedSignedOn: "2026-11-02" }, 4), nowHeld: [] },
        ],
      },
    );
    renderAt(DEED);
    expect(screen.queryByRole("button", { name: "Mark as sent" })).toBeNull();
    const day = await screen.findByLabelText(/Signed on/);
    expect((day as HTMLInputElement).value).toBe(localToday());
    await userEvent.clear(day);
    await userEvent.type(day, "2026-11-02");
    await userEvent.click(screen.getByRole("button", { name: "Mark as signed" }));
    const put = await waitFor(() => {
      const found = sent.find((s) => s.method === "PUT");
      expect(found).toBeDefined();
      return found;
    });
    expect(put?.headers["if-match"]).toBe('"v3"');
    const body = (put?.body as { accession: Record<string, unknown> }).accession;
    expect(body.deedStatus).toBe("signed");
    expect(body.deedSignedOn).toBe("2026-11-02");
    expect(body.materials).toBe("Invented letters");
    expect(body).not.toHaveProperty("id");
    expect(body).not.toHaveProperty("organizationId");
    // Said, with focus on it: the panel and its button go once the deed is signed.
    const said = await screen.findByText("Marked as signed on 2026-11-02.");
    expect(said.getAttribute("role")).toBe("status");
    await waitFor(() => {
      expect(document.activeElement).toBe(said);
    });
  });

  it("won't mark a deed signed on a day after today", async () => {
    server({ deedStatus: "sent" });
    renderAt(DEED);
    const day = await screen.findByLabelText(/Signed on/);
    await userEvent.clear(day);
    await userEvent.type(day, "2999-01-01");
    const error = await screen.findByText(/can.t be after today/);
    expect(error.closest("[role=alert]")).not.toBeNull();
    const described = day.getAttribute("aria-describedby") ?? "";
    expect(described.split(" ").some((id) => document.getElementById(id)?.contains(error))).toBe(
      true,
    );
    expect(
      screen.getByRole("button", { name: "Mark as signed" }).getAttribute("disabled"),
    ).not.toBeNull();
  });

  it("marks a missing deed sent, and says a stale version in words", async () => {
    const sent = server(
      {},
      { [`PUT /api/accessions/${ACC}`]: [412, { error: "version_conflict" }] },
    );
    renderAt(DEED);
    await userEvent.click(await screen.findByRole("button", { name: "Mark as sent" }));
    expect(await screen.findByText(/Someone else saved this accession/)).toBeTruthy();
    const body = (
      sent.find((s) => s.method === "PUT")?.body as { accession: Record<string, unknown> }
    ).accession;
    expect(body.deedStatus).toBe("sent");
    expect(body).not.toHaveProperty("deedSignedOn");
  });
});

describe("the paper form's warning (S-123)", () => {
  const CHECK = `GET ${paperCheckUrl(APPROVED, ACC)}`;

  it("names each character the font can't print, with its code point", async () => {
    server(
      {},
      {
        [CHECK]: [200, { pages: 3, replaced: 4, unprintable: ["谢", "\u202e"], font: "standard" }],
      },
    );
    renderAt(DEED);
    const warning = await screen.findByText(/This paper form isn.t faithful/);
    expect(warning.textContent).toContain("Helvetica");
    expect(warning.textContent).toContain("4 characters");
    expect(warning.textContent).toContain("“谢” (U+8C22)");
    expect(warning.textContent).toContain("(U+202E)");
    expect(screen.getByRole("button", { name: "Download the paper form (PDF)" })).toBeTruthy();
  });

  it("says nothing when every character prints, or when the check can't be read", async () => {
    server({}, { [CHECK]: [200, { pages: 3, replaced: 0, unprintable: [], font: "standard" }] });
    renderAt(DEED);
    expect(
      await screen.findByRole("button", { name: "Download the paper form (PDF)" }),
    ).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText(/isn.t faithful/)).toBeNull();
    });
  });

  it("says when it listed only the first 20, and when the check failed", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => String.fromCodePoint(0x4e00 + i));
    server(
      {},
      { [CHECK]: [200, { pages: 1, replaced: 30, unprintable: twenty, font: "standard" }] },
    );
    renderAt(DEED);
    expect((await screen.findByText(/isn.t faithful/)).textContent).toContain(
      "(the first 20 found)",
    );
    cleanup();
    server({}, { [CHECK]: [409, { error: "not_approved" }] });
    renderAt(DEED);
    expect(await screen.findByText(/couldn.t check whether this paper form/)).toBeTruthy();
  });

  it("writes a character with its code point, astral ones whole", () => {
    expect(characterText("Ω")).toBe("“Ω” (U+03A9)");
    expect(characterText("😀")).toBe("“😀” (U+1F600)");
  });
});

describe("downloading the paper form (S-153)", () => {
  const PDF = `GET ${paperFormUrl(APPROVED, ACC)}`;

  function stubSaving() {
    const saved: { blob: Blob; name: string }[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      saved.push({ blob, name: "" });
      return "blob:invented";
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      const last = saved.at(-1);
      if (last !== undefined) last.name = this.download;
    });
    return { saved, click };
  }

  it("fetches the form for this accession and saves it as a PDF named by the accession", async () => {
    const sent = server({}, { [PDF]: [200, { invented: "bytes" }] });
    const { saved, click } = stubSaving();
    renderAt(DEED);
    await userEvent.click(
      await screen.findByRole("button", { name: "Download the paper form (PDF)" }),
    );
    await waitFor(() => {
      expect(saved).toHaveLength(1);
    });
    expect(sent.some((r) => r.method === "GET" && r.path === paperFormUrl(APPROVED, ACC))).toBe(
      true,
    );
    expect(saved[0]?.blob.type).toBe("application/pdf");
    expect(saved[0]?.name).toBe("deed-of-gift-2026.014.pdf");
    expect(screen.queryByRole("alert")).toBeNull();
    click.mockRestore();
  });

  it.each([
    [409, { error: "not_approved" }, /no longer approved/],
    [404, { error: "not_found" }, /isn.t here any more/],
    [403, { error: "not_permitted" }, /no longer have donor access/],
    [401, { error: "unauthenticated" }, /Your sign-in has ended/],
    [500, {}, /couldn.t be downloaded/],
  ] as const)("says a %i refusal in words and saves nothing", async (status, reply, said) => {
    server({}, { [PDF]: [status, reply] });
    const { saved, click } = stubSaving();
    renderAt(DEED);
    await userEvent.click(
      await screen.findByRole("button", { name: "Download the paper form (PDF)" }),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(said);
    expect(saved).toHaveLength(0);
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it("names the file safely whatever the accession number holds", () => {
    expect(paperFileName("2026/../x y")).toBe("deed-of-gift-2026-..-x-y.pdf");
    expect(paperFileName("///")).toBe("deed-of-gift.pdf");
    // As the server names it (paperDeedFileName): accents dropped, never a path.
    expect(paperFileName("Ñ-1")).toBe("deed-of-gift-N--1.pdf");
  });

  it("explains a refusal that isn't from the server", () => {
    expect(paperProblem(new Error("x"))).toMatch(/went wrong/);
    expect(paperProblem(new ApiError(0, "network_error", {}))).toMatch(/couldn.t be reached/);
  });
});

describe("the deed's history with nothing in it (T-124j)", () => {
  it("shows the icon group above its message", async () => {
    server();
    renderAt(DEED);
    expect(await screen.findByText("No changes recorded.")).toBeTruthy();
    const group = screen.getByTestId("empty-picture");
    expect(group.getAttribute("aria-hidden")).toBe("true");
    expect(group.querySelectorAll("[data-artifact-icon]")).toHaveLength(3);
  });
});
