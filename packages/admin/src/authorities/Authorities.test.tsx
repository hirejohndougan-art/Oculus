// @vitest-environment jsdom
// The Authorities screen (T-138a, D-293): the site's authorities with link
// counts and what needs attention, kind, filter and search sent as the
// list's query (never in the page's address), the working site in
// X-Oculus-Site, each authority's page listing the records that use it,
// names shown as text, and a missing authority answered plainly.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SITE_1,
  fakeServer,
  holdAnswers,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { A1, RECORD_ID } from "../records/records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT_ID = "22222222-2222-4222-8222-222222222222";
const AUTHORITY = {
  recordId: AGENT_ID,
  kind: "agent",
  title: "Invented Ada Teller <img src=x onerror=alert(1)>",
  agentType: "person",
  siteId: SITE_1,
  state: "draft",
  version: 1,
  updatedAt: "2026-12-07T09:00:00.000Z",
  linkedRecords: 2,
  staleLabels: 1,
  hasUri: false,
  attention: ["no_uri", "stale_label"],
};

const LIST = {
  kind: "agent",
  counts: { agent: 1, place: 4, event: 0 },
  attentionCounts: { no_uri: 1, stale_label: 1, duplicate: 0, unused: 0 },
  authorities: [AUTHORITY],
  next: null,
  truncated: false,
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/authorities?kind=agent&limit=50": [200, LIST],
    ...routes,
  });
}

