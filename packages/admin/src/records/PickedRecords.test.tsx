// @vitest-environment jsdom
// Several records at once in the Items list (S-3510): ticked from page to
// page, asked first with what the server says it would do, then done; one
// refused is named with why; a field's change can be undone; nothing out of
// sight stays ticked when other records are listed.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt, SITE_1, type Handler, type Reply } from "../testing.fixtures";
import { forgetLists } from "./listMemory";
import { A1, TEMPLATES_REPLY, TYPES_REPLY } from "./records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const id = (n: number) => `6a1b8c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2${String(n)}`;
const row = (n: number, state = "draft") => ({
  recordId: id(n),
  title: `Invented cup ${String(n)}`,
  kind: "object",
  recordTypeKey: null,
  siteId: SITE_1,
  state,
  version: 1,
  updatedAt: "2026-12-30T11:00:00.000Z",
});
interface Body {
  readonly action: string;
  readonly recordIds: readonly string[];
  readonly check?: boolean;
  readonly confirm?: boolean;
  readonly files?: string;
}

function open(answer: (body: Body) => object[], more: Record<string, Reply | Handler> = {}) {
  const sent = fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    "GET /api/records?page=1&limit=25": [200, { records: [row(1), row(2)], next: "25", total: 27 }],
    "GET /api/records?page=2&limit=25": [200, { records: [row(3)], next: null, total: 27 }],
    "GET /api/records?state=draft&page=1&limit=25": [200, { records: [row(1)], total: 1 }],
    "POST /api/picked-records": ({ body }) => [200, { results: answer(body as Body), limit: 25 }],
    ...more,
  });
  renderAt(`/sites/${SITE_1}`);
  const posts = () => sent.filter((s) => s.method === "POST").map((s) => s.body as Body);
  return { sent, posts };
}
const tick = async (n: number) => {
  await screen.findByRole("group", { name: "Several records at once" });
  await userEvent.click(
    await screen.findByRole("checkbox", { name: `Select Invented cup ${String(n)}` }),
  );
};
const bar = () => within(screen.getByRole("group", { name: "Several records at once" }));
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

describe("several records at once (S-3510)", () => {
  it("asks what publishing would do, does it, and names the one that is refused", async () => {
    const { posts } = open(({ recordIds, check }) =>
      recordIds.map((r) =>
        check === true
          ? { id: r, outcome: "would_publish" }
          : r === id(1)
            ? { id: r, outcome: "published" }
            : { id: r, outcome: "refused", issues: [{ code: "x", message: "It has no rights." }] },
      ),
    );
    await tick(1);
    await userEvent.click(bar().getByRole("checkbox", { name: "Select all 2 on this page" }));
    expect(bar().getByText("2 selected")).toBeTruthy();
    await userEvent.click(bar().getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Publish 2 records?")).toBeTruthy();
    expect(posts()).toEqual([{ action: "publish", recordIds: [id(1), id(2)], check: true }]);
    await press("Publish them");
    expect(await screen.findByText(/1 record published/)).toBeTruthy();
    const refused = await screen.findByRole("alert");
    expect(refused.textContent).toContain("Invented cup 2: It has no rights.");
    expect(posts()[1]).toEqual({
      action: "publish",
      recordIds: [id(1), id(2)],
      confirm: true,
    });
  });

  it("changes nothing when they are left as they are", async () => {
    const { posts } = open(({ recordIds }) =>
      recordIds.map((r) => ({ id: r, outcome: "would_draft" })),
    );
    await tick(1);
    await userEvent.click(bar().getByRole("button", { name: "Return to draft" }));
    await screen.findByText("Return 1 record to draft?");
    await press("Leave them as they are");
    expect(screen.queryByText("Return 1 record to draft?")).toBeNull();
    expect(posts()).toHaveLength(1);
  });

  it("asks about photos and files before deleting, and leaves published ones out", async () => {
    const { posts } = open(({ recordIds, check }) =>
      recordIds.map((r) =>
        r === id(2)
          ? { id: r, outcome: "refused", issues: [{ code: "p", message: "It is published." }] }
          : check === true
            ? { id: r, outcome: "would_delete", scans: 2, files: 0, canKeep: true }
            : { id: r, outcome: "deleted" },
      ),
    );
    await tick(1);
    await tick(2);
    await userEvent.click(bar().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Delete 1 record?")).toBeTruthy();
    expect(screen.getByText(/1 record stays as it is/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete them" })).toBeNull();
    await press("Delete them with their photos and files");
    expect(await screen.findByText(/1 record deleted/)).toBeTruthy();
    // Only the one that may go is sent, and the other stays ticked.
    expect(posts()[1]).toEqual({
      action: "delete",
      recordIds: [id(1)],
      files: "delete",
      confirm: true,
    });
    expect(bar().getByText("1 selected")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See Deleted records" }).getAttribute("href")).toBe(
      "/deleted-records",
    );
  });

  it("changes a field and undoes it, asking again for one the public sees", async () => {
    let undos = 0;
    const { sent } = open(
      ({ recordIds, check }) =>
        recordIds.map((r) =>
          check === true
            ? { id: r, outcome: "would_save", fields: ["note"] }
            : { id: r, outcome: "saved", from: 1, to: 2 },
        ),
      {
        "POST /api/picked-records/undo": () => {
          undos += 1;
          return [
            200,
            {
              results: [
                undos === 1
                  ? {
                      id: id(1),
                      outcome: "refused",
                      issues: [{ code: "public_field_restored", message: "Public." }],
                    }
                  : { id: id(1), outcome: "restored" },
              ],
            },
          ];
        },
      },
    );
    await tick(1);
    await userEvent.click(bar().getByRole("button", { name: "Change a field" }));
    const form = within(screen.getByRole("group", { name: "Change a field" }));
    await userEvent.click(form.getByRole("button", { name: /Field/ }));
    const options = await screen.findAllByRole("option", { name: /\(/ });
    const chosen = options[0];
    if (chosen === undefined) throw new Error("no field to choose");
    const key = /\(([a-z0-9_]+)\)$/.exec(chosen.textContent)?.[1];
    await userEvent.click(chosen);
    await userEvent.type(form.getByRole("textbox", { name: "Value" }), "Glass");
    await press("Next");
    await screen.findByText("Change 1 record?");
    await press("Change them");
    expect(await screen.findByText(/1 record changed/)).toBeTruthy();
    expect(sent.filter((s) => s.path === "/api/picked-records").at(-1)?.body).toEqual({
      action: "edit",
      recordIds: [id(1)],
      edits: [{ field: key, op: "set", value: "Glass" }],
    });
    await press("Undo for 1 record");
    await userEvent.click(await screen.findByRole("button", { name: "Undo anyway" }));
    expect(await screen.findByText(/1 record put back/)).toBeTruthy();
    expect(sent.filter((s) => s.path.endsWith("/undo")).at(-1)?.body).toEqual({
      steps: [{ id: id(1), from: 1, to: 2 }],
      confirmMadePublic: [key],
    });
  });

  it("keeps ticks from page to page, and drops them when other records are listed", async () => {
    open(() => []);
    await tick(1);
    await press("Next page");
    await tick(3);
    expect(bar().getByText("2 selected (1 on other pages)")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Any status/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Draft" }));
    await waitFor(() => {
      expect(bar().queryByText(/selected/)).toBeNull();
    });
  });
});
