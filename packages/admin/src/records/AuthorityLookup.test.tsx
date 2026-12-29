// @vitest-environment jsdom
// "Look up" beside term and link fields (T-138f2, D-299): shown only when the
// server's look-ups are on; a chosen result's name and URI go into the field.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FieldInput } from "./FieldInput";
import type { FieldDefinition, FormValue } from "./model";
import { fakeServer, holdAnswers } from "../testing.fixtures";
import { AuthorityLookup } from "./AuthorityLookup";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SUBJECTS: FieldDefinition = {
  key: "subjects",
  label: "Subjects",
  kind: "controlled_term",
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  vocabularies: ["lcsh", "local"],
};
const URIS: FieldDefinition = {
  key: "authority_uris",
  label: "Identifier URIs",
  kind: "link",
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
};
const SOURCES = {
  enabled: true,
  sources: [
    { key: "lcnaf", label: "LCNAF" },
    { key: "lcsh", label: "LCSH" },
    { key: "lcgft", label: "LCGFT" },
    { key: "wikidata", label: "Wikidata" },
  ],
};

function show(field: FieldDefinition, value: FormValue, onChange = vi.fn()) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <FieldInput
        field={field}
        value={value}
        onChange={onChange}
        onBlur={() => undefined}
        errors={undefined}
        inherited={undefined}
        siteId="site-1"
        isReadOnly={false}
      />
    </QueryClientProvider>,
  );
  return onChange;
}

describe("authority look-ups in the record editor", () => {
  it("looks up the typed words in the field's vocabulary and fills name, URI and vocabulary", async () => {
    const sent = fakeServer({
      "GET /api/authority-lookup/sources": [200, SOURCES],
      "GET /api/authority-lookup?source=lcsh&q=Railroads": [
        200,
        {
          source: "lcsh",
          results: [
            { label: "Railroads", uri: "http://id.loc.gov/authorities/subjects/sh85110731" },
          ],
        },
      ],
    });
    const onChange = show(SUBJECTS, { label: "Railroads", uri: "", vocabulary: "" });
    await userEvent.click(await screen.findByRole("button", { name: "Look up Subjects" }));
    // Only the field's LC vocabulary is offered.
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Words to look up" }).value).toBe(
      "Railroads",
    );
    await userEvent.click(screen.getByRole("button", { name: "Look up" }));
    await userEvent.click(await screen.findByRole("button", { name: "Use Railroads" }));
    expect(onChange).toHaveBeenLastCalledWith({
      label: "Railroads",
      uri: "http://id.loc.gov/authorities/subjects/sh85110731",
      vocabulary: "lcsh",
    });
    expect(sent.map((s) => s.path)).toContain("/api/authority-lookup?source=lcsh&q=Railroads");
  });

  it("a link field takes the URI, and keeps a label already typed", async () => {
    fakeServer({
      "GET /api/authority-lookup/sources": [200, SOURCES],
      "GET /api/authority-lookup?source=lcsh&q=Example": [
        200,
        { results: [{ label: "Example", uri: "http://id.loc.gov/authorities/subjects/sh1" }] },
      ],
    });
    const onChange = show(URIS, { url: "", label: "Our label" });
    await userEvent.click(await screen.findByRole("button", { name: "Look up Identifier URIs" }));
    const words = screen.getByRole("textbox", { name: "Words to look up" });
    await userEvent.clear(words);
    await userEvent.type(words, "Example");
    await userEvent.click(screen.getByRole("button", { name: "Look up" }));
    await userEvent.click(await screen.findByRole("button", { name: "Use Example" }));
    expect(onChange).toHaveBeenLastCalledWith({
      url: "http://id.loc.gov/authorities/subjects/sh1",
      label: "Our label",
    });
  });

  it("shows nothing when look-ups are off, and says to paste the URI when the source fails", async () => {
    fakeServer({ "GET /api/authority-lookup/sources": [200, { ...SOURCES, enabled: false }] });
    show(SUBJECTS, { label: "x", uri: "", vocabulary: "" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: /Look up/ })).toBeNull();
    cleanup();
    fakeServer({
      "GET /api/authority-lookup/sources": [200, SOURCES],
      "GET /api/authority-lookup?source=lcsh&q=x": [503, { error: "lookup_unavailable" }],
    });
    show(SUBJECTS, { label: "x", uri: "", vocabulary: "" });
    await userEvent.click(await screen.findByRole("button", { name: "Look up Subjects" }));
    await userEvent.click(screen.getByRole("button", { name: "Look up" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/paste the URI/);
  });

  it("shows a result's text as text", async () => {
    fakeServer({
      "GET /api/authority-lookup/sources": [200, SOURCES],
      "GET /api/authority-lookup?source=lcsh&q=x": [
        200,
        { results: [{ label: "<b>bold</b>", uri: "http://id.loc.gov/authorities/subjects/sh2" }] },
      ],
    });
    show(SUBJECTS, { label: "x", uri: "", vocabulary: "" });
    await userEvent.click(await screen.findByRole("button", { name: "Look up Subjects" }));
    await userEvent.click(screen.getByRole("button", { name: "Look up" }));
    expect(await screen.findByRole("button", { name: "Use <b>bold</b>" })).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
  });

  it("looks up on Enter without saving the record, and keeps the source still meanwhile (S-1835)", async () => {
    fakeServer({
      "GET /api/authority-lookup/sources": [200, SOURCES],
      "GET /api/authority-lookup?source=lcsh&q=Ferries": [200, { results: [] }],
    });
    const release = holdAnswers("q=Ferries");
    const saved = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            saved();
          }}
        >
          <AuthorityLookup
            fieldLabel="Subjects"
            sources={["lcsh", "wikidata"]}
            words=""
            onPick={vi.fn()}
            isReadOnly={false}
          />
          <button type="submit">Save</button>
        </form>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Look up Subjects" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Words to look up" }),
      "Ferries{Enter}",
    );
    const source = screen.getByRole<HTMLButtonElement>("button", { name: /LCSH/ });
    expect(source.disabled).toBe(true);
    release();
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(source.disabled).toBe(false);
    expect(saved).not.toHaveBeenCalled();
  });
});
