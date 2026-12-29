// @vitest-environment jsdom
// Deed of gift templates (T-069e): the sidebar link only when the server
// lists them, the list, a new blank draft and a starter's copy, and the
// builder: saving the whole template with If-Match, moving and adding
// blocks, a condition on an earlier choice, the server's approval problems
// shown and approval held back while there are any, approving with
// If-Match, a retired template read-only, and template text as text.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { idsOf, withoutChoice, type DeedTemplate, type DeedTemplateView } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ID = "44444444-4444-4444-8444-444444444444";

const TEMPLATE: DeedTemplate = {
  format: "oculus-deed-template",
  formatVersion: 1,
  title: "Invented deed <img src=x onerror=alert(1)>",
  language: "en",
  sections: [
    {
      id: "about-you",
      title: "About you",
      blocks: [
        { id: "donor-name", type: "name", label: "Your name", required: true },
        {
          id: "restriction",
          type: "singleChoice",
          label: "Restrictions",
          options: [
            { id: "none", label: "No restrictions" },
            { id: "closed", label: "Closed until a date" },
          ],
        },
        { id: "closed-until", type: "date", label: "Closed until" },
      ],
    },
  ],
};

function view(extra: Partial<DeedTemplateView> = {}): DeedTemplateView {
  return {
    id: ID,
    title: TEMPLATE.title,
    language: "en",
    status: "draft",
    version: 3,
    approvedVersion: null,
    copiedFrom: null,
    changedAt: "2026-11-30T10:00:00.000Z",
    shownVersion: 3,
    template: TEMPLATE,
    problems: [
      {
        path: ["sections", 0, "blocks", 0],
        code: "no_receiving_signature",
        message: "Add a signature block for the organization.",
      },
    ],
    ...extra,
  };
}

function server(routes: Record<string, Reply | ((s: never) => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/deed-templates": [
      200,
      {
        templates: [
          {
            id: ID,
            title: TEMPLATE.title,
            language: "en",
            status: "draft",
            version: 3,
            approvedVersion: null,
            copiedFrom: null,
            changedAt: "2026-11-30T10:00:00.000Z",
          },
        ],
      },
    ],
    "GET /api/deed-templates/starters": [
      200,
      { starters: [{ key: "standard", title: "Standard deed of gift", purpose: "Most gifts." }] },
    ],
    [`GET /api/deed-templates/${ID}`]: [200, { template: view() }],
    ...routes,
  });
}

