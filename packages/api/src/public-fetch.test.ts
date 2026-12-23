// The fetch that reaches public addresses only (S-443, D-741): private,
// loopback and link-local addresses, written out or by name, plain http and
// other bodies are refused before anything is sent.
import { createServer } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { discoverProvider } from "./openid-connect.js";
import { publicFetch } from "./public-fetch.js";

let connections = 0;
const server = createServer((socket) => {
  connections += 1;
  socket.destroy();
});
let port = 0;
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  port = typeof address === "object" && address !== null ? address.port : 0;
});
afterAll(async () => {
  await new Promise((done) => server.close(done));
});

describe("publicFetch", () => {
  it("refuses private, loopback and link-local addresses, however they are written", async () => {
    const at = String(port);
    for (const url of [
      `https://127.0.0.1:${at}/x`,
      `https://2130706433:${at}/x`,
      `https://0x7f.1:${at}/x`,
      `https://[::1]:${at}/x`,
      `https://[::ffff:127.0.0.1]:${at}/x`,
      `https://localhost:${at}/x`,
      "https://10.0.0.1/x",
      "https://192.168.1.1/x",
      "https://172.16.0.1/x",
      "https://169.254.169.254/latest/meta-data",
      "https://[fe80::1]/x",
      "https://[fd00::1]/x",
      "https://0.0.0.0/x",
    ]) {
      await expect(publicFetch(url), url).rejects.toThrow(/not a public address/);
    }
    expect(connections).toBe(0);
  });

  it("refuses plain http and a body that isn't text", async () => {
    await expect(publicFetch("http://example.org/")).rejects.toThrow(/not https/);
    await expect(
      publicFetch("https://example.org/", { method: "POST", body: new Uint8Array(2) }),
    ).rejects.toThrow(/text body/);
  });

  it("makes an issuer on the server's own network fail as one that can't be reached", async () => {
    expect(await discoverProvider(publicFetch, `https://localhost:${String(port)}`)).toEqual({
      ok: false,
      reason: "discovery_failed",
    });
    expect(connections).toBe(0);
  });
});
