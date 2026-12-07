// One-request mode reads EAD files on the calling thread (S-174, D-272): the
// switch is turned on by every request, before anything else can fail.
import { describe, expect, it } from "vitest";
import { eadOnCallingThread, eadReadsOnCallingThread } from "@oculus/service";
import { answerCgiRequest } from "./cgi.js";

describe("cgi.ts and EAD files (S-174)", () => {
  it("turns on reading on the calling thread for every request", async () => {
    eadOnCallingThread(false);
    const answer = await answerCgiRequest(
      { method: "GET", url: "/", headers: {}, body: "", remoteAddress: "127.0.0.1", https: true },
      {},
      () => undefined,
    );
    // No database set: refused, but only after the switch.
    expect(answer.status).toBe(503);
    expect(eadReadsOnCallingThread()).toBe(true);
    eadOnCallingThread(false);
  });
});
