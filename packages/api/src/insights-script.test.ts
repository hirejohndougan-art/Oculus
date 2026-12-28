// What the public pages' analytics script tells Google (S-1573): the page's
// address and the one before it, never the words of a search in either. Run
// in a stand-in for a browser; every address is invented.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { INSIGHTS_SCRIPT } from "./insights-script.js";

/** Runs the script on a page and gives what it told Google's. */
function told(page: string, referrer: string): Record<string, unknown>[] {
  const at = new URL(page);
  const data: Record<string, string> = { google: "G-INVENTED1", choice: "all", page: at.pathname };
  const window: Record<string, unknown> = {
    navigator: {},
    location: at,
    innerWidth: 1280,
    addEventListener: () => undefined,
  };
  window.top = window;
  window.self = window;
  const document = {
    referrer,
    currentScript: {
      src: `${at.origin}/site/insights.js?v=1`,
      getAttribute: (name: string) => data[name.replace("data-", "")] ?? null,
    },
    getElementById: () => null,
    addEventListener: () => undefined,
    createElement: () => ({}),
    head: { appendChild: () => undefined },
  };
  runInNewContext(INSIGHTS_SCRIPT, { window, document, URL, URLSearchParams });
  const layer = window.dataLayer as ArrayLike<unknown>[];
  return layer.filter((e) => e[0] === "config").map((e) => ({ ...(e[2] as object) }));
}

describe("what Google Analytics is told", () => {
  it("is the page and the one before it without what was searched for", () => {
    expect(
      told(
        "https://archive.example.org/records/1?q=my+surname&utm_source=news",
        "https://archive.example.org/search?q=my+surname",
      ),
    ).toEqual([
      {
        page_location: "https://archive.example.org/records/1?utm_source=news",
        page_referrer: "https://archive.example.org/search",
      },
    ]);
  });

  it("leaves the page before out when there is none", () => {
    expect(told("https://archive.example.org/about", "")).toEqual([
      { page_location: "https://archive.example.org/about" },
    ]);
  });
});
