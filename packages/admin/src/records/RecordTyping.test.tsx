// @vitest-environment jsdom
// What a person types or picks in the record editor is what is checked, and
// is never lost without a word (full review F20): a pick list and the name
// builder are checked with the new choice (S-1690), an older check's answer
// never replaces a newer one's, copying a record and leaving a form a wizard
// or a message filled in ask first (S-1694), Details opens beside a visitor's
// message (S-1695), nothing is typed into a form being saved (S-1696), and
// levels are in the person's language (S-1699). Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SITE_1,
  chooseFromMore,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import {
  A1,
  RECORD_ID,
  TEMPLATE,
  TYPES_REPLY,
  VERSIONS_REPLY,
  recordReply,
} from "./records.fixtures";
import { applyAdminLanguage, loadAdminCatalog } from "../i18n";
import { forgetLists } from "./listMemory";
import type { FieldTemplate } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
  applyAdminLanguage("en");
});

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;

const template = (key: string, kind: string, change: Partial<FieldTemplate> = {}) => ({
  key,
  version: 1,
  template: { key, label: key, appliesTo: [kind], fields: [], ...change } as FieldTemplate,
});
const TEMPLATES = [
  {
    key: "t-object",
    version: 1,
    template: {
      ...TEMPLATE,
      fields: TEMPLATE.fields.map((f) => (f.key === "condition" ? { ...f, required: true } : f)),
    },
  },
  template("t-agent", "agent"),
  template("t-unit", "archival_unit"),
];

type Route = Reply | ((sent: Sent) => Reply);
interface Checked {
  readonly record: { readonly title: string; readonly fields: Readonly<Record<string, unknown>> };
}

function server(record: Route, routes: Record<string, Route> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object", "agent"], review: true }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, { templates: TEMPLATES }],
    "GET /api/records?limit=25": [200, { records: [], next: null }],
    [`GET ${API}`]: record,
    [`GET ${API}/versions?limit=100`]: [200, VERSIONS_REPLY],
    "POST /api/records/check": (sent) => {
      const { fields, title } = (sent.body as Checked).record;
      return [
        200,
        {
          issues: [
            ...(title === ""
              ? [{ path: ["title"], code: "missing", message: "Give it a title." }]
              : []),
            ...(fields.condition === undefined
              ? [{ path: ["fields", "condition"], code: "missing", message: "Say its condition." }]
              : []),
            ...(fields.shelf === "bad"
              ? [{ path: ["fields", "shelf"], code: "bad", message: "No such shelf." }]
              : []),
          ],
        },
      ];
    },
    ...routes,
  });
}

/** Holds back the answers `held` picks until `go` is called. */
function holdBack(held: (method: string, path: string, body: string) => boolean) {
  const real = globalThis.fetch;
  const waiting: (() => void)[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const answer = await real(path, init);
    if (held(init.method ?? "GET", path, typeof init.body === "string" ? init.body : "")) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    return answer;
  });
  return {
    waiting,
    go: () => {
      for (const resolve of waiting.splice(0)) resolve();
    },
  };
}

async function opened() {
  return screen.findByRole("heading", { level: 1, name: "An invented lantern" });
}

