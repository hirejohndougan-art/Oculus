// @vitest-environment jsdom
// System settings › Languages (S-469, D-793): the file of a language's words
// is made here, a file that comes back is checked and read text by text, the
// accepted ones are downloaded as a file, and nothing is sent to the server.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_ENGLISH, loadWholeCatalog } from "@oculus/core/all-words";
import { exportTranslations, importTranslations } from "@oculus/core/i18n";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { CHANGES_PER_PAGE } from "./Translations";

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const PATH = "/settings/languages";

/** The files the page offered to save: their names and what is in them. */
const saved: { name: string; text: Promise<string> }[] = [];
beforeEach(() => {
  let blob: Blob | undefined;
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: (b: Blob) => {
        blob = b;
        return "blob:invented";
      },
      revokeObjectURL: () => undefined,
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    if (blob !== undefined) saved.push({ name: this.download, text: blob.text() });
  });
});
afterEach(() => {
  cleanup();
  saved.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(systemAdmin = true) {
  const sent = fakeServer({ "GET /api/me": [200, { ...me([A1]), systemAdmin }] });
  renderAt(PATH);
  return sent;
}
const file = (entries: object[], language = "es") =>
  new File([JSON.stringify({ format: "oculus-translations-1", language, entries })], "back.json");
const input = () => screen.findByLabelText<HTMLInputElement>(/^Translations file/);

describe("the languages page", () => {
  it("gives a language's file, with what is done so far", async () => {
    const sent = open();
    expect(await screen.findByRole("link", { name: "Languages" })).toBeTruthy();
    expect(await screen.findByText(/^Spanish: [\d,]+ of [\d,]+ texts so far\.$/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Download the Spanish file" }));
    await vi.waitFor(() => {
      expect(saved).toHaveLength(1);
    });
    expect(saved[0]?.name).toBe("oculus-es.json");
    const spanish = (await loadWholeCatalog("es")) ?? {};
    expect(await saved[0]?.text).toBe(exportTranslations("es", ALL_ENGLISH, spanish));
    // Everything here is done in the browser.
    expect(sent.filter((s) => s.method !== "GET")).toEqual([]);
  });

  it("starts a language that has nothing yet", async () => {
    open();
    await userEvent.click(await screen.findByRole("button", { name: /^Spanish Language/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Vietnamese" }));
    expect(await screen.findByText(/^Vietnamese: 0 of [\d,]+ texts so far\.$/)).toBeTruthy();
  });

  it("checks a file, shows each text beside the English, and saves only the accepted ones", async () => {
    const sent = open();
    await userEvent.upload(
      await input(),
      file([
        { key: "common.save", english: "Ignored", text: "Guardar ya" },
        { key: "common.cancel", text: "<b>Anular</b>" },
        { key: "common.close", text: "" },
        { key: "public.home.records", text: "sin números" },
        { key: "no.such.key", text: "x" },
      ]),
    );
    expect(await screen.findByRole("heading", { name: "What back.json holds" })).toBeTruthy();
    expect(
      screen.getByText("Spanish: 2 new or changed texts, 2 refused, 1 left empty."),
    ).toBeTruthy();
    expect(screen.getByText(/"no\.such\.key" isn't a message of Oculus/)).toBeTruthy();
    // The English is Oculus's own, never the file's; markup is only text.
    const table = within(screen.getByRole("table"));
    expect(table.getByText("Save")).toBeTruthy();
    expect(table.queryByText("Ignored")).toBeNull();
    expect(table.getByText("<b>Anular</b>").getAttribute("lang")).toBe("es");
    const button = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: /^Download.*accepted/ });
    expect(button().disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: "Accept: Guardar ya" }));
    await userEvent.click(button());
    expect(saved.map((s) => s.name)).toEqual(["oculus-es-accepted.json"]);
    const text = (await saved[0]?.text) ?? "";
    const back = importTranslations(text, ALL_ENGLISH);
    expect(back.ok && back.catalog).toEqual({ "common.save": "Guardar ya" });
    expect(sent.filter((s) => s.method !== "GET")).toEqual([]);
  });

  it("pages through a long file, and accepts a page at a time", async () => {
    open();
    const keys = Object.keys(ALL_ENGLISH)
      .filter((k) => !(ALL_ENGLISH[k] ?? "").includes("{"))
      .slice(0, CHANGES_PER_PAGE + 3);
    await userEvent.upload(
      await input(),
      file(
        keys.map((key, i) => ({ key, text: `văn bản ${String(i)}` })),
        "vi",
      ),
    );
    expect(await screen.findByText("Page 1 of 2")).toBeTruthy();
    expect(screen.getAllByText("(none yet)")).toHaveLength(CHANGES_PER_PAGE);
    await userEvent.click(screen.getByRole("checkbox", { name: "Accept all on this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: "Accept all on this page" }).checked,
    ).toBe(false);
    expect(screen.getByRole("button", { name: "Download 50 accepted texts" })).toBeTruthy();
  });

  it("says why a file can't be used", async () => {
    open();
    await userEvent.upload(await input(), new File(["not json"], "notes.json"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/The file isn't JSON/);
    await userEvent.upload(await input(), file([], "en"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't a language to translate/);
  });

  it("is a system manager's", async () => {
    open(false);
    await screen.findAllByRole("heading");
    expect(screen.queryByLabelText(/^Translations file/)).toBeNull();
  });
});
