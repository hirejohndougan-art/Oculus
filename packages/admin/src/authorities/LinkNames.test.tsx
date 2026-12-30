// @vitest-environment jsdom
// Link typed names (T-138e2, D-318): a group is linked by saving each record
// through PUT /api/records/:id from the version just read (If-Match), or by
// proposing the change where the approval step holds it; a single link field
// that already links elsewhere is left as it was; nothing else in the record
// changes; failures are reported per record; names shown as text.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import type { FieldDefinition, ReadRecordReply } from "../records/model";
import { A1, ALL, STORED } from "../records/records.fixtures";
import { linkGroup, withLink } from "./LinkNames";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT = "22222222-2222-4222-8222-222222222222";
const OTHER = "44444444-4444-4444-8444-444444444444";
const R1 = "55555555-5555-4555-8555-555555555555";
const R2 = "66666666-6666-4666-8666-666666666666";
const R3 = "77777777-7777-4777-8777-777777777777";
const R4 = "88888888-8888-4888-8888-888888888888";
const R5 = "99999999-9999-4999-8999-999999999999";

const field = (repeatable: boolean): FieldDefinition => ({
  key: "creator",
  label: "Creator",
  kind: "record_link",
  required: false,
  repeatable,
  visibility: "public",
  inherited: false,
});

const stored = (id: string, fields: Record<string, unknown>) =>
  ({ ...STORED, id, fields }) as ReadRecordReply["record"];

describe("withLink", () => {
  it("fills an empty single field, appends to a list, and leaves the rest of the record alone", () => {
    const one = withLink(
      stored(R1, { creator_text: "Ada Teller" }),
      field(false),
      AGENT,
      "Ada Teller",
    );
    expect(one).toMatchObject({
      id: R1,
      fields: { creator_text: "Ada Teller", creator: { recordId: AGENT, label: "Ada Teller" } },
    });
    const many = withLink(
      stored(R1, { creator: [{ recordId: OTHER, label: "Other" }] }),
      field(true),
      AGENT,
      "Ada",
    );
    expect(many).toMatchObject({
      fields: {
        creator: [
          { recordId: OTHER, label: "Other" },
          { recordId: AGENT, label: "Ada" },
        ],
      },
    });
  });

  it("does nothing when it already links there, and won't replace another link", () => {
    expect(
      withLink(stored(R1, { creator: { recordId: AGENT, label: "x" } }), field(false), AGENT, "y"),
    ).toBe("same");
    expect(
      withLink(stored(R1, { creator: { recordId: OTHER, label: "x" } }), field(false), AGENT, "y"),
    ).toBe("elsewhere");
  });
});

describe("linkGroup", () => {
  it("saves, proposes where review holds the record, skips and reports failures", async () => {
    const read = (id: string, fields: Record<string, unknown>, version: number): Reply => [
      200,
      { record: stored(id, fields), version, state: "draft", can: ALL, inherited: [] },
    ];
    const sent = fakeServer({
      [`GET /api/records/${R1}`]: read(R1, { creator_text: "Ada Teller" }, 3),
      [`PUT /api/records/${R1}`]: [200, {}],
      [`GET /api/records/${R2}`]: read(R2, { creator_text: "Teller, Ada" }, 5),
      [`PUT /api/records/${R2}`]: [409, { error: "review_required" }],
      [`POST /api/records/${R2}/proposals`]: [201, { change: {} }],
      [`GET /api/records/${R3}`]: read(
        R3,
        { creator_text: "Ada", creator: { recordId: OTHER, label: "Other" } },
        1,
      ),
      [`GET /api/records/${R4}`]: read(R4, { creator_text: "A. Teller" }, 2),
      [`PUT /api/records/${R4}`]: [412, { error: "version_conflict" }],
      // Its name was changed since the list was read: left alone.
      [`GET /api/records/${R5}`]: read(R5, { creator_text: "Doe, Jane" }, 4),
    });
    const group = (id: string, name: string) => ({
      recordId: id,
      title: `Invented record ${id.slice(0, 2)}`,
      state: "draft",
      version: 1,
      linked: [],
      name,
    });
    const outcome = await linkGroup(
      SITE_1,
      [
        group(R1, "Ada Teller"),
        group(R2, "Teller, Ada"),
        group(R3, "Ada"),
        group(R4, "A. Teller"),
        group(R5, "Ada Teller"),
      ],
      field(false),
      "creator_text",
      { recordId: AGENT, title: "Invented Ada Teller" },
    );
    expect(outcome.saved).toBe(1);
    expect(outcome.proposed).toBe(1);
    expect(outcome.skipped).toBe(1);
    expect(outcome.changedSince).toBe(1);
    expect(sent.some((x) => x.method === "PUT" && x.path === `/api/records/${R5}`)).toBe(false);
    expect(outcome.failed.map((f) => f.title)).toEqual(["Invented record 88"]);
    const put = sent.find((s) => s.method === "PUT" && s.path === `/api/records/${R1}`);
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(put?.body).toMatchObject({
      record: {
        fields: {
          creator_text: "Ada Teller",
          creator: { recordId: AGENT, label: "Invented Ada Teller" },
        },
      },
    });
    const proposal = sent.find((s) => s.path === `/api/records/${R2}/proposals`);
    expect(proposal?.headers["if-match"]).toBe('"v5"');
    // Nothing was written to the record that already links elsewhere.
    expect(sent.some((s) => s.method === "PUT" && s.path === `/api/records/${R3}`)).toBe(false);
  });
});

