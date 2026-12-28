// @vitest-environment jsdom
// Design › Google › Show your archive on another website (T-167, D-493): the
// embed code for the site's search, newest records, a collection or one
// item, made from the site's public address, with every value escaped; the
// websites typed one a line. Every name here is invented.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { EmbedSettings, embedCode, embedLines } from "./EmbedSettings";

afterEach(() => {
  cleanup();
});

const HOME = "https://archive.example.org/";
const ITEM = "0190f3a2-1111-7aaa-8bbb-0123456789ab";

describe("embedCode", () => {
  it("makes a plain iframe of each kind of embed page", () => {
    expect(embedCode(HOME, "search", { title: "An archive's collection" })).toBe(
      '<iframe src="https://archive.example.org/embed/search" title="An archive\'s collection" width="100%" height="640" loading="lazy" style="border:0"></iframe>',
    );
    expect(embedCode(HOME, "browse", { title: "x" })).toContain(
      'src="https://archive.example.org/embed/browse"',
    );
    expect(embedCode(HOME, "set", { title: "x", set: " Harbour & <tide> papers " })).toContain(
      'src="https://archive.example.org/embed/search?collection=Harbour+%26+%3Ctide%3E+papers"',
    );
    expect(embedCode(HOME, "item", { title: "x", item: ITEM.toUpperCase() })).toContain(
      `src="https://archive.example.org/embed/records/${ITEM}" title="x" width="100%" height="420"`,
    );
    expect(embedCode("https://host.example.org/harbour/", "browse", { title: "x" })).toContain(
      'src="https://host.example.org/harbour/embed/browse"',
    );
  });

  it("escapes the title and waits for a set's name or a real item ID", () => {
    expect(embedCode(HOME, "search", { title: '"><script>' })).toContain(
      'title="&quot;&gt;&lt;script&gt;"',
    );
    expect(embedCode(HOME, "set", { title: "x", set: "  " })).toBeUndefined();
    expect(embedCode(HOME, "item", { title: "x", item: "not-an-id" })).toBeUndefined();
    expect(embedCode(HOME, "item", { title: "x", item: `${ITEM}/../x` })).toBeUndefined();
  });
});

describe("embedLines", () => {
  it("takes one website a line, trimmed, blank lines dropped", () => {
    expect(embedLines(" https://a.example.org \r\n\n https://b.example.org\n")).toEqual([
      "https://a.example.org",
      "https://b.example.org",
    ]);
    expect(embedLines("")).toEqual([]);
  });
});

describe("EmbedSettings", () => {
  it("shows the code to copy for the chosen kind", async () => {
    render(
      <EmbedSettings
        siteName="Invented archive site"
        publicOrigin="https://archive.example.org"
        value="https://wp.example.org"
        errors={[]}
        onChange={() => undefined}
      />,
    );
    const code = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Embed code/ });
    expect(code.value).toContain("/embed/search");
    expect(code.value).toContain('title="Invented archive site\'s collection"');
    await userEvent.click(screen.getByRole("button", { name: /What to show/ }));
    await userEvent.click(await screen.findByRole("option", { name: "One item" }));
    expect(screen.queryByRole("textbox", { name: /Embed code/ })).toBeNull();
    expect(screen.getByText("Fill in the box above to get the embed code.")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: /The item's ID/ }), ITEM);
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Embed code/ }).value,
    ).toContain(`/embed/records/${ITEM}`);
  });

  it("says embedding is off while no website is listed", () => {
    render(
      <EmbedSettings
        siteName="Invented archive site"
        publicOrigin="https://archive.example.org"
        value=""
        errors={[]}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByText(/No website is listed/)).toBeTruthy();
  });
});
