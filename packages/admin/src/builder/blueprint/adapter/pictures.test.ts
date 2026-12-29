/** @vitest-environment jsdom */
import { expect, it } from "vitest";
import { fakeServer, type Reply } from "../../../testing.fixtures";
import { Pictures } from "./pictures";

const files: Reply = [200, { files: [{ id: "f", mediaType: "image/jpeg" }] }];
const picture = { recordId: "r" };

it("a record's picture is asked for again after a server too busy to say, and never after an answer (F41)", async () => {
  const replies: Reply[] = [[503, { error: "busy" }], files];
  const sent = fakeServer({
    "GET /api/records/r/files": () => replies.shift() ?? files,
    "GET /api/records/gone/files": [404, { error: "unknown_record" }],
  });
  const pictures = new Pictures("s");
  await pictures.know([picture]);
  expect(pictures.url(picture)).toBe("");
  await pictures.know([picture]);
  expect(pictures.url(picture)).toBe("/api/records/r/files/f/thumbnail?size=medium");
  await pictures.know([picture]);
  expect(sent).toHaveLength(2);
  // One that is gone has no picture, and isn't asked about twice.
  await pictures.know([{ recordId: "gone" }]);
  await pictures.know([{ recordId: "gone" }]);
  expect(sent).toHaveLength(3);
});