describe("what is checked (S-1690)", () => {
  it("is the choice just made, not the one before it", async () => {
    server([200, recordReply()]);
    renderAt(PATH);
    await opened();
    // The server says it is missing once a save is tried.
    await userEvent.type(screen.getByLabelText(/^Shelf/), "A1");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Say its condition.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Condition/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Good" }));
    await waitFor(() => {
      expect(screen.queryByText("Say its condition.")).toBeNull();
    });
  });

  it("is the name just built from its parts", async () => {
    const sent = server([200, recordReply()], {
      "POST /api/records/check": (s) => [
        200,
        {
          issues:
            (s.body as Checked).record.title === ""
              ? [{ path: ["title"], code: "missing", message: "Give it a title." }]
              : [],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/records/new?kind=agent`);
    await userEvent.click(await screen.findByRole("button", { name: "Start cataloging" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Build the name from its parts" }),
    );
    await userEvent.type(screen.getByRole("textbox", { name: /^Surname/ }), "Cadell");
    await userEvent.click(screen.getByRole("button", { name: "Use as the title" }));
    await waitFor(() => {
      const last = sent.filter((s) => s.path === "/api/records/check").at(-1);
      expect((last?.body as Checked | undefined)?.record.title).toBe("Cadell");
    });
    expect(screen.queryByText("Give it a title.")).toBeNull();
  });

  it("drops an older answer that comes after a newer one", async () => {
    server([200, recordReply({ record: { fields: { note: "Tin.", condition: "good" } } })]);
    const late = holdBack((_, path, body) => path.endsWith("/check") && body.includes('"bad"'));
    renderAt(PATH);
    await opened();
    const shelf = screen.getByLabelText(/^Shelf/);
    await userEvent.type(shelf, "bad");
    await userEvent.tab();
    await waitFor(() => {
      expect(late.waiting).toHaveLength(1);
    });
    await userEvent.type(shelf, "ge 4");
    await userEvent.tab();
    late.go();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("No such shelf.")).toBeNull();
  });

  it("says a problem again when the same is typed after Discard changes", async () => {
    server([200, recordReply({ record: { fields: { note: "Tin.", condition: "good" } } })]);
    renderAt(PATH);
    await opened();
    for (const time of [1, 2]) {
      await userEvent.type(screen.getByLabelText(/^Shelf/), "bad");
      await userEvent.tab();
      expect(await screen.findByText("No such shelf."), String(time)).toBeTruthy();
      await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
      expect(screen.queryByText("No such shelf.")).toBeNull();
    }
  });
});

describe("what isn't saved is asked about (S-1694)", () => {
  const COPY = "33333333-3333-4333-8333-333333333333";

  it("before the record is copied, and nothing is copied when the person stays", async () => {
    const sent = server([200, recordReply()], {
      [`POST ${API}/duplicate`]: [201, { record: { id: COPY } }],
      [`GET /api/records/${COPY}`]: [200, recordReply({ record: { id: COPY, title: "A copy" } })],
    });
    const { router } = renderAt(PATH);
    await opened();
    await userEvent.type(screen.getByLabelText(/^Shelf/), "Unsaved");
    await chooseFromMore("Duplicate this record");
    const asked = await screen.findByRole("region", { name: "Leave without saving?" });
    expect(sent.some((s) => s.path.endsWith("/duplicate"))).toBe(false);
    await userEvent.click(within(asked).getByRole("button", { name: "Stay on this record" }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Shelf/).value).toBe("Unsaved");

    await chooseFromMore("Duplicate this record");
    await userEvent.click(
      within(await screen.findByRole("region", { name: "Leave without saving?" })).getByRole(
        "button",
        { name: "Leave and discard my changes" },
      ),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/${COPY}`);
    });
  });

  it("when a wizard's answers fill the form and nothing was typed in it", async () => {
    server([200, recordReply()]);
    const { router } = renderAt(`/sites/${SITE_1}`);
    const draft = {
      kind: "object",
      title: "From the wizard",
      templateKey: "t-object",
      recordTypeKey: "lantern",
      level: "",
      parentId: "",
      mediaType: "",
      represents: "",
      agentType: "",
      lat: "",
      lng: "",
      fields: { note: "Brass." },
    };
    await router.navigate(`/sites/${SITE_1}/records/new`, { state: { fromWizard: draft } });
    expect(await screen.findByDisplayValue("From the wizard")).toBeTruthy();
    void router.navigate(`/sites/${SITE_1}`);
    expect(await screen.findByRole("region", { name: "Leave without saving?" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/new`);
  });

  it("but not for a new form nobody has touched", async () => {
    server([200, recordReply()]);
    const { router } = renderAt(`/sites/${SITE_1}/records/new?kind=agent`);
    await userEvent.click(await screen.findByRole("button", { name: "Start cataloging" }));
    await screen.findByLabelText(/^Title/);
    await router.navigate(`/sites/${SITE_1}`);
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}`);
  });
});

describe("Details beside a visitor's message (S-1695)", () => {
  it("opens when its tab is pressed", async () => {
    server([200, recordReply()]);
    renderAt(`${PATH}?itemMessage=${RECORD_ID}`);
    await opened();
    expect(screen.getByRole("tab", { name: "Files" }).getAttribute("aria-selected")).toBe("true");
    await userEvent.click(screen.getByRole("tab", { name: "Details" }));
    expect(screen.getByRole("tab", { name: "Details" }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("typing while the record is saved (S-1696)", () => {
  it("puts nothing in the form, so nothing vanishes with the old version", async () => {
    let version = 3;
    server(
      () => [
        200,
        recordReply({
          version,
          record: {
            fields: { note: "Tin.", condition: "good", ...(version > 3 ? { shelf: "A1" } : {}) },
          },
        }),
      ],
      {
        [`PUT ${API}`]: () => {
          version = 4;
          return [200, { record: { id: RECORD_ID }, version }];
        },
      },
    );
    const save = holdBack((method) => method === "PUT");
    renderAt(PATH);
    await opened();
    const shelf = screen.getByLabelText<HTMLInputElement>(/^Shelf/);
    await userEvent.type(shelf, "A1{Enter}");
    await waitFor(() => {
      expect(save.waiting).toHaveLength(1);
    });
    await userEvent.type(shelf, " and more");
    expect(shelf.value).toBe("A1");
    save.go();
    expect(await screen.findByText(/^Saved\./)).toBeTruthy();
    const fresh = screen.getByLabelText<HTMLInputElement>(/^Shelf/);
    await userEvent.type(fresh, "2");
    expect(fresh.value).toBe("A12");
  });
});

describe("levels and names of what changed (S-1699)", () => {
  it("gives a level and a kind of person in the person's language", async () => {
    await loadAdminCatalog("es");
    /** Spanish isn't offered yet, so it is set by hand and the page drawn again. */
    const inSpanish = async () => {
      await opened();
      applyAdminLanguage("es");
      await userEvent.click(screen.getByRole("tab", { name: "History" }));
    };
    const picked = (name: RegExp) => screen.getByRole("button", { name, hidden: true });
    server([
      200,
      recordReply({ record: { kind: "archival_unit", templateKey: "t-unit", level: "file" } }),
    ]);
    const view = renderAt(PATH);
    await inSpanish();
    expect(picked(/^Expediente/)).toBeTruthy();
    view.unmount();
    applyAdminLanguage("en");
    server([
      200,
      recordReply({ record: { kind: "agent", templateKey: "t-agent", agentType: "family" } }),
    ]);
    renderAt(PATH);
    await inSpanish();
    expect(picked(/^Familia/)).toBeTruthy();
  });

  it("says what someone else changed in words, never in the program's", async () => {
    server([200, recordReply({ record: { fields: { note: "Tin.", condition: "good" } } })], {
      [`PUT ${API}`]: [
        412,
        {
          error: "version_conflict",
          conflict: { differences: [{ name: "parentId" }, { name: "workflowState" }] },
        },
      ],
    });
    renderAt(PATH);
    await opened();
    await userEvent.type(screen.getByLabelText(/^Shelf/), "A1");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/since you opened it \(Filed under, Status\)/)).toBeTruthy();
  });
});
