// The pass link the admin follows (T-087a, D-166): only the server's
// `/site/editor` on an http(s) origin, nothing else.
import { describe, expect, it } from "vitest";
import { passLink } from "../frame/openPublic";

describe("passLink", () => {
  it("takes the server's pass links", () => {
    expect(passLink("https://archive.example.org/site/editor?pass=a&to=%2F")).toBe(
      "https://archive.example.org/site/editor?pass=a&to=%2F",
    );
    // A site at a path on the admin's host (D-230).
    expect(passLink("https://oculus.example.org/archives/site/editor?pass=a&to=%2Fabout")).toBe(
      "https://oculus.example.org/archives/site/editor?pass=a&to=%2Fabout",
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
      "https://archive.example.org//site/editor",
      "https://archive.example.org/a%2Fb/site/editor",
      "https://archive.example.org/mysite/editor",
    ]) {
      expect(passLink(bad)).toBeUndefined();
    }
  });
});