describe("Deed of gift templates", () => {
  it("are linked from the sidebar and listed, with template text shown as text", async () => {
    server();
    const { container } = renderAt("/deed-templates");
    // The only page of Gifts and donors for this person, so the area opens it.
    const area = await screen.findByRole("link", { name: "Gifts and donors" });
    expect(area.getAttribute("href")).toBe("/deed-templates");
    expect(await screen.findByRole("link", { name: TEMPLATE.title })).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });

  it("makes a blank draft or a copy of a starter, then opens it", async () => {
    const sent = server({
      "POST /api/deed-templates": [201, { template: view() }],
    });
    const { router } = renderAt("/deed-templates");
    await userEvent.click(await screen.findByRole("button", { name: "New blank template" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/deed-templates/${ID}`);
    });
    const made = sent.find((s) => s.method === "POST");
    const body = made?.body as { template: DeedTemplate };
    expect(body.template.format).toBe("oculus-deed-template");
    await router.navigate("/deed-templates");
    // Longer waits than the default second: under a loaded machine's full admin run the
    // list came back after it (the starters' request, then the popover). The choice
    // stays disabled until the starters arrive (S-285), and the button is found afresh on
    // every try: a page still settling could replace it, and a click on the old one
    // opened nothing.
    let option: HTMLElement | undefined;
    await waitFor(
      async () => {
        const pick = screen.getByRole("button", { name: /Or copy a starter/ });
        expect((pick as HTMLButtonElement).disabled).toBe(false);
        if (pick.getAttribute("aria-expanded") !== "true") await userEvent.click(pick);
        option = screen.getByRole("option", { name: "Standard deed of gift" });
      },
      { timeout: 10_000, interval: 250 },
    );
    if (option === undefined) throw new Error("The starter list never opened.");
    await userEvent.click(option);
    await userEvent.click(screen.getByRole("button", { name: "Copy this starter" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "POST")).toHaveLength(2);
    });
    expect(sent.filter((s) => s.method === "POST")[1]?.body).toEqual({
      copyOf: { starter: "standard" },
    });
  });

  it("keeps the starter choice disabled until the starters arrive", async () => {
    server();
    // Hold the starters' answer back until the test lets it go.
    const answer = globalThis.fetch;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (input === "/api/deed-templates/starters") await held;
      return answer(input, init);
    });
    renderAt("/deed-templates");
    const pick = await screen.findByRole("button", { name: /Or copy a starter/ });
    expect((pick as HTMLButtonElement).disabled).toBe(true);
    release();
    await waitFor(() => {
      expect((pick as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it("saves the whole template with If-Match after moving and adding blocks", async () => {
    let saved: DeedTemplate | undefined;
    const sent = server({
      [`PUT /api/deed-templates/${ID}`]: (req: { body: unknown }) => {
        saved = (req.body as { template: DeedTemplate }).template;
        return [200, { template: view({ template: saved, version: 4 }) }];
      },
    });
    renderAt(`/deed-templates/${ID}`);
    const save = await screen.findByRole("button", { name: "Save draft" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    const section = screen.getByRole("region", { name: "About you" });
    // Move "Your name" below "Restrictions" with the keyboard-friendly button.
    const nameRow = within(section).getByRole("row", { name: /Name: Your name/ });
    await userEvent.click(within(nameRow).getByRole("button", { name: "Move down" }));
    // Add a signature block.
    await userEvent.click(within(section).getByRole("button", { name: /New block/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Signature" }));
    await userEvent.click(within(section).getByRole("button", { name: "+ Add block" }));
    await userEvent.click(save);
    await waitFor(() => {
      expect(saved).toBeDefined();
    });
    expect(saved?.sections[0]?.blocks.map((b) => b.id)).toEqual([
      "restriction",
      "donor-name",
      "closed-until",
      "block-1",
    ]);
    expect(saved?.sections[0]?.blocks[3]).toMatchObject({ type: "signature", signer: "donor" });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
  });

  it("sets a condition on an earlier choice", async () => {
    let saved: DeedTemplate | undefined;
    server({
      [`PUT /api/deed-templates/${ID}`]: (req: { body: unknown }) => {
        saved = (req.body as { template: DeedTemplate }).template;
        return [200, { template: view({ template: saved, version: 4 }) }];
      },
    });
    renderAt(`/deed-templates/${ID}`);
    const section = await screen.findByRole("region", { name: "About you" });
    await userEvent.click(within(section).getByRole("row", { name: /Date: Closed until/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Show only if/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Restrictions" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Closed until a date" }));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(saved).toBeDefined();
    });
    expect(saved?.sections[0]?.blocks[2]?.showIf).toEqual({
      block: "restriction",
      is: ["closed"],
    });
  });

  it("shows what stops approval and holds approval back until nothing does", async () => {
    const sent = server({
      [`POST /api/deed-templates/${ID}/approve`]: [
        200,
        { template: view({ status: "approved", approvedVersion: 3, problems: [] }) },
      ],
    });
    renderAt(`/deed-templates/${ID}`);
    expect(
      await screen.findByText("Section 1, block 1: Add a signature block for the organization."),
    ).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Approve this version" }).disabled,
    ).toBe(true);
    cleanup();
    server({ [`GET /api/deed-templates/${ID}`]: [200, { template: view({ problems: [] }) }] });
    const again = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/deed-templates": [200, { templates: [] }],
      [`GET /api/deed-templates/${ID}`]: [200, { template: view({ problems: [] }) }],
      [`POST /api/deed-templates/${ID}/approve`]: [
        200,
        { template: view({ status: "approved", approvedVersion: 3, problems: [] }) },
      ],
    });
    renderAt(`/deed-templates/${ID}`);
    expect(await screen.findByText("Nothing stops approval.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Approve this version" }));
    await waitFor(() => {
      expect(again.some((s) => s.path === `/api/deed-templates/${ID}/approve`)).toBe(true);
    });
    const post = again.find((s) => s.path === `/api/deed-templates/${ID}/approve`);
    expect(post?.headers["if-match"]).toBe('"v3"');
    expect(sent.length).toBeGreaterThan(0);
  });

  it("shows a retired template read-only", async () => {
    server({
      [`GET /api/deed-templates/${ID}`]: [200, { template: view({ status: "retired" }) }],
    });
    renderAt(`/deed-templates/${ID}`);
    expect(await screen.findByText(/This template is retired/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.queryByRole("button", { name: "+ Add a section" })).toBeNull();
  });
});

describe("the deed form builder keeps its conditions right (S-1803)", () => {
  const [first] = TEMPLATE.sections;
  if (first === undefined) throw new Error("no section");
  const conditional: DeedTemplate = {
    ...TEMPLATE,
    sections: [
      {
        ...first,
        blocks: first.blocks.map((b) =>
          b.id === "closed-until" ? { ...b, showIf: { block: "restriction", is: ["closed"] } } : b,
        ),
      },
    ],
  };

  it("takes a removed choice out of the conditions on it, and never reuses a removed question's ID", () => {
    const less = withoutChoice(conditional, "restriction", "closed");
    expect(less.sections[0]?.blocks[1]?.options?.map((o) => o.id)).not.toContain("closed");
    expect(less.sections[0]?.blocks[2]?.showIf).toEqual({ block: "restriction", is: [] });
    const gone = {
      ...conditional,
      sections: [{ ...first, blocks: conditional.sections[0]?.blocks.slice(2) ?? [] }],
    };
    expect(idsOf(gone).has("restriction")).toBe(true);
  });

  it("lets a condition on a removed question be put right", async () => {
    let saved: DeedTemplate | undefined;
    server({
      [`GET /api/deed-templates/${ID}`]: [200, { template: view({ template: conditional }) }],
      [`PUT /api/deed-templates/${ID}`]: (req: { body: unknown }) => {
        saved = (req.body as { template: DeedTemplate }).template;
        return [200, { template: view({ template: saved, version: 4 }) }];
      },
    });
    renderAt(`/deed-templates/${ID}`);
    const section = await screen.findByRole("region", { name: "About you" });
    const row = within(section).getByRole("row", { name: /Restrictions/ });
    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await userEvent.click(within(section).getByRole("row", { name: /Date: Closed until/ }));
    expect(await screen.findByText(/The question this depended on was removed/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Show only if/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Always show" }));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(saved).toBeDefined();
    });
    expect(saved?.sections[0]?.blocks.find((b) => b.id === "closed-until")).not.toHaveProperty(
      "showIf",
    );
  });

  it("asks before leaving with changes that aren't saved", async () => {
    server();
    const { router } = renderAt(`/deed-templates/${ID}`);
    fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), {
      target: { value: "Changed" },
    });
    fireEvent.click(screen.getByRole("link", { name: "All templates" }));
    expect(await screen.findByRole("heading", { name: "Leave without saving?" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/deed-templates/${ID}`);
    await userEvent.click(screen.getByRole("button", { name: "Leave and discard my changes" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/deed-templates");
    });
  });

  it("says someone else saved it when it can't be approved for that", async () => {
    server({
      [`GET /api/deed-templates/${ID}`]: [200, { template: view({ problems: [] }) }],
      [`POST /api/deed-templates/${ID}/approve`]: [412, { error: "version_conflict" }],
    });
    renderAt(`/deed-templates/${ID}`);
    await userEvent.click(await screen.findByRole("button", { name: "Approve this version" }));
    expect(await screen.findByText(/Someone else saved this template/)).toBeTruthy();
  });
});
