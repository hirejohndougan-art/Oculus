// @vitest-environment jsdom
// System settings › Fonts for printed forms (S-127d, D-840): a tab under
// Files and preservation listing the four languages, a download per language after a recent
// sign-in, and a refused download said plainly.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const SOURCE = "https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/";
const fonts = (installed: string[], bold: string[] = []) => ({
  source: SOURCE,
  filesFolder: true,
  fonts: [
    ["sc", 8_331_336, 8_543_168],
    ["tc", 5_683_368, 5_839_972],
    ["jp", 4_533_028, 4_656_448],
    ["kr", 4_644_748, 4_816_044],
  ].map(([id, bytes, boldBytes]) => ({
    id,
    bytes,
    installed: installed.includes(id as string),
    boldBytes,
    boldInstalled: bold.includes(id as string),
  })),
});

describe("Fonts for printed forms", () => {
  it("is a settings tab listing each language, and downloads one when asked", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
      "GET /api/system/printed-fonts": [200, fonts(["sc"])],
      "POST /api/system/printed-fonts/jp/download": [200, fonts(["sc", "jp"])],
    });
    renderAt("/settings/printed-fonts");
    const nav = await screen.findByRole("navigation", { name: "System settings" });
    expect(
      within(nav)
        .getByRole("tab", { name: "Fonts for printed forms" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    const table = await screen.findByRole("table", { name: "Fonts by language" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      "Chinese (Simplified)InstalledDownload bold Chinese (Simplified) (8.5 MB)",
      "Chinese (Traditional)Not installedDownload Chinese (Traditional) (5.7 MB)",
      "JapaneseNot installedDownload Japanese (4.5 MB)",
      "KoreanNot installedDownload Korean (4.6 MB)",
    ]);
    expect(screen.getByText(new RegExp(`SIL Open Font License 1.1, from ${SOURCE}`))).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Download Japanese (4.5 MB)" }));
    expect(
      await screen.findByText("The Japanese font is installed. Printed forms use it from now on."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download Japanese (4.5 MB)" })).toBeNull();
    expect(sent.filter((s) => s.method === "POST").map((s) => [s.path, s.body])).toEqual([
      ["/api/system/printed-fonts/jp/download", {}],
    ]);
  });

  it("offers a language's bold font once its regular one is there (S-837)", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
      "GET /api/system/printed-fonts": [200, fonts(["sc", "jp"], ["sc"])],
      "POST /api/system/printed-fonts/jp/download": [200, fonts(["sc", "jp"], ["sc", "jp"])],
    });
    renderAt("/settings/printed-fonts");
    const table = await screen.findByRole("table", { name: "Fonts by language" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => r.textContent).slice(0, 3)).toEqual([
      "Chinese (Simplified)Installed, with bold",
      "Chinese (Traditional)Not installedDownload Chinese (Traditional) (5.7 MB)",
      "JapaneseInstalledDownload bold Japanese (4.7 MB)",
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Download bold Japanese (4.7 MB)" }));
    expect(
      await screen.findByText(
        "The bold Japanese font is installed. Headings in Japanese print in bold from now on.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Japanese/ })).toBeNull();
    expect(sent.filter((s) => s.method === "POST").map((s) => [s.path, s.body])).toEqual([
      ["/api/system/printed-fonts/jp/download", { weight: "bold" }],
    ]);
  });

  it("says plainly when the file wasn't the expected one", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
      "GET /api/system/printed-fonts": [200, fonts([])],
      "POST /api/system/printed-fonts/kr/download": [502, { error: "font_mismatch" }],
    });
    renderAt("/settings/printed-fonts");
    await userEvent.click(await screen.findByRole("button", { name: "Download Korean (4.6 MB)" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "wasn't exactly the expected font, so it wasn't kept",
    );
  });
});
