// @vitest-environment jsdom
// What a design form's save starts from (S-1459a).
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { draftStartOf, useDraftStart } from "./draftStart";

type Draft = { readonly version: number; readonly basedOn: number } | null;

const opened = (draft: Draft, live: number | undefined) =>
  renderHook(
    (now: { draft: Draft; live: number | undefined }) => useDraftStart(now.draft, now.live),
    {
      initialProps: { draft, live },
    },
  );

describe("what a design form's save starts from", () => {
  it("stays what the form was opened with, whatever is read again behind it", () => {
    const first = opened(null, 3);
    first.rerender({ draft: null, live: 4 });
    expect(first.result.current.start).toEqual({ live: 3 });
    first.rerender({ draft: { version: 8, basedOn: 4 }, live: 4 });
    expect(first.result.current.start).toEqual({ live: 3 });
    const second = opened({ version: 5, basedOn: 3 }, undefined);
    second.rerender({ draft: { version: 6, basedOn: 3 }, live: 3 });
    expect(second.result.current.start).toEqual({ draft: 5 });
  });

  it("goes on from the form's own save, and from its publish", () => {
    const { result, rerender } = opened(null, 3);
    act(() => {
      result.current.saved({ version: 5, basedOn: 3 });
    });
    rerender({ draft: { version: 5, basedOn: 3 }, live: 3 });
    expect(result.current.start).toEqual({ draft: 5 });
    rerender({ draft: null, live: 4 });
    expect(result.current.start).toEqual({ live: 4 });
  });

  it("is what was read last for a form that sends only that", () => {
    expect(draftStartOf({ version: 5 }, 3)).toEqual({ draft: 5 });
    expect(draftStartOf(null, 3)).toEqual({ live: 3 });
    expect(draftStartOf(null, undefined)).toEqual({ live: undefined });
  });
});
