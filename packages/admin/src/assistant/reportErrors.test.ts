// @vitest-environment jsdom
// What the admin reports of its own errors (T-107d), and what it leaves out.
import { afterEach, expect, it, vi } from "vitest";

const api = vi.fn<(path: string, init: { body: unknown }) => Promise<unknown>>(() =>
  Promise.resolve({}),
);
vi.mock("../api", () => ({ api }));
const { watchErrors } = await import("./reportErrors");

afterEach(() => {
  api.mockClear();
});

it("reports an error, but not the browser's note about measuring again (S-3373)", () => {
  watchErrors();
  window.dispatchEvent(
    new ErrorEvent("error", {
      message: "ResizeObserver loop completed with undelivered notifications.",
    }),
  );
  expect(api).not.toHaveBeenCalled();
  window.dispatchEvent(new ErrorEvent("error", { message: "x", error: new TypeError("x") }));
  expect(api).toHaveBeenCalledTimes(1);
  expect(api.mock.calls[0]?.[1].body).toMatchObject({ kind: "js_error", name: "TypeError" });
});
