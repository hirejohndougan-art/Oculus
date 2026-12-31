// @vitest-environment jsdom
// A site's settings (T-080f4): the sidebar link only for those the server
// answers the site's public access to; the three choices; a note when
// Password is chosen with no site password set; the change sent with the
// version read and the CSRF token; the password re-entry form when the
// server asks; a refusal said plainly. Every name is invented.
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { rightsChoicesKey } from "../records/RightsGuide";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { RightsChoicesSection } from "./RightsChoicesSection";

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
const PATH = `/api/sites/${SITE_1}/public-access`;

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/site-locks": [200, { locked: [] }],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    ...routes,
  });
}

describe("site settings", () => {
  it("shows the link to the site's managers only", async () => {
    server({
      [`GET ${PATH}`]: [200, { access: "open", version: 0, passwordSet: false, effective: "open" }],
    });
    renderAt(`/sites/${SITE_1}`);
    // Under the settings button by the account's name (John, 2026-12-07).
    expect((await screen.findByRole("link", { name: "Settings" })).getAttribute("href")).toBe(
      `/sites/${SITE_1}/settings`,
    );
    cleanup();
    server({ [`GET ${PATH}`]: [404, { error: "not_found" }] });
    renderAt(`/sites/${SITE_1}/settings`);
    expect(await screen.findByText(/Only this site's managers and system managers/)).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("sets the public access from the version read, warning when no password is set", async () => {
    let state = { access: "open", version: 0, passwordSet: false, effective: "open" };
    const sent = server({
      [`GET ${PATH}`]: () => [200, state],
      [`PUT ${PATH}`]: (s) => {
        const access = (s.body as { access: string }).access;
        state = { access, version: state.version + 1, passwordSet: false, effective: "restricted" };
        return [200, state];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/settings`);
    const radios = await screen.findAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual([
      "open",
      "password",
      "restricted",
    ]);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /Open/ }).checked).toBe(true);
    await user.click(screen.getByRole("radio", { name: /Password/ }));
    expect(screen.getByText(/This site has no password yet/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Saved. Visitors see the change at once./)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ access: "password" });
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
  });

  it("asks to confirm who it is when the server wants a recent sign-in, then saves", async () => {
    let fresh = false;
    const sent = server({
      [`GET ${PATH}`]: [
        200,
        { access: "password", version: 3, passwordSet: true, effective: "password" },
      ],
      [`PUT ${PATH}`]: () =>
        fresh
          ? [200, { access: "restricted", version: 4, passwordSet: true, effective: "restricted" }]
          : [403, { error: "reauthentication_required" }],
      "POST /api/reauthenticate": () => {
        fresh = true;
        return [200, { session: me([A1]) }];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/settings`);
    await user.click(await screen.findByRole("radio", { name: /Restricted/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "an invented passphrase");
    await user.type(screen.getByLabelText(/Code from your app/), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText(/Saved. Visitors see the change at once./)).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts).toHaveLength(2);
    expect(puts[1]?.headers["if-match"]).toBe('"v3"');
  });

  it("turns 'Powered by Oculus' off from the version read, and back on (T-108)", async () => {
    const FOOTER = `/api/sites/${SITE_1}/footer-credit`;
    let state = { shown: true, version: 0 };
    const sent = server({
      [`GET ${PATH}`]: [200, { access: "open", version: 2, passwordSet: false, effective: "open" }],
      [`GET ${FOOTER}`]: () => [200, state],
      [`PUT ${FOOTER}`]: (s) => {
        state = { shown: (s.body as { shown: boolean }).shown, version: state.version + 1 };
        return [200, state];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/settings`);
    const box = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: /Show ‘Powered by Oculus’ in the footer/,
    });
    expect(box.checked).toBe(true);
    const save = screen.getByRole("button", { name: "Save footer" });
    expect(
      save.getAttribute("aria-disabled") ?? String((save as HTMLButtonElement).disabled),
    ).toMatch(/true/);
    await user.click(box);
    await user.click(save);
    expect(await screen.findByText(/Saved. Visitors see the change at once./)).toBeTruthy();
    let puts = sent.filter((s) => s.method === "PUT");
    expect(puts.map((p) => [p.body, p.headers["if-none-match"]])).toEqual([
      [{ shown: false }, "*"],
    ]);
    expect(box.checked).toBe(false);
    await user.click(box);
    await user.click(screen.getByRole("button", { name: "Save footer" }));
    await vi.waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT")).toHaveLength(2);
    });
    puts = sent.filter((s) => s.method === "PUT");
    expect([puts[1]?.body, puts[1]?.headers["if-match"]]).toEqual([{ shown: true }, '"v1"']);
  });

  it("chooses the site's languages and default from the version read (T-139a4b)", async () => {
    const LANGUAGES = `/api/sites/${SITE_1}/languages`;
    let state = {
      offered: ["en"],
      default: "en",
      version: 0,
      choices: ["en", "es"],
      awaitingReview: ["es"],
    };
    const sent = server({
      [`GET ${PATH}`]: [200, { access: "open", version: 2, passwordSet: false, effective: "open" }],
      [`GET ${LANGUAGES}`]: () => [200, state],
      [`PUT ${LANGUAGES}`]: (s) => {
        const body = s.body as { offered: string[]; default: string };
        state = { ...state, ...body, version: state.version + 1 };
        return [200, state];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/settings`);
    const english = await screen.findByRole<HTMLInputElement>("checkbox", { name: /^English/ });
    const spanish = screen.getByRole<HTMLInputElement>("checkbox", { name: /^Spanish/ });
    expect([english.checked, spanish.checked]).toEqual([true, false]);
    // A draft's words: said plainly, still ready to tick.
    expect(spanish.getAttribute("aria-describedby")).toBe("site-language-es-help");
    expect(screen.getByText(/still wait for a fluent speaker's review/)).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save languages" });
    expect(
      save.getAttribute("aria-disabled") ?? String((save as HTMLButtonElement).disabled),
    ).toMatch(/true/);
    await user.click(spanish);
    await user.selectOptions(screen.getByRole("combobox", { name: /Default language/ }), "es");
    await user.click(save);
    expect(await screen.findByText(/Saved. Visitors see the change at once./)).toBeTruthy();
    let puts = sent.filter((s) => s.method === "PUT" && s.path.endsWith("/languages"));
    expect(puts.map((p) => [p.body, p.headers["if-none-match"]])).toEqual([
      [{ offered: ["en", "es"], default: "es" }, "*"],
    ]);
    // Unticking the default moves it to the first one left; none ticked can't be saved.
    await user.click(screen.getByRole("checkbox", { name: /^Spanish/ }));
    await user.click(screen.getByRole("checkbox", { name: /^English/ }));
    expect(screen.getByText("Choose at least one language.")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: /^English/ }));
    await user.click(screen.getByRole("button", { name: "Save languages" }));
    await vi.waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT")).toHaveLength(2);
    });
    puts = sent.filter((s) => s.method === "PUT");
    expect([puts[1]?.body, puts[1]?.headers["if-match"]]).toEqual([
      { offered: ["en"], default: "en" },
      '"v1"',
    ]);
  });

  it("lets a system manager turn Advanced design on only after the warning (T-131f)", async () => {
    const ADVANCED = `/api/sites/${SITE_1}/advanced-design`;
    let state = { enabled: false, version: 0, mayChange: true };
    const sent = server({
      [`GET ${PATH}`]: [200, { access: "open", version: 2, passwordSet: false, effective: "open" }],
      [`GET ${ADVANCED}`]: () => [200, state],
      [`PUT ${ADVANCED}`]: (s) => {
        state = {
          enabled: (s.body as { enabled: boolean }).enabled,
          version: state.version + 1,
          mayChange: true,
        };
        return [200, state];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/settings`);
    const box = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: "Turn on Advanced design for this site",
    });
    await user.click(box);
    expect(screen.getByText(/out of step with the ADA/)).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save Advanced design" });
    // Not before the warning is acknowledged.
    expect(
      save.getAttribute("aria-disabled") ?? String((save as HTMLButtonElement).disabled),
    ).toMatch(/true/);
    await user.click(
      screen.getByRole("checkbox", { name: "I understand, and someone will check every warning" }),
    );
    await user.click(save);
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(
      sent.filter((s) => s.method === "PUT").map((p) => [p.body, p.headers["if-none-match"]]),
    ).toEqual([[{ enabled: true, confirm: true }, "*"]]);
  });

  it("shows a site manager whether Advanced design is on, with nothing to change (T-131f)", async () => {
    server({
      [`GET ${PATH}`]: [200, { access: "open", version: 2, passwordSet: false, effective: "open" }],
      [`GET /api/sites/${SITE_1}/advanced-design`]: [
        200,
        { enabled: true, version: 3, mayChange: false },
      ],
    });
    renderAt(`/sites/${SITE_1}/settings`);
    expect(
      await screen.findByText("On for this site. Only a system manager can turn it off."),
    ).toBeTruthy();
    expect(
      screen.queryByRole("checkbox", { name: "Turn on Advanced design for this site" }),
    ).toBeNull();
  });

  it("hides rights choices the site doesn't use, keeping at least one (T-112)", async () => {
    const RIGHTS = `/api/sites/${SITE_1}/rights-choices`;
    const INC = "http://rightsstatements.org/vocab/InC/1.0/";
    const EU = "http://rightsstatements.org/vocab/InC-OW-EU/1.0/";
    let state = { hidden: [] as string[], version: 0, canChange: true };
    const sent = server({
      [`GET ${PATH}`]: [200, { access: "open", version: 2, passwordSet: false, effective: "open" }],
      [`GET ${RIGHTS}`]: () => [200, state],
      [`PUT ${RIGHTS}`]: (s) => {
        state = {
          hidden: (s.body as { hidden: string[] }).hidden,
          version: state.version + 1,
          canChange: true,
        };
        return [200, state];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/settings`);
    const eu = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: /In Copyright - EU Orphan Work \(InC-OW-EU\)/,
    });
    expect(eu.checked).toBe(true);
    expect(screen.getByText(/Rarely used outside the EU\./)).toBeTruthy();
    await user.click(eu);
    await user.click(screen.getByRole("checkbox", { name: /^In Copyright \(InC\)/ }));
    await user.click(screen.getByRole("button", { name: "Save rights choices" }));
    expect(await screen.findByText(/Saved. Editors see the new list at once./)).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    // In the list's order, from version 0.
    expect(puts.map((p) => [p.body, p.headers["if-none-match"]])).toEqual([
      [{ hidden: [INC, EU] }, "*"],
    ]);
  });

  it("saves rights choices from the version its ticks came from, and shows a newer one (S-1778)", async () => {
    const RIGHTS = `/api/sites/${SITE_1}/rights-choices`;
    const INC = "http://rightsstatements.org/vocab/InC/1.0/";
    const EU = "http://rightsstatements.org/vocab/InC-OW-EU/1.0/";
    const sent = fakeServer({
      [`PUT ${RIGHTS}`]: [412, { error: "version_conflict" }],
    });
    const queries = makeQueryClient();
    const put = (hidden: string[], version: number) =>
      act(async () => {
        queries.setQueryData(rightsChoicesKey(SITE_1), { hidden, version, canChange: true });
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    await put([], 1);
    render(
      <QueryClientProvider client={queries}>
        <RightsChoicesSection siteId={SITE_1} />
      </QueryClientProvider>,
    );
    const box = (name: RegExp) => screen.getByRole<HTMLInputElement>("checkbox", { name });
    // Nothing ticked here yet: someone else's newer choice is shown.
    await put([INC], 2);
    expect(box(/^In Copyright \(InC\)/).checked).toBe(false);
    const user = userEvent.setup();
    await user.click(box(/InC-OW-EU/));
    // Read again while this one is being changed: the save still names version 2.
    await put([], 3);
    await user.click(screen.getByRole("button", { name: "Save rights choices" }));
    const saved = sent.find((s) => s.method === "PUT");
    expect(saved?.body).toEqual({ hidden: [INC, EU] });
    expect(saved?.headers["if-match"]).toContain("2");
  });
});
