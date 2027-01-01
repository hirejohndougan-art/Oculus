// @vitest-environment jsdom
// Site settings › Partner collections (T-216): a partner is turned on only
// with its written permission on file, its state is said in words, and
// removing it is asked about first. Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnsavedChanges } from "../idle/unsaved";
import { fakeServer, me, ORG_A, renderAt, SITE_1 } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ID = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const PATH = `/api/sites/${SITE_1}/partners`;
const PARTNER = {
  id: ID,
  version: 3,
  name: "Invented Bay Library",
  homeUrl: "https://bay.example.org",
  baseUrl: "https://records.example.org/oai",
  credit: "Courtesy of the Invented Bay Library",
  enabled: false,
  records: 0,
  collecting: false,
  collectedAt: null,
  nextAt: null,
  problem: null,
};
const PERMISSION = { by: "A. Reader", on: "2026-12-03", document: "Letter, Partners folder" };
const list = (...partners: object[]) => ({ partners, history: [] });

function open(found: object, more: Record<string, [number, object]> = {}) {
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
        },
      ]),
    ],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET ${PATH}`]: [200, found],
    ...more,
  });
  renderAt(`/sites/${SITE_1}/settings/partners`);
  return sent;
}

describe("partner collections", () => {
  it("adds one with its permission, taking the record from a pasted address", async () => {
    const user = userEvent.setup();
    const sent = open(list(), {
      [`POST ${PATH}`]: [200, list({ ...PARTNER, permission: PERMISSION })],
    });
    expect(await screen.findByText(/No partners yet/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add a partner" }));
    expect(document.activeElement?.textContent).toBe("Add a partner");
    const type = (label: RegExp, text: string) => user.type(screen.getByLabelText(label), text);
    await type(/^Partner's name/, "Invented Bay Library");
    await type(/^Partner's website/, "https://bay.example.org");
    await type(/^Credit line/, "Courtesy");
    await type(/^OAI-PMH address/, "https://records.example.org/oai");
    await type(/^Who gave it/, "A. Reader");
    await type(/^Date given/, "2026-12-03");
    await type(/^Which document/, "Letter");
    await type(/^Its record in Oculus/, `https://archive.example.org/records/${ID}`);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Invented Bay Library is saved.")).toBeTruthy();
    const body = sent.find((s) => s.method === "POST")?.body as { partner: object };
    expect(body.partner).toMatchObject({
      name: "Invented Bay Library",
      permission: { by: "A. Reader", on: "2026-12-03", document: "Letter", recordId: ID },
    });
  });

  it("asks before a partner that was being filled in is left behind", async () => {
    const user = userEvent.setup();
    open(list());
    await user.click(await screen.findByRole("button", { name: "Add a partner" }));
    expect(hasUnsavedChanges()).toBe(false);
    await user.type(screen.getByLabelText(/^Partner's name/), "Invented Bay Library");
    expect(hasUnsavedChanges()).toBe(true);
    await user.click(screen.getByRole("link", { name: "Back to Site settings" }));
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stay here" }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Partner's name/).value).toBe(
      "Invented Bay Library",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("can't turn one on without a permission, and says so", async () => {
    open(list(PARTNER));
    const button = await screen.findByRole("button", { name: "Turn on Invented Bay Library" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/Record its written permission/)).toBeTruthy();
  });

  it("turns one on, and tells what is wrong with one that doesn't answer", async () => {
    const user = userEvent.setup();
    const on = { ...PARTNER, permission: PERMISSION, enabled: true };
    const sent = open(list({ ...PARTNER, permission: PERMISSION }), {
      [`POST ${PATH}/${ID}/turn`]: [200, list({ ...on, records: 12, problem: "no_answer" })],
    });
    await user.click(await screen.findByRole("button", { name: "Turn on Invented Bay Library" }));
    expect(await screen.findByText(/12 records\. Its address doesn't answer/)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({ on: true });
    expect(screen.getByText(/at \/partners/)).toBeTruthy();
  });

  it("asks before removing one", async () => {
    const user = userEvent.setup();
    const sent = open(list({ ...PARTNER, records: 3 }), {
      [`DELETE ${PATH}/${ID}`]: [200, list()],
    });
    await user.click(await screen.findByRole("button", { name: "Remove Invented Bay Library" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    const asked = screen.getByRole("region", { name: "Remove Invented Bay Library?" });
    expect(within(asked).getByText(/The 3 records collected from it/)).toBeTruthy();
    await user.click(within(asked).getByRole("button", { name: "Remove" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    });
    expect(await screen.findByText(/No partners yet/)).toBeTruthy();
  });
});
