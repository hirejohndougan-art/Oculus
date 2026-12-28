// A visitor who leaves just as a file's first bytes are read (review run 7,
// S-1460a): the reply ends as theirs, its stream is closed, and nothing is
// thrown. Thrown there, it stopped the whole server.
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { sendFileStream, type FileStreamEnd } from "./file-replies.js";

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

describe("a file reply whose visitor has gone", () => {
  it.each(["before it was opened", "as its first bytes came"])("ends quietly: %s", async (when) => {
    const source = Readable.from([Buffer.from("invented")]);
    const why = await new Promise<FileStreamEnd>((resolve) => {
      server = createServer((_request, response) => {
        if (when === "before it was opened") response.destroy();
        else source.prependListener("readable", () => response.destroy());
        sendFileStream(
          response,
          "GET",
          { "content-length": "8" },
          {},
          { status: 200, headers: { "content-length": "8" }, body: () => source } as never,
          5_000,
          resolve,
        );
      });
      server.listen(0, "127.0.0.1", () => {
        const { port } = server?.address() as AddressInfo;
        request({ host: "127.0.0.1", port })
          .on("error", () => undefined)
          .end();
      });
    });
    expect(why).toBe("client");
    expect(source.destroyed).toBe(true);
  });
});
