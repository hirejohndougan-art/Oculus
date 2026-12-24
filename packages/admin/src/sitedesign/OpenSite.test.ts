// The pass link the admin follows (T-087a, D-166): only the server's
// `/site/editor` on an http(s) origin, nothing else.
import { describe, expect, it } from "vitest";
import { passLink } from "../frame/openPublic";

describe("passLink", () => {
  it("takes the server's pass links", () => {
    expect(passLink("https://archive.example.org/site/editor?pass=a&to=%2F")).toBe(
      "https://archive.example.org/site/editor?pass=a&to=%2F",
    );
    expect(passLink("http://127.0.0.1/site/editor?pass=a")).toBe(
      "http://127.0.0.1/site/editor?pass=a",
    );
  });

  it("refuses anything else", () => {
    for (const bad of [
      undefined,
      42,
      "",
      "javascript:alert(1)",
      "data:text/html,x",
      "/site/editor?pass=a",
      "https://user:pw@archive.example.org/site/editor",
      "https://archive.example.org/other",
      "https://archive.example.org/site/editor/x",
    ]) {
      expect(passLink(bad)).toBeUndefined();
    }
  });
});