describe("the screen", () => {
  it("asks for the template and fields, then shows the groups with their suggestions", async () => {
    const template = {
      key: "t-letter",
      version: 1,
      template: {
        key: "t-letter",
        organizationId: "org",
        label: "Letters",
        appliesTo: ["object"],
        fields: [
          { ...field(false) },
          {
            key: "creator_text",
            label: "Creator as typed",
            kind: "text",
            required: false,
            repeatable: false,
            visibility: "staff",
            inherited: false,
          },
        ],
      },
    };
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/templates": [200, { templates: [template] }],
      "GET /api/name-groups?template=t-letter&text=creator_text&link=creator&limit=20": [
        200,
        {
          groups: [
            {
              key: "ada teller",
              names: [{ name: "Teller, Ada <img src=x onerror=alert(1)>", records: 2 }],
              records: [
                {
                  recordId: R1,
                  title: "Invented letter",
                  state: "draft",
                  version: 1,
                  linked: [],
                  name: "Teller, Ada",
                },
              ],
              recordCount: 2,
              suggestions: [{ recordId: AGENT, title: "Invented Ada Teller" }],
            },
          ],
          next: null,
          truncated: false,
          waitingForReview: 2,
          linkKinds: ["agent"],
        },
      ],
      // A pasted ID of a record of another kind (S-276).
      [`GET /api/records/${OTHER}`]: [
        200,
        {
          record: { ...stored(OTHER, {}), kind: "object", title: "Invented teapot" },
          version: 1,
          state: "draft",
          can: ALL,
          inherited: [],
        },
      ],
    });
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/link-names`);
    expect(await screen.findByRole("heading", { level: 1, name: "Link typed names" })).toBeTruthy();
    const pick = async (label: RegExp, option: string) => {
      await user.click(screen.getByRole("button", { name: label }));
      await user.click(await screen.findByRole("option", { name: option }));
    };
    await pick(/Template/, "Letters");
    await pick(/Names typed in/, "Creator as typed");
    await pick(/Link them in/, "Creator");
    const card = await screen.findByRole("region", {
      name: "Teller, Ada <img src=x onerror=alert(1)>",
    });
    expect(within(card).getByRole("link", { name: "Invented letter" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: /Link them to/ }).textContent).toContain(
      "Invented Ada Teller",
    );
    expect(within(card).getByRole("button", { name: "Link this record" })).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    // Records whose change waits for review are counted, not listed (S-276).
    expect(
      screen.getByText(/2 records with a name to link are left out: a change of each is waiting/),
    ).toBeTruthy();
    // A pasted record of a kind the field doesn't take: refused once, nothing read or saved.
    await user.click(within(card).getByRole("button", { name: /Link them to/ }));
    await user.click(await screen.findByRole("option", { name: "Another record (paste its ID)" }));
    await user.type(within(card).getByRole("textbox", { name: /The record's ID/ }), OTHER);
    await user.click(within(card).getByRole("button", { name: "Link this record" }));
    const status = await within(card).findByRole("status");
    expect(status.textContent).toContain(
      "“Invented teapot” is an object; this field links to a person, family or organization.",
    );
    expect(sent.some((x) => x.path === `/api/records/${R1}`)).toBe(false);
    expect(sent.some((x) => x.method !== "GET")).toBe(false);
  });

  it("adds a new person from the name after the check for similar names, then links the group (S-476)", async () => {
    const NEW = "33333333-3333-4333-8333-333333333333";
    let puts = 0;
    const letters = {
      key: "t-letter",
      version: 1,
      template: {
        key: "t-letter",
        organizationId: "org",
        label: "Letters",
        appliesTo: ["object"],
        fields: [
          { ...field(false) },
          {
            key: "creator_text",
            label: "Creator as typed",
            kind: "text",
            required: false,
            repeatable: false,
            visibility: "staff",
            inherited: false,
          },
        ],
      },
    };
    const people = {
      key: "t-person",
      version: 1,
      template: {
        key: "t-person",
        organizationId: "org",
        label: "People",
        appliesTo: ["agent"],
        fields: [],
      },
    };
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/templates": [200, { templates: [letters, people] }],
      "GET /api/record-types": [200, { recordTypes: [] }],
      "GET /api/name-groups?template=t-letter&text=creator_text&link=creator&limit=20": () => [
        200,
        {
          // The first try fails, so the group stays; the second links its record.
          groups:
            puts > 1
              ? []
              : [
                  {
                    key: "ada teller",
                    names: [{ name: "Teller, Ada", records: 1 }],
                    records: [
                      {
                        recordId: R1,
                        title: "Invented letter",
                        state: "draft",
                        version: 1,
                        linked: [],
                        name: "Teller, Ada",
                      },
                    ],
                    recordCount: 1,
                    suggestions: [],
                  },
                ],
          next: null,
          truncated: false,
          linkKinds: ["agent"],
        },
      ],
      "GET /api/authorities?kind=agent&q=Teller%2C+Ada&limit=10": [
        200,
        { authorities: [{ recordId: AGENT, title: "Teller, Adah" }] },
      ],
      "POST /api/records": [201, { record: { id: NEW, title: "Teller, Ada" } }],
      [`GET /api/records/${NEW}`]: [
        200,
        {
          record: { ...stored(NEW, {}), kind: "agent", title: "Teller, Ada" },
          version: 1,
          state: "draft",
          can: ALL,
          inherited: [],
        },
      ],
      [`GET /api/records/${R1}`]: [
        200,
        {
          record: stored(R1, { creator_text: "Teller, Ada" }),
          version: 2,
          state: "draft",
          can: ALL,
          inherited: [],
        },
      ],
      [`PUT /api/records/${R1}`]: () => {
        puts += 1;
        return puts === 1 ? [503, { error: "busy" }] : [200, {}];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/link-names`);
    const pick = async (label: RegExp, option: string) => {
      await user.click(await screen.findByRole("button", { name: label }));
      await user.click(await screen.findByRole("option", { name: option }));
    };
    await pick(/Template/, "Letters");
    await pick(/Names typed in/, "Creator as typed");
    await pick(/Link them in/, "Creator");
    const card = await screen.findByRole("region", { name: "Teller, Ada" });
    await user.click(within(card).getByRole("button", { name: /Link them to/ }));
    await user.click(
      await screen.findByRole("option", { name: "Nobody here yet: add them from this name" }),
    );
    expect(within(card).getByRole<HTMLInputElement>("textbox", { name: /Their name/ }).value).toBe(
      "Teller, Ada",
    );
    await user.click(within(card).getByRole("button", { name: "Link this record" }));
    // A similar name: shown, nothing saved yet.
    expect(await within(card).findByRole("link", { name: "Teller, Adah" })).toBeTruthy();
    expect(sent.some((x) => x.method !== "GET")).toBe(false);
    await user.click(
      within(card).getByRole("button", { name: "Add “Teller, Ada” anyway and link" }),
    );
    await within(card).findByRole("status");
    const post = sent.find((x) => x.method === "POST" && x.path === "/api/records");
    expect(post?.body).toMatchObject({
      record: { kind: "agent", title: "Teller, Ada", templateKey: "t-person", agentType: "person" },
    });
    const put = sent.find((x) => x.method === "PUT" && x.path === `/api/records/${R1}`);
    expect(
      (put?.body as { record: { fields: Record<string, unknown> } }).record.fields.creator,
    ).toEqual({ recordId: NEW, label: "Teller, Ada" });
    // Tried again: with the person just added, never a second one (S-1965).
    await user.click(await within(card).findByRole("button", { name: "Link this record" }));
    // The group is gone, and what became of it is still said.
    expect(await screen.findByText(/No names left to link/)).toBeTruthy();
    expect(screen.getByText("“Teller, Ada”: 1 saved.")).toBeTruthy();
    expect(sent.filter((x) => x.method === "POST" && x.path === "/api/records")).toHaveLength(1);
  });
});