describe("Authorities", () => {
  it("lists the site's authorities with link counts and what needs attention", async () => {
    const sent = server();
    const { router, container } = renderAt(`/sites/${SITE_1}/authorities`);
    expect(await screen.findByRole("heading", { level: 1, name: "Names and places" })).toBeTruthy();
    const link = await screen.findByRole("link", { name: AUTHORITY.title });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/authorities/${AGENT_ID}`);
    const row = link.closest("tr") as HTMLElement;
    expect(within(row).getByText("2 records")).toBeTruthy();
    expect(within(row).getByText("No identifier URI")).toBeTruthy();
    expect(within(row).getByText("Link labels differ")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    const list = sent.find((s) => s.path.startsWith("/api/authorities?"));
    expect(list?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(router.state.location.search).toBe("");
    // The sidebar names the screen.
    expect(screen.getByRole("link", { name: "Names and places" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/authorities`,
    );
  });

  it("sends the kind, the filter and the search words as the list's query", async () => {
    const sent = server({
      "GET /api/authorities?kind=agent&q=ada+teller&limit=50": [200, LIST],
      "GET /api/authorities?kind=agent&attention=no_uri&q=ada+teller&limit=50": [
        200,
        { ...LIST, authorities: [] },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/authorities`);
    await screen.findByRole("link", { name: AUTHORITY.title });
    await user.type(screen.getByRole("textbox", { name: /Search by name/ }), "ada teller");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByRole("button", { name: "Clear search" });
    expect(sent.some((s) => s.path === "/api/authorities?kind=agent&q=ada+teller&limit=50")).toBe(
      true,
    );
    await user.click(screen.getByRole("button", { name: /Needs attention/ }));
    await user.click(await screen.findByRole("option", { name: "No identifier URI (1)" }));
    expect(await screen.findByText("None match. Try other words, or show all.")).toBeTruthy();
  });

  it("says plainly when the list can't be loaded", async () => {
    server({ "GET /api/authorities?kind=agent&limit=50": [500, { error: "internal" }] });
    renderAt(`/sites/${SITE_1}/authorities`);
    expect(await screen.findByText(/The authorities couldn't be loaded/)).toBeTruthy();
  });
});

describe("the sidebar's Names and places link (S-242)", () => {
  it("shows for someone who sees the whole site, and not for someone who doesn't", async () => {
    server({ "GET /api/working-site": [200, { createKinds: [], review: false, view: true }] });
    const nav = async () => within(await screen.findByRole("navigation", { name: "Oculus" }));
    const first = renderAt(`/sites/${SITE_1}`);
    expect(await (await nav()).findByRole("link", { name: "Names and places" })).toBeTruthy();
    first.unmount();
    vi.unstubAllGlobals();
    server({ "GET /api/working-site": [200, { createKinds: [], review: false, view: false }] });
    renderAt(`/sites/${SITE_1}`);
    const links = await nav();
    await screen.findByRole("link", { name: "Items" });
    await vi.waitFor(() => {
      expect(links.queryByRole("link", { name: "Names and places" })).toBeNull();
    });
  });
});

describe("An authority's page", () => {
  it("lists the records that use it, with the field and the label each gives it", async () => {
    const sent = server({
      [`GET /api/authorities/${AGENT_ID}/uses?limit=50`]: [
        200,
        {
          authority: AUTHORITY,
          records: [
            {
              recordId: RECORD_ID,
              title: "Invented lantern",
              kind: "object",
              siteId: SITE_1,
              state: "published",
              fields: ["creator", "subjects"],
              labels: ["A. Teller", "Invented Ada Teller"],
            },
          ],
          next: null,
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/authorities/${AGENT_ID}`);
    expect(await screen.findByRole("heading", { level: 1, name: AUTHORITY.title })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the record" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${AGENT_ID}`,
    );
    const used = screen.getByRole("link", { name: "Invented lantern" });
    expect(used.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${RECORD_ID}`);
    const row = used.closest("li") as HTMLElement;
    expect(within(row).getByText("creator")).toBeTruthy();
    expect(within(row).getByText("subjects")).toBeTruthy();
    expect(within(row).getByText(/Shown there as A\. Teller; Invented Ada Teller/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Needs attention" })).toBeTruthy();
    expect(screen.getByText("One link still shows this name another way.")).toBeTruthy();
    expect(
      sent.find((s) => s.path.startsWith(`/api/authorities/${AGENT_ID}`))?.headers["x-oculus-site"],
    ).toBe(SITE_1);
  });

  it("lists an agent's relationships from both sides, each linking to the other's page (T-138c2)", async () => {
    const OTHER = "44444444-4444-4444-8444-444444444444";
    server({
      [`GET /api/authorities/${AGENT_ID}/uses?limit=50`]: [
        200,
        {
          authority: AUTHORITY,
          records: [],
          next: null,
          relations: {
            list: [
              {
                field: "parents",
                label: "Parent",
                otherId: OTHER,
                otherTitle: "Invented Teller <b>parent</b>",
                recordedOn: "other",
              },
            ],
            truncated: false,
          },
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/authorities/${AGENT_ID}`);
    expect(await screen.findByRole("heading", { name: "Related people" })).toBeTruthy();
    const link = screen.getByRole("link", { name: /^Invented Teller <b>parent<\/b>/ });
    expect(link.textContent).toContain("Parent (recorded on their record)");
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/authorities/${OTHER}`);
    expect(document.querySelector("b")).toBeNull();
  });

  it("checks an EAC-CPF file, says what it becomes and any likely duplicate, then imports it (T-136b)", async () => {
    const NEW = "55555555-5555-4555-8555-555555555555";
    const TEMPLATE = { key: "t-agent", label: "People", appliesTo: ["agent"], fields: [] };
    const sent = server({
      "GET /api/templates": [
        200,
        { templates: [{ key: "t-agent", version: 1, template: TEMPLATE }] },
      ],
      "POST /api/eac-cpf/plan?template=t-agent": [
        200,
        {
          version: "2",
          title: "Invented <i>Ann</i>",
          agentType: "person",
          fields: {},
          notices: [{ code: "relation_to_link", message: "Link by hand: parent Jane." }],
          duplicates: [{ recordId: AGENT_ID, title: "Invented Ann" }],
        },
      ],
      "POST /api/eac-cpf?template=t-agent": [
        201,
        { recordId: NEW, version: 1, notices: [], duplicates: [] },
      ],
    });
    const { router } = renderAt(`/sites/${SITE_1}/authorities`);
    await userEvent.click(await screen.findByRole("button", { name: "Import an EAC-CPF file" }));
    await userEvent.upload(
      screen.getByLabelText(/^File/),
      new File(["<eac/>"], "ann.xml", { type: "application/xml" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText("Invented <i>Ann</i>")).toBeTruthy();
    expect(document.querySelector("i")).toBeNull();
    expect(screen.getByText("Link by hand: parent Jane.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Invented Ann" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Import as a draft" }));
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/${NEW}`);
    });
    expect(sent.filter((s) => s.method === "POST").map((s) => s.path)).toEqual([
      "/api/eac-cpf/plan?template=t-agent",
      "/api/eac-cpf?template=t-agent",
    ]);
  });

  it("offers records for the functions a file describes, and says what was left (S-635)", async () => {
    const NEW = "55555555-5555-4555-8555-555555555555";
    const TEMPLATE = { key: "t-agent", label: "People", appliesTo: ["agent"], fields: [] };
    const sent = server({
      "GET /api/templates": [
        200,
        { templates: [{ key: "t-agent", version: 1, template: TEMPLATE }] },
      ],
      "POST /api/eac-cpf/plan?template=t-agent": [
        200,
        {
          version: "2",
          title: "Invented Board",
          agentType: "organization",
          fields: {},
          notices: [{ code: "function_details", message: "Kept by name only." }],
          duplicates: [],
          functions: [
            { title: "Schools <b>", recordId: null },
            { title: "Ferries", recordId: AGENT_ID },
          ],
          functionTemplate: { key: "isdf-function", label: "Function" },
        },
      ],
      "POST /api/eac-cpf?template=t-agent&functions=isdf-function": [
        201,
        { recordId: NEW, version: 1, notices: [], duplicates: [], functionProblems: ["Ferries!"] },
      ],
    });
    renderAt(`/sites/${SITE_1}/authorities`);
    await userEvent.click(await screen.findByRole("button", { name: "Import an EAC-CPF file" }));
    await userEvent.upload(screen.getByLabelText(/^File/), new File(["<eac/>"], "b.xml"));
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    const list = await screen.findByRole("list", { name: "Functions it describes" });
    expect(list.textContent).toBe("Schools <b>Ferries (already here, so not made again)");
    expect(screen.getByText("Kept by name only.")).toBeTruthy();
    await userEvent.click(screen.getByRole("checkbox", { name: /draft record for each function/ }));
    expect(screen.queryByText("Kept by name only.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Import as a draft" }));
    expect(await screen.findByText("Ferries!")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the draft" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${NEW}`,
    );
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(2);
  });

  it("checks another file after one was brought in, and forgets a file when it is closed (S-1834)", async () => {
    const MADE = "55555555-5555-4555-8555-555555555555";
    const TEMPLATE = { key: "t-agent", label: "People", appliesTo: ["agent"], fields: [] };
    server({
      "GET /api/templates": [
        200,
        { templates: [{ key: "t-agent", version: 1, template: TEMPLATE }] },
      ],
      "POST /api/eac-cpf/plan?template=t-agent": [
        200,
        { version: "2", title: "Invented Board", agentType: "person", notices: [], duplicates: [] },
      ],
      "POST /api/eac-cpf?template=t-agent": [201, { recordId: MADE, functionProblems: ["Left!"] }],
    });
    const release = holdAnswers("/api/eac-cpf/plan");
    renderAt(`/sites/${SITE_1}/authorities`);
    const open = { name: "Import an EAC-CPF file" };
    await userEvent.click(await screen.findByRole("button", open));
    const file = () => screen.getByLabelText<HTMLInputElement>(/^File/);
    await userEvent.upload(file(), new File(["<eac/>"], "b.xml"));
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    // The check is of this file: no other can be chosen until it answers.
    expect(file().disabled).toBe(true);
    release();
    await userEvent.click(await screen.findByRole("button", { name: "Import as a draft" }));
    expect(await screen.findByText("Left!")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByRole("button", { name: "Import as a draft" })).toBeTruthy();
    expect(screen.queryByText("Left!")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await userEvent.click(await screen.findByRole("button", open));
    expect(screen.queryByText("Invented Board")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Check the file" }).disabled).toBe(
      true,
    );
  });

  it("merges a duplicate found by name into this one, then undoes it (T-138d2)", async () => {
    const DUP = "66666666-6666-4666-8666-666666666666";
    let reads = 0;
    const sent = server({
      // The kept record's version goes up with the merge: the panel stays.
      [`GET /api/authorities/${AGENT_ID}/uses?limit=50`]: () => {
        reads += 1;
        return [
          200,
          { authority: { ...AUTHORITY, version: reads > 1 ? 2 : 1 }, records: [], next: null },
        ];
      },
      "GET /api/authorities?kind=agent&q=Teller&limit=50": [
        200,
        {
          ...LIST,
          authorities: [
            AUTHORITY,
            { ...AUTHORITY, recordId: DUP, title: "Teller, Ada", version: 3, linkedRecords: 4 },
          ],
        },
      ],
      [`POST /api/authorities/${AGENT_ID}/merge`]: [
        201,
        { mergeId: "m-1", moved: 4, undone: false },
      ],
      "POST /api/authority-merges/m-1/undo": [200, { mergeId: "m-1", moved: 4, undone: true }],
    });
    renderAt(`/sites/${SITE_1}/authorities/${AGENT_ID}`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Merge a duplicate into this one" }),
    );
    await userEvent.type(screen.getByRole("textbox", { name: /Find the duplicate/ }), "Teller");
    await userEvent.click(screen.getByRole("button", { name: "Find" }));
    // Itself isn't offered.
    const offered = await screen.findAllByRole("button", { name: /^Merge .* into this one$/ });
    expect(offered.map((b) => b.textContent)).toEqual(["Merge Teller, Ada into this one"]);
    const first = offered[0];
    if (first === undefined) throw new Error("none offered");
    await userEvent.click(first);
    await userEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(await screen.findByText(/4 records' links moved/)).toBeTruthy();
    const merge = sent.find((s) => s.method === "POST" && s.path.endsWith("/merge"));
    expect(merge?.body).toEqual({ mergedId: DUP, keptVersion: 1, mergedVersion: 3 });
    await userEvent.click(screen.getByRole("button", { name: "Undo the merge" }));
    await vi.waitFor(() => {
      expect(sent.some((s) => s.path === "/api/authority-merges/m-1/undo")).toBe(true);
    });
  });

  it("offers a new person, family or organization from the list (T-138b2)", async () => {
    server();
    renderAt(`/sites/${SITE_1}/authorities`);
    const link = await screen.findByRole("link", { name: "+ New person, family or organization" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/new?kind=agent`);
  });

  it("answers a missing authority plainly, and never asks for an address that isn't an ID", async () => {
    server();
    renderAt(`/sites/${SITE_1}/authorities/${AGENT_ID}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Authority not found" }),
    ).toBeTruthy();
    cleanup();
    const sent = server();
    renderAt(`/sites/${SITE_1}/authorities/..%2Fpeople`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Authority not found" }),
    ).toBeTruthy();
    expect(sent.some((s) => s.path.startsWith("/api/authorities/"))).toBe(false);
  });

  it("never says the record is gone when it only couldn't be read (S-1968)", async () => {
    server({
      [`GET /api/authorities/${AGENT_ID}/uses?limit=50`]: [429, { error: "throttled" }],
    });
    renderAt(`/sites/${SITE_1}/authorities/${AGENT_ID}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "This page couldn't be loaded" }),
    ).toBeTruthy();
    expect(screen.queryByText(/no such authority/)).toBeNull();
  });
});

describe("the list's memory", () => {
  it("is forgotten when a session ends, with the items lists (D-083)", async () => {
    const { forgetLists, rememberOther, rememberedOther } = await import("../records/listMemory");
    rememberOther("authorities", SITE_1, { params: { q: "invented private words" }, pages: [] });
    expect(rememberedOther("authorities", SITE_1)).toBeDefined();
    forgetLists();
    expect(rememberedOther("authorities", SITE_1)).toBeUndefined();
  });
});
