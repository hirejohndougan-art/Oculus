// @vitest-environment jsdom
// Settings › Finding aids (S-071c): the organization's EAD settings shown,
// saved from the version read (the first with If-None-Match), the server's
// problems shown beside the box each is about, a fresh sign-in asked for
// when the server wants one, and someone else's change offered.
import { cleanup, screen, within } from "@testing-library/react";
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITES = [
  {
    siteId: SITE_1,
    organizationId: ORG_A,
    siteName: "Invented archive site",
    organizationName: "Invented Archive",
  },
];
const admin = { ...me(SITES), systemAdmin: true };
const PATH = "/api/organization/ead-settings";
const NONE = { settings: {}, version: 0, changedBy: null, changedAt: null };
const FULL = {
  settings: {
    agencyCode: "US-TxAuHRH",
    countryCode: "US",
    agencyName: "Invented Historical Society",
    descriptionLanguage: { label: "English", code: "eng", scriptCode: "Latn" },
  },
  version: 1,
  changedBy: "0b0f7c0e-5d0a-4a54-9a43-2f6f1f1f0001",
  changedAt: "2026-11-30T18:00:00.000Z",
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>, person: unknown = admin) {
  return fakeServer({ "GET /api/me": [200, person], ...routes });
}

const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name });

describe("finding aid settings", () => {
  it("shows none set, and saves the first ones as a first version", async () => {
    const sent = server({ [`GET ${PATH}`]: [200, NONE], [`PUT ${PATH}`]: [200, FULL] });
    const user = userEvent.setup();
    renderAt("/settings/finding-aids");
    expect(await screen.findByRole("heading", { name: "Finding aids (EAD)" })).toBeTruthy();
    const nav = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(nav).getByRole("link", { name: "Finding aids" })).toBeTruthy();
    expect(await screen.findByText("For Invented Archive only.")).toBeTruthy();
    // Never changed: no date, every box empty, each with its rule in words.
    expect(screen.queryByText(/Last changed on/)).toBeNull();
    expect(box("Agency code").value).toBe("");
    expect(screen.getByText(/ISO 15511 code \(ISIL\), such as US-TxAuHRH/)).toBeTruthy();
    expect(screen.getByText(/Two capital letters \(ISO 3166-1\)/)).toBeTruthy();
    expect(screen.getByText(/Three lowercase letters \(ISO 639-2\)/)).toBeTruthy();

    await user.type(box("Agency code"), " US-TxAuHRH ");
    await user.type(box("Country code"), "US");
    await user.type(box("Organization's name in finding aids"), "Invented Historical Society");
    await user.type(box("Language"), "English");
    await user.type(box("Language code"), "eng");
    await user.type(box("Script code"), "Latn");
    await user.click(screen.getByRole("button", { name: "Save finding aid settings" }));
    expect(await screen.findByText(/Saved\. Finding aids downloaded from now on/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).toBe(PATH);
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.headers["if-match"]).toBeUndefined();
    expect(put?.body).toEqual({ settings: FULL.settings });
    // The saved version is shown, with the day it changed.
    expect(box("Agency code").value).toBe("US-TxAuHRH");
    expect(screen.getByText(/Last changed on November \d+, 2026\./)).toBeTruthy();
  });

  it("shows the saved settings, and a box emptied clears that setting, from the version read", async () => {
    const after = {
      ...FULL,
      version: 2,
      settings: { agencyCode: "US-TxAuHRH", countryCode: "US" },
    };
    const sent = server({ [`GET ${PATH}`]: [200, FULL], [`PUT ${PATH}`]: [200, after] });
    const user = userEvent.setup();
    renderAt("/settings/finding-aids");
    expect(
      (await screen.findByRole<HTMLInputElement>("textbox", { name: "Agency code" })).value,
    ).toBe("US-TxAuHRH");
    expect(box("Language code").value).toBe("eng");
    await user.clear(box("Organization's name in finding aids"));
    await user.clear(box("Language"));
    await user.clear(box("Language code"));
    await user.clear(box("Script code"));
    await user.click(screen.getByRole("button", { name: "Save finding aid settings" }));
    expect(await screen.findByText(/Saved\./)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v1"');
    expect(put?.body).toEqual({
      settings: {
        agencyCode: "US-TxAuHRH",
        countryCode: "US",
        agencyName: "",
        descriptionLanguage: { label: "", code: "", scriptCode: "" },
      },
    });
    expect(box("Organization's name in finding aids").value).toBe("");
    // Typing again takes the "Saved" note away.
    await user.type(box("Country code"), "X");
    expect(screen.queryByText(/Saved\./)).toBeNull();
  });

  it("shows the server's problems beside the box each is about, and keeps what was typed", async () => {
    server({
      [`GET ${PATH}`]: [200, NONE],
      [`PUT ${PATH}`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["settings", "agencyCode"],
              code: "invalid_agency_code",
              message: "An agency code is an ISO 15511 identifier (ISIL).",
            },
            {
              path: ["settings", "descriptionLanguage", "label"],
              code: "required",
              message: "Name the language in words, such as English, with its code.",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/finding-aids");
    await user.type(await screen.findByRole("textbox", { name: "Agency code" }), "Texas");
    await user.type(box("Language code"), "eng");
    await user.click(screen.getByRole("button", { name: "Save finding aid settings" }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/An agency code is an ISO 15511 identifier/)).toBeTruthy();
    expect(within(alert).getByText(/Name the language in words/)).toBeTruthy();
    // Each box is marked wrong and described by its own problem.
    const agency = box("Agency code");
    expect(agency.getAttribute("aria-invalid")).toBe("true");
    expect(agency.value).toBe("Texas");
    const described = (agency.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(described).toContain("An agency code is an ISO 15511 identifier (ISIL).");
    expect(box("Language").getAttribute("aria-invalid")).toBe("true");
    expect(box("Country code").getAttribute("aria-invalid")).not.toBe("true");
    expect(screen.queryByText(/Saved\./)).toBeNull();
  });

  it("asks for a fresh sign-in when the server wants one", async () => {
    server({
      [`GET ${PATH}`]: [200, NONE],
      [`PUT ${PATH}`]: [403, { error: "reauthentication_required" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/finding-aids");
    await user.type(await screen.findByRole("textbox", { name: "Country code" }), "US");
    await user.click(screen.getByRole("button", { name: "Save finding aid settings" }));
    expect(
      await screen.findByText(/To change the finding aid settings, enter your password/),
    ).toBeTruthy();
  });

  it("offers someone else's version when the settings changed meanwhile", async () => {
    let reads = 0;
    server({
      [`GET ${PATH}`]: () => (reads++ === 0 ? [200, NONE] : [200, FULL]),
      [`PUT ${PATH}`]: [412, { error: "precondition_failed" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/finding-aids");
    await user.type(await screen.findByRole("textbox", { name: "Country code" }), "MX");
    await user.click(screen.getByRole("button", { name: "Save finding aid settings" }));
    expect(await screen.findByText(/Someone else changed these settings/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Load their version" }));
    expect((await screen.findByDisplayValue("US-TxAuHRH")).getAttribute("aria-invalid")).not.toBe(
      "true",
    );
    expect(box("Country code").value).toBe("US");
  });

  it("is not shown to someone who isn't a system manager", async () => {
    const sent = server({ [`GET ${PATH}`]: [200, NONE] }, me(SITES));
    renderAt("/settings/finding-aids");
    expect(await screen.findByText(/Only system managers can see or change/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Agency code" })).toBeNull();
    expect(sent.some((s) => s.path === PATH)).toBe(false);
  });
});
