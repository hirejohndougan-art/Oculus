// @vitest-environment jsdom
// What saves by itself (S-2950): once someone rests, one at a time, never
// again what was refused, and nothing lost on the way out.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { REST_MS, useSavesItself } from "./useSavesItself";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const started = (save: (value: string) => Promise<void>) =>
  renderHook(({ value, ready }) => useSavesItself(value, save, ready), {
    initialProps: { value: "a", ready: true },
  });

it("saves once, a moment after the last change, and says when", async () => {
  const save = vi.fn(() => Promise.resolve());
  const { rerender, result } = started(save);
  await wait(REST_MS * 2);
  expect(save).not.toHaveBeenCalled();
  rerender({ value: "ab", ready: true });
  await wait(REST_MS / 2);
  rerender({ value: "abc", ready: true });
  await wait(REST_MS - 1);
  expect([save.mock.calls.length, result.current.waiting]).toEqual([0, true]);
  await wait(1);
  expect(save.mock.calls).toEqual([["abc"]]);
  expect(result.current).toMatchObject({ waiting: false, saving: false, error: null });
  expect(result.current.savedAt).toBeDefined();
});

it("sends what was typed while one was on its way after it, not over it", async () => {
  const done: (() => void)[] = [];
  const save = vi.fn(() => new Promise<void>((resolve) => done.push(resolve)));
  const { rerender } = started(save);
  rerender({ value: "ab", ready: true });
  await wait(REST_MS);
  rerender({ value: "abc", ready: true });
  await wait(REST_MS * 2);
  expect(save).toHaveBeenCalledTimes(1);
  done[0]?.();
  await wait(REST_MS);
  expect(save.mock.calls).toEqual([["ab"], ["abc"]]);
});

it("doesn't try what was refused again until it changes, nor on the way out", async () => {
  const save = vi.fn(() => Promise.reject(new Error("no")));
  const { rerender, result, unmount } = started(save);
  rerender({ value: "ab", ready: true });
  await wait(REST_MS * 5);
  expect(save).toHaveBeenCalledTimes(1);
  expect(result.current.error).toBeInstanceOf(Error);
  rerender({ value: "abc", ready: true });
  await wait(REST_MS * 5);
  expect(save).toHaveBeenCalledTimes(2);
  unmount();
  await wait(REST_MS);
  expect(save).toHaveBeenCalledTimes(2);
});

it("saves what was typed during a save when the screen is left before that save ends", async () => {
  const done: (() => void)[] = [];
  const save = vi.fn(() => new Promise<void>((resolve) => done.push(resolve)));
  const { rerender, unmount } = started(save);
  rerender({ value: "ab", ready: true });
  await wait(REST_MS);
  rerender({ value: "abc", ready: true });
  unmount();
  done[0]?.();
  await wait(0);
  expect(save.mock.calls).toEqual([["ab"], ["abc"]]);
});

it("sends nothing twice when the screen is left during a save, nor what that save was refused", async () => {
  for (const ends of ["kept", "refused"]) {
    const done: ((how: string) => void)[] = [];
    const save = vi.fn(
      () =>
        new Promise<void>((resolve, reject) =>
          done.push((how) => {
            if (how === "kept") resolve();
            else reject(new Error("no"));
          }),
        ),
    );
    const { rerender, unmount } = started(save);
    rerender({ value: "ab", ready: true });
    await wait(REST_MS);
    unmount();
    done[0]?.(ends);
    await wait(REST_MS);
    expect(save.mock.calls).toEqual([["ab"]]);
  }
});

it("waits while something it needs is empty, and saves what is left on the way out", async () => {
  const save = vi.fn(() => Promise.resolve());
  const { rerender, unmount } = started(save);
  rerender({ value: "", ready: false });
  await wait(REST_MS * 3);
  expect(save).not.toHaveBeenCalled();
  rerender({ value: "b", ready: true });
  unmount();
  expect(save.mock.calls).toEqual([["b"]]);
});
