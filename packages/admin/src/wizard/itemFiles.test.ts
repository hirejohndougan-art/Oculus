// @vitest-environment jsdom
// A file added to an item the wizard just saved (S-471): an empty one is
// refused before its scan record is made, so none is left without a file.
import { afterEach, expect, it, vi } from "vitest";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { addFileToItem } from "./itemFiles";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("makes no scan record for an empty file (S-1733)", async () => {
  const sent = fakeServer({
    "POST /api/records": [201, { record: { id: "44444444-4444-4444-8444-444444444444" } }],
  });
  const item = "33333333-3333-4333-8333-333333333333";
  await expect(addFileToItem(SITE_1, item, new File([], "empty.jpg"), "t-scan")).rejects.toThrow();
  expect(sent).toEqual([]);
});
