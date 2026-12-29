// @vitest-environment jsdom
// The rights field (T-112): a pick list of the statements and licenses the
// site offers, what the chosen one means, and "What do these mean?".
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FieldInput } from "./FieldInput";
import type { FieldDefinition } from "./model";
import { rightsChoicesKey } from "./RightsGuide";

const RIGHTS: FieldDefinition = {
  key: "rights",
  label: "Rights",
  kind: "rights",
  required: true,
  repeatable: false,
  visibility: "public",
  inherited: false,
};
const SITE = "site-1";
const INC = "http://rightsstatements.org/vocab/InC/1.0/";
const CNE = "http://rightsstatements.org/vocab/CNE/1.0/";

afterEach(cleanup);

function renderRights(uri: string, hidden: readonly string[], onChange = vi.fn()) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(rightsChoicesKey(SITE), { hidden, version: 1, canChange: false });
  render(
    <QueryClientProvider client={queries}>
      <FieldInput
        field={RIGHTS}
        value={{ uri, note: "" }}
        onChange={onChange}
        onBlur={() => undefined}
        errors={undefined}
        inherited={undefined}
        siteId={SITE}
        isReadOnly={false}
      />
    </QueryClientProvider>,
  );
  return onChange;
}

describe("the rights field", () => {
  it("offers the site's statements and licenses, and stores the chosen one's URI", async () => {
    const onChange = renderRights("", [INC]);
    await userEvent.click(screen.getByRole("button", { name: /Rights statement or license/ }));
    const listbox = await screen.findByRole("listbox");
    // 20 accepted, one hidden by the site, plus "None chosen".
    expect(within(listbox).getAllByRole("option")).toHaveLength(20);
    expect(within(listbox).queryByRole("option", { name: "In Copyright (InC)" })).toBeNull();
    await userEvent.click(
      within(listbox).getByRole("option", { name: "Copyright Not Evaluated (CNE)" }),
    );
    expect(onChange).toHaveBeenLastCalledWith({ uri: CNE, note: "" });
    expect(screen.queryByRole("textbox", { name: "Link (URI)" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Note" })).toBeTruthy();
  });

  it("keeps a record's own value the site hides, and says what the chosen one means", () => {
    renderRights(INC, [INC]);
    expect(screen.getByText(/Still under copyright\./)).toBeTruthy();
    const meaning = screen.getByText(/Still under copyright\./);
    expect(meaning.querySelector("a")?.getAttribute("href")).toBe(
      "https://rightsstatements.org/page/InC/1.0/",
    );
    expect(meaning.textContent).toMatch(
      /Full definition of In Copyright \(InC\) \(opens in a new tab\)/,
    );
  });

  it("explains every offered choice under 'What do these mean?'", async () => {
    renderRights("", [INC]);
    await userEvent.click(screen.getByText("What do these mean?"));
    const statements = screen.getByRole("region", { name: "RightsStatements.org" });
    expect(within(statements).getAllByRole("listitem")).toHaveLength(11);
    expect(within(statements).getByText(/Nobody has checked the copyright yet/)).toBeTruthy();
    const cc = screen.getByRole("region", { name: "Creative Commons" });
    expect(within(cc).getAllByRole("listitem")).toHaveLength(8);
  });
});

describe("a record link field (T-138a)", () => {
  const LINK: FieldDefinition = {
    key: "creator",
    label: "Creator",
    kind: "record_link",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
  };
  const SITE_ID = "33333333-3333-4333-8333-333333333333";
  const AGENT = "22222222-2222-4222-8222-222222222222";

  function renderLink(recordId: string) {
    // In a Query client: the link's relation picker reads the relationship types (T-155b3a).
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <FieldInput
          field={LINK}
          value={{ recordId, label: "Invented Ada Teller" }}
          onChange={() => undefined}
          onBlur={() => undefined}
          errors={undefined}
          inherited={undefined}
          siteId={SITE_ID}
          isReadOnly={false}
        />
      </QueryClientProvider>,
    );
  }

  it("opens the record it links to, such as an authority", () => {
    renderLink(AGENT);
    expect(screen.getByRole("link", { name: "Open the linked record" }).getAttribute("href")).toBe(
      `/sites/${SITE_ID}/records/${AGENT}`,
    );
  });

  it("offers no link while the ID isn't one", () => {
    renderLink("../people");
    expect(screen.queryByRole("link", { name: "Open the linked record" })).toBeNull();
  });
});

describe("a record link's relationship (T-155b3a)", () => {
  it("is picked from the organization's types by name", async () => {
    const LINK: FieldDefinition = {
      key: "related",
      label: "Related",
      kind: "record_link",
      required: false,
      repeatable: false,
      visibility: "public",
      inherited: false,
    };
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queries.setQueryData(
      ["relationship-types"],
      [
        {
          type: { key: "copy_of", label: "is a copy of", inverseLabel: "has a copy" },
          version: 1,
        },
      ],
    );
    const onChange = vi.fn();
    render(
      <QueryClientProvider client={queries}>
        <FieldInput
          field={LINK}
          value={{ recordId: "22222222-2222-4222-8222-222222222222", label: "Invented print" }}
          onChange={onChange}
          onBlur={() => undefined}
          errors={undefined}
          inherited={undefined}
          siteId="33333333-3333-4333-8333-333333333333"
          isReadOnly={false}
        />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: /Relationship/ }));
    await userEvent.click(await screen.findByRole("option", { name: "is a copy of (copy_of)" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ relation: "copy_of", label: "Invented print" }),
    );
  });
});

