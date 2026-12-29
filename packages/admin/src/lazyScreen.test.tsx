// @vitest-environment jsdom
// A screen fetched when it is first shown (S-552): what is on the page while
// it is fetched, a second try, and what is said when it can't be.
import { cleanup, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { lazyPart, lazyScreen, page } from "./lazyScreen";

function Donor(props: { readonly name: string }) {
  return <h1>Donor {props.name}</h1>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("isn't fetched until it is shown, says it is loading, then draws with its props", async () => {
  let arrive: (c: typeof Donor) => void = () => undefined;
  const load = vi.fn(
    () =>
      new Promise<typeof Donor>((resolve) => {
        arrive = resolve;
      }),
  );
  const Screen = lazyScreen(load);
  expect(load).not.toHaveBeenCalled();
  const view = render(<Screen name="Ames" />);
  expect(screen.getByRole("status").textContent).toBe("Loading…");
  arrive(Donor);
  expect(await screen.findByRole("heading", { name: "Donor Ames" })).toBeDefined();
  // Shown again, it is there at once.
  view.unmount();
  render(<Screen name="Bell" />);
  expect(screen.getByRole("heading", { name: "Donor Bell" })).toBeDefined();
  expect(load).toHaveBeenCalledTimes(1);
});

it("asks once more when the first try fails", async () => {
  const load = vi
    .fn<() => Promise<typeof Donor>>()
    .mockRejectedValueOnce(new Error("dropped"))
    .mockResolvedValue(Donor);
  const Screen = lazyScreen(load);
  render(<Screen name="Ames" />);
  expect(await screen.findByRole("heading", { name: "Donor Ames" })).toBeDefined();
  expect(load).toHaveBeenCalledTimes(2);
});

it("says so when it can't be fetched, and offers to load again, the rest of the page kept", async () => {
  const reload = vi.spyOn(page, "reload").mockImplementation(() => undefined);
  const Screen = lazyScreen<{ readonly name: string }>(() => Promise.reject(new Error("gone")));
  render(
    <>
      <nav>Menu</nav>
      <Screen name="Ames" />
    </>,
  );
  expect((await screen.findByRole("alert")).textContent).toContain(
    "This page could not be loaded.",
  );
  expect(screen.getByText("Menu")).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Load again" }));
  expect(reload).toHaveBeenCalledTimes(1);
});

it("a part of a screen that can't be fetched says so in its own place, and what was typed stays (S-2011)", async () => {
  vi.spyOn(page, "reload").mockImplementation(() => undefined);
  const Panel = lazyPart<typeof Donor>(() => Promise.reject(new Error("gone")));
  render(
    <>
      <input aria-label="Note" />
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Panel name="Ames" />
      </Suspense>
    </>,
  );
  await userEvent.type(screen.getByLabelText("Note"), "Tin, dented.");
  expect((await screen.findByRole("alert")).textContent).toContain("could not be loaded");
  expect(screen.getByLabelText<HTMLInputElement>("Note").value).toBe("Tin, dented.");
});

it("a part asks once more too, then draws with its props (S-2011)", async () => {
  const load = vi
    .fn<() => Promise<{ default: typeof Donor }>>()
    .mockRejectedValueOnce(new Error("dropped"))
    .mockResolvedValue({ default: Donor });
  const Panel = lazyPart(load);
  render(
    <Suspense fallback={null}>
      <Panel name="Bell" />
    </Suspense>,
  );
  expect(await screen.findByRole("heading", { name: "Donor Bell" })).toBeDefined();
  expect(load).toHaveBeenCalledTimes(2);
});
