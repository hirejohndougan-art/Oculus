// @vitest-environment jsdom
// Publishing on a set date (T-207m) as its screen shows it: on the
// organization's own clocks, whatever this browser's are; its warnings, a
// draft changed since, and a date that couldn't be kept. What publishes, and
// for whom, is tested with the API.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, type Reply } from "../testing.fixtures";
import { PublishDate } from "./PublishDate";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EXHIBIT = "1a2f4c1e-3b5d-4e7f-8a9b-000000000090";
const AT = `/api/sites/${SITE_1}/exhibits/${EXHIBIT}/publish-date`;
const CLOCK = { timeZone: "Pacific/Auckland", now: "2026-12-26T23:30" };
const waiting = (local: string, more: object = {}) => ({
  ...CLOCK,
  date: { state: "waiting", local, by: "Invented Manager", changedSince: false, ...more },
});

function show(first: object, set: (body: { at: string; confirm?: unknown }) => Reply, on = true) {
  let now = first;
  const sent = fakeServer({
    [`GET ${AT}`]: (): Reply => [200, now],
    [`PUT ${AT}`]: (request): Reply => {
      const reply = set(request.body as { at: string });
      if (reply[0] === 200) now = reply[1] as object;
      return reply;
    },
    [`DELETE ${AT}`]: (): Reply => {
      now = { ...CLOCK, date: null };
      return [200, now];
    },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PublishDate siteId={SITE_1} exhibitId={EXHIBIT} tag="d-exhibit.7" waits={on} />
    </QueryClientProvider>,
  );
  return sent;
}
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const field = () => screen.getByLabelText<HTMLInputElement>("Publish on");

describe("publishing on a set date", () => {
  it("starts at nine the next morning there, and says when, on whose clocks", async () => {
    const sent = show({ ...CLOCK, date: null }, ({ at }) => [200, waiting(at)]);
    await userEvent.click(await screen.findByRole("button", { name: "Publish on a set date" }));
    expect(field().value).toBe("2026-12-27T09:00");
    expect(screen.getByText(/clocks \(Pacific\/Auckland\)/)).toBeTruthy();
    await press("Set the date");
    await screen.findByText(
      /by itself on December 27, 2026 at 9:00\sAM \(Pacific\/Auckland\)\. Set by Invented Manager/,
    );
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ at: "2026-12-27T09:00" });
    await press("Take the date away");
    await screen.findByText("The date was taken away. Nothing is published by itself.");
  });

  it("shows the accessibility check's warnings, and sends which were accepted", async () => {
    const sent = show({ ...CLOCK, date: null }, ({ at, confirm }) =>
      confirm === undefined
        ? [
            409,
            {
              error: "confirmation_required",
              issues: [
                {
                  path: ["confirm", "link_text_vague", "pages/1"],
                  code: "needs_confirmation",
                  message: "“Click here” says little.",
                },
              ],
            },
          ]
        : [200, waiting(at)],
    );
    await userEvent.click(await screen.findByRole("button", { name: "Publish on a set date" }));
    await press("Set the date");
    await screen.findByText(/says little/);
    await press("Set the date anyway");
    await screen.findByText(/It will be published by itself/);
    expect(sent.filter((s) => s.method === "PUT")[1]?.body).toEqual({
      at: "2026-12-27T09:00",
      confirm: [{ code: "link_text_vague", key: "pages/1" }],
    });
  });

  it("says a draft changed since won't be published, and keeps the date with the changes", async () => {
    const sent = show(waiting("2027-01-05T09:00", { changedSince: true }), ({ at }) => [
      200,
      waiting(at),
    ]);
    await screen.findByText(/changed after the date was set .* won't be published then/);
    await press("Keep the date with the changes");
    await screen.findByText(/It will be published by itself on January 5, 2027/);
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ at: "2027-01-05T09:00" });
  });

  it("says why a date wasn't kept, and offers another", async () => {
    show(
      waiting("2026-12-25T09:00", { state: "failed", reason: "The menu links to a draft." }),
      () => [
        422,
        {
          error: "invalid",
          issues: [{ path: ["at"], code: "invalid_publish_time", message: "Choose a later time." }],
        },
      ],
    );
    await screen.findByText(/wasn't published on December 25, 2026.*The menu links to a draft\./);
    await press("Change the date");
    expect(field().value).toBe("2026-12-27T09:00");
    await press("Set the date");
    await screen.findByText(/Choose a later time\./);
    await press("Cancel");
    expect(screen.queryByLabelText("Publish on")).toBeNull();
  });

  it("is there only while something waits to be published", () => {
    const sent = show({ ...CLOCK, date: null }, () => [500, {}], false);
    expect(screen.queryByRole("button")).toBeNull();
    expect(sent).toEqual([]);
  });
});