describe("the new kinds' inputs (T-192b)", () => {
  function renderKind(field: FieldDefinition, value: unknown, onChange = vi.fn()) {
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queries}>
        <FieldInput
          field={field}
          value={value as never}
          onChange={onChange}
          onBlur={() => undefined}
          errors={undefined}
          inherited={undefined}
          siteId={SITE}
          isReadOnly={false}
        />
      </QueryClientProvider>,
    );
    return onChange;
  }
  const of = (kind: FieldDefinition["kind"], extra: Partial<FieldDefinition> = {}) => ({
    ...RIGHTS,
    key: kind,
    label: `Invented ${kind}`,
    kind,
    required: false,
    ...extra,
  });

  it("offers yes or no as a choice", async () => {
    const onChange = renderKind(of("yes_no"), "");
    await userEvent.click(screen.getByRole("button", { name: /Invented yes_no/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Yes" }));
    expect(onChange).toHaveBeenCalledWith("yes");
  });

  it("asks a measurement for its sizes and a unit from the list", async () => {
    const onChange = renderKind(of("measurement"), { d1: "8", d2: "", d3: "", unit: "" });
    expect(screen.getByRole("textbox", { name: "Size" })).toBeTruthy();
    expect(screen.getByText(/One to three sizes/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Unit/ }));
    await userEvent.click(await screen.findByRole("option", { name: "inches (in.)" }));
    expect(onChange).toHaveBeenCalledWith({ d1: "8", d2: "", d3: "", unit: "in" });
  });

  it("says a number field's range, and a staff-only kind's mark", () => {
    renderKind(of("number", { min: 0, max: 10 }), "");
    expect(screen.getByText(/From 0 to 10\./)).toBeTruthy();
    cleanup();
    renderKind(of("email", { visibility: "staff" }), "");
    expect(screen.getByText("Staff only")).toBeTruthy();
  });
});

describe("a stored value its list no longer offers (S-1687)", () => {
  const list: FieldDefinition = {
    key: "condition",
    label: "Condition",
    kind: "list",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    options: [{ value: "good", label: "Good" }],
  };
  const show = (field: FieldDefinition, value: string | Record<string, string>) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FieldInput
          field={field}
          value={value}
          onChange={() => undefined}
          onBlur={() => undefined}
          errors={undefined}
          inherited={undefined}
          siteId={SITE}
          isReadOnly={false}
        />
      </QueryClientProvider>,
    );

  it("is shown, not said to be empty", () => {
    show(list, "worn");
    expect(screen.getByRole("button", { name: /Condition/ }).textContent).toContain("worn");
  });

  it("nor in a group's own list", () => {
    show(
      {
        ...list,
        key: "marks",
        label: "Marks",
        kind: "group",
        subfields: [{ key: "side", label: "Side", kind: "list", options: list.options }],
      } as FieldDefinition,
      { side: "reverse" },
    );
    expect(screen.getByRole("button", { name: /Side/ }).textContent).toContain("reverse");
  });

  it("nor a term's vocabulary", () => {
    show(
      {
        ...list,
        key: "subjects",
        label: "Subject",
        kind: "controlled_term",
        vocabularies: ["lcsh"],
      },
      { label: "Lamps", vocabulary: "aat", uri: "" },
    );
    expect(screen.getByRole("button", { name: /Vocabulary/ }).textContent).toContain("aat");
  });
});
