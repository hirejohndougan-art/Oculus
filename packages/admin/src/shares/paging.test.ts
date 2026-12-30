// @vitest-environment jsdom
// "Show more" under a list of shares goes on working after the list was
// fetched again (S-1964): the older pages it dropped kept every later one out.
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useMorePages, type PageOf } from "./paging";

interface Row {
  readonly id: string;
}
const page = (ids: string[], next: string | null): PageOf<Row> => ({
  shares: ids.map((id) => ({ id })),
  next,
});

it("shows the next page after the first was fetched again", async () => {
  const { result, rerender } = renderHook(
    (p: { first: PageOf<Row>; at: number }) =>
      useMorePages(p.first, p.at, () => Promise.resolve(page(["c"], null))),
    { initialProps: { first: page(["a", "b"], "b"), at: 1 } },
  );
  await act(() => result.current.loadMore());
  expect(result.current.rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  rerender({ first: page(["b"], "b"), at: 2 });
  expect(result.current.rows.map((r) => r.id)).toEqual(["b"]);
  await act(() => result.current.loadMore());
  expect(result.current.rows.map((r) => r.id)).toEqual(["b", "c"]);
  expect(result.current.next).toBeNull();
});
