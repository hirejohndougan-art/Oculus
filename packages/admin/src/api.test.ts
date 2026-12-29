// @vitest-environment jsdom
// The fetch wrapper (D-073): CSRF on changes only, If-Match and the working
// site, errors as ApiError, the CSRF token picked up from replies.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  api,
  currentCsrfToken,
  onRefusal,
  onSessionUse,
  problemText,
  setCsrfToken,
  uploadFile,
  waitText,
} from "./api";
import { fakeServer } from "./testing.fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api()", () => {
  it("sends the CSRF token on changes, never on reads, with If-Match and the site", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, { csrfToken: "a".repeat(43) }],
      "PUT /api/records/x": [200, { ok: true }],
    });
    await api("/api/me");
    expect(sent[0]?.headers["x-oculus-csrf"]).toBeUndefined();
    expect(currentCsrfToken()).toBe("a".repeat(43));
    await api("/api/records/x", { method: "PUT", body: {}, ifMatch: 3, site: "s1" });
    expect(sent[1]?.headers).toMatchObject({
      "x-oculus-csrf": "a".repeat(43),
      "if-match": '"v3"',
      "x-oculus-site": "s1",
      "content-type": "application/json",
    });
  });

  it("takes a new token from a reply's session, and forgets it on request", async () => {
    fakeServer({ "POST /api/organization": [200, { session: { csrfToken: "b".repeat(43) } }] });
    await api("/api/organization", { body: {} });
    expect(currentCsrfToken()).toBe("b".repeat(43));
    setCsrfToken(null);
    expect(currentCsrfToken()).toBeUndefined();
  });

  it("turns an error reply into an ApiError with its code and body", async () => {
    fakeServer({ "POST /api/sign-in": [429, { error: "throttled", retryAfterSeconds: 30 }] });
    const error = await api("/api/sign-in", { body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, code: "throttled" });
    expect(problemText(error)).toBe("Too many tries. Wait 30 seconds and try again.");
  });

  it("refuses paths outside /api/ and reports a network failure", async () => {
    await expect(api("https://example.org/api/x")).rejects.toThrow(/\/api\//);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("offline"))),
    );
    await expect(api("/api/me")).rejects.toMatchObject({ code: "network_error" });
  });

  it("never takes a page that isn't Oculus's for an answer (S-2010)", async () => {
    // A web host's own "checking your browser" page answers a save with 200 or 202 and HTML.
    for (const status of [200, 202]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(new Response("<html>One moment…</html>", { status }))),
      );
      const uses = vi.fn();
      const stop = onSessionUse(uses);
      await expect(api("/api/records/x", { method: "PUT", body: {} })).rejects.toMatchObject({
        status,
        code: "unexpected_reply",
      });
      expect(uses).not.toHaveBeenCalled();
      stop();
    }
    // No body at all is still an answer.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))),
    );
    await expect(api("/api/records/x", { method: "DELETE" })).resolves.toBeNull();
  });

  it("says Oculus couldn't be reached when the connection drops part way through the answer (S-2010)", async () => {
    const broken = new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new TypeError("terminated"));
        },
      }),
      { status: 200 },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(broken)),
    );
    const error = await api("/api/me").catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, code: "network_error" });
  });

  it("words waits plainly", () => {
    expect(waitText(5)).toBe("5 seconds");
    expect(waitText(61)).toBe("about 2 minutes");
    expect(waitText(60)).toBe("about a minute");
  });
});

describe("uploadFile() (S-2010)", () => {
  /** An XMLHttpRequest that answers the next upload with `status` and `text`. */
  function answering(status: number, text: string) {
    class FakeXhr {
      status = status;
      responseText = text;
      upload: Record<string, unknown> = {};
      onload?: () => void;
      open() {
        return undefined;
      }
      setRequestHeader() {
        return undefined;
      }
      send() {
        this.onload?.();
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
  }
  const file = new File(["x"], "invented.txt", { type: "text/plain" });

  it("counts as a use of the session, and tells of a refusal, as any other request", async () => {
    const uses = vi.fn();
    const refusals = vi.fn();
    const stops = [onSessionUse(uses), onRefusal(refusals)];
    answering(201, '{"id":"a"}');
    await expect(uploadFile("/api/files", file, {})).resolves.toEqual({ id: "a" });
    expect(uses).toHaveBeenCalledTimes(1);
    expect(refusals).not.toHaveBeenCalled();
    // A site locked a moment ago answers like one that isn't there: the frame asks about locks.
    answering(404, '{"error":"not_found"}');
    await expect(uploadFile("/api/files", file, {})).rejects.toMatchObject({ code: "not_found" });
    expect(uses).toHaveBeenCalledTimes(2);
    expect(refusals).toHaveBeenCalledWith(expect.objectContaining({ status: 404 }), "/api/files");
    answering(401, '{"error":"unauthenticated"}');
    await expect(uploadFile("/api/files", file, {})).rejects.toBeInstanceOf(ApiError);
    expect(uses).toHaveBeenCalledTimes(2);
    for (const stop of stops) stop();
  });

  it("never takes a page that isn't Oculus's for a finished upload", async () => {
    answering(202, "<html>One moment…</html>");
    await expect(uploadFile("/api/files", file, {})).rejects.toMatchObject({
      status: 202,
      code: "unexpected_reply",
    });
  });
});
