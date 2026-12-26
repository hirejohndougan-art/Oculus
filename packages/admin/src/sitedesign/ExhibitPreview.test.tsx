// @vitest-environment jsdom
// An exhibit's private preview link (T-207l): made, shown once, copied, and
// turned off. What it opens, and to whom, is tested with the public host.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, type Reply } from "../testing.fixtures";
import { ExhibitPreview } from "./ExhibitPreview";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EXHIBIT = "1a2f4c1e-3b5d-4e7f-8a9b-000000000090";
const AT = `/api/sites/${SITE_1}/exhibits/${EXHIBIT}/preview`;
const PATH = `/preview/${"Ab1-".repeat(10)}xyz`;

function serve(options: { readonly origin?: string; readonly refused?: boolean } = {}) {
  let open: object | null = null;
  let made = 0;
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
          ...(options.origin === undefined ? {} : { publicOrigin: options.origin }),
        },
      ]),
    ],
    [`GET ${AT}`]: (): Reply => [200, { preview: open }],
    [`POST ${AT}`]: (): Reply => {
      if (options.refused === true) {
        return [
          422,
          {
            error: "invalid",
            issues: [{ path: ["exhibitId"], code: "nothing_to_show", message: "Not ready." }],
          },
        ];
      }
      made += 1;
      open = {
        id: `link-${String(made)}`,
        by: "Invented Manager",
        madeAt: "2026-12-26T12:00:00.000Z",
        endsAt: "2027-01-09T12:00:00.000Z",
      };
      return [201, { preview: open, path: PATH }];
    },
    [`DELETE ${AT}`]: (): Reply => {
      open = null;
      return [200, { preview: null }];
    },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExhibitPreview siteId={SITE_1} exhibitId={EXHIBIT} />
    </QueryClientProvider>,
  );
  return sent;
}
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

describe("an exhibit's private preview link", () => {
  it("is made for some days, shown to copy, and turned off", async () => {
    const user = userEvent.setup();
    const sent = serve({ origin: "https://archives.example.org" });
    await screen.findByText("There is no link now.");
    await user.click(screen.getByRole("button", { name: /A new link works for/ }));
    await user.click(await screen.findByRole("option", { name: "14 days" }));
    await user.click(screen.getByRole("button", { name: "Make the link" }));
    const link = await screen.findByRole("link");
    expect(link.getAttribute("href")).toBe(`https://archives.example.org${PATH}`);
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({ days: 14 });
    expect(
      screen.getByText(/made by Invented Manager .* works until January 9, 2027/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Copy the link" }));
    expect(await navigator.clipboard.readText()).toBe(`https://archives.example.org${PATH}`);
    await screen.findByText(/Copied\./);
    await press("Turn it off");
    await screen.findByText("There is no link now.");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says why one can't be made", async () => {
    serve({ origin: "https://archives.example.org", refused: true });
    await screen.findByText("There is no link now.");
    await press("Make the link");
    await screen.findByText(/Not ready\./);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("offers none on a site with no public address", async () => {
    serve();
    await screen.findByText(/no public address yet/);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
