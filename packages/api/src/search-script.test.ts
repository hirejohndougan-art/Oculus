// @vitest-environment jsdom
/// <reference lib="dom" />
// The item page's part of /site/search.js (S-204, S-625): its tabs switch
// without a reload, and each citation's Copy button copies its words, with
// its italics (and no other markup) for a word processor.
import { runInThisContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LISTS_SCRIPT, RANDOM_SCRIPT, SEARCH_SCRIPT, YEAR_MAP_SCRIPT } from "./search-script.js";

function load(body: string): void {
  document.body.innerHTML = body;
  runInThisContext(SEARCH_SCRIPT);
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const CITED = `<p id="citation-apa">Ng, A. <i>An invented &lt;b&gt; depot</i>. Read
  <span data-accessed="apa">January 1, 2001</span>, <span data-accessed="mla">1 Jan. 2001</span></p>
  <p data-copy="citation-apa" data-w-copy="Copiar APA" data-w-copied="Copiada." data-w-select="Seleccione."></p>`;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "clipboard");
  document.body.innerHTML = "";
});

const clipboard = (value: object) =>
  Object.defineProperty(navigator, "clipboard", { value, configurable: true });

describe("the item page's folds and citations (S-204, S-625)", () => {
  it("keeps the fold opened last in the address, and takes a shut one out", () => {
    history.replaceState(null, "", "/records/1?q=depot");
    load(
      ["about", "rights"]
        .map(
          (n) =>
            `<details class="item-fold" id="item-panel-${n}" data-panel="${n}"><summary>${n}</summary></details>`,
        )
        .join(""),
    );
    const summary = document.querySelector<HTMLElement>("#item-panel-rights summary");
    summary?.click();
    expect(`${location.pathname}${location.search}${location.hash}`).toBe(
      "/records/1?q=depot&tab=rights#item-panel-rights",
    );
    const fold = document.querySelector("details#item-panel-rights");
    if (fold instanceof HTMLDetailsElement) fold.open = true;
    summary?.click();
    expect(`${location.search}${location.hash}`).toBe("?q=depot");
  });

  it("opens the citations in place for Cite this, but leaves a new tab to the browser", () => {
    history.replaceState(null, "", "/records/1");
    load(
      `<a href="/records/1?tab=citations#item-panel-citations" data-fold="citations">Cite this</a>
       <details class="item-fold" id="item-panel-citations" data-panel="citations"><summary>Citations</summary></details>`,
    );
    const fold = document.querySelector("details");
    const press = (init: MouseEventInit) =>
      document
        .querySelector("a")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
    // Stopped by nobody: the browser follows it.
    document.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
      },
      { once: true },
    );
    press({ ctrlKey: true });
    expect(fold?.open).toBe(false);
    press({});
    expect(fold?.open).toBe(true);
    expect(document.activeElement?.tagName).toBe("SUMMARY");
    expect(location.search).toBe("?tab=citations");
  });

  it("sets the visitor's own day, as each style writes it", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 8, 5, 12) });
    clipboard({ writeText: vi.fn() });
    load(CITED);
    expect(document.querySelector('[data-accessed="apa"]')?.textContent).toBe("September 5, 2026");
    expect(document.querySelector('[data-accessed="mla"]')?.textContent).toBe("5 Sept. 2026");
  });

  it("copies plain words and the same with its italics, and says so in the page's language", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 8, 5, 12) });
    const parts: Record<string, Blob>[] = [];
    vi.stubGlobal("ClipboardItem", function (data: Record<string, Blob>) {
      parts.push(data);
    });
    const blobs: string[] = [];
    vi.stubGlobal("Blob", function (data: string[]) {
      blobs.push(data.join(""));
    });
    clipboard({ write: vi.fn(() => Promise.resolve()), writeText: vi.fn() });
    load(CITED);
    const button = document.querySelector<HTMLButtonElement>("[data-copy] button");
    expect(button?.textContent).toBe("Copiar APA");
    button?.click();
    await settled();
    expect(Object.keys(parts[0] ?? {})).toEqual(["text/plain", "text/html"]);
    expect(blobs).toEqual([
      "Ng, A. An invented <b> depot. Read September 5, 2026, 5 Sept. 2026",
      "<p>Ng, A. <i>An invented &lt;b&gt; depot</i>. Read September 5, 2026, 5 Sept. 2026</p>",
    ]);
    expect(document.querySelector('[role="status"]')?.textContent).toBe(" Copiada.");
  });

  it("copies plain words where that is all the browser takes, and asks to select when it can't", async () => {
    const writeText = vi.fn(() => Promise.reject(new Error("no")));
    clipboard({ writeText });
    load(CITED);
    document.querySelector<HTMLButtonElement>("[data-copy] button")?.click();
    await settled();
    expect(writeText).toHaveBeenCalledWith(
      expect.stringMatching(/^Ng, A\. An invented <b> depot\./),
    );
    expect(document.querySelector('[role="status"]')?.textContent).toBe(" Seleccione.");
  });
});

describe("a random block's script (S-1004)", () => {
  it("shows as many records as before, others at each visit, none twice", () => {
    const cards = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, n) => `<li>${String(from + n)}</li>`).join("");
    const seen = new Set<string>();
    for (let visit = 0; visit < 60; visit++) {
      document.body.innerHTML = `<ul>${cards(0, 4)}</ul><template data-random-more><ul>${cards(4, 40)}</ul></template>`;
      runInThisContext(RANDOM_SCRIPT);
      // A second block's own script finds this one done.
      const now = [...document.querySelectorAll("body > ul > li")].map((li) => li.textContent);
      runInThisContext(RANDOM_SCRIPT);
      expect([...document.querySelectorAll("body > ul > li")].map((li) => li.textContent)).toEqual(
        now,
      );
      expect(new Set(now).size).toBe(4);
      for (const card of now) seen.add(card);
    }
    expect(seen.size).toBeGreaterThan(30);
  });
});

describe("a long list's box and its plain list (S-2490)", () => {
  it("leaves the cards with every word typed, says how many, and switches to a list", () => {
    document.body.innerHTML = `<div data-list-tools data-shown="{n} de {total}" hidden>
        <input type="search" />
        <button data-view="cards" aria-pressed="true"></button><button data-view="list" aria-pressed="false"></button>
        <p aria-live="polite"></p>
      </div>
      <ul><li>Railroad papers</li><li>José's railroad album</li><li>Church records</li></ul>`;
    runInThisContext(LISTS_SCRIPT);
    const tools = document.querySelector<HTMLElement>("[data-list-tools]");
    const box = document.querySelector("input");
    if (box === null) throw new Error("no box to narrow with");
    const shown = () =>
      [...document.querySelectorAll("li")].filter((li) => !li.hidden).map((li) => li.textContent);
    expect(tools?.hidden).toBe(false);
    const type = (words: string) => {
      box.value = words;
      box.dispatchEvent(new Event("input"));
    };
    type("RAIL jose");
    expect(shown()).toEqual(["José's railroad album"]);
    expect(document.querySelector("[aria-live]")?.textContent).toBe("1 de 3");
    type("  ");
    expect(shown()).toHaveLength(3);
    expect(document.querySelector("[aria-live]")?.textContent).toBe("");
    const [cards, list] = document.querySelectorAll("button");
    list?.click();
    expect(document.querySelector("ul")?.className).toBe("as-list");
    expect([cards, list].map((b) => b?.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    cards?.click();
    expect(document.querySelector("ul")?.className).toBe("");
  });
});

describe("the advanced search's lists (S-1586)", () => {
  it("are asked for again when the server was too busy the first time", () => {
    const asked: { onload?: () => void; status: number; responseText: string }[] = [];
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        status = 0;
        responseText = "";
        onload?: () => void;
        open(): void {
          asked.push(this);
        }
        setRequestHeader(): void {
          return undefined;
        }
        send(): void {
          return undefined;
        }
      },
    );
    load(
      `<details class="advanced-search" open><summary>More</summary>
       <form data-choices="/search/choices"><select data-facet="types"><option value="">Any</option></select></form></details>`,
    );
    const answer = (status: number, text: string) => {
      const x = asked.at(-1);
      if (x === undefined) throw new Error("nothing asked");
      x.status = status;
      x.responseText = text;
      x.onload?.();
    };
    const panel = document.querySelector("details");
    const list = document.querySelector("select");
    expect(asked.length).toBe(1);
    answer(503, "");
    panel?.dispatchEvent(new Event("toggle"));
    expect(asked.length).toBe(2);
    answer(200, JSON.stringify({ choices: [{ value: "Text", label: "Text" }] }));
    expect(list?.options.length).toBe(2);
    panel?.dispatchEvent(new Event("toggle"));
    expect(asked.length).toBe(2);
  });
});

describe("the map by year (S-3210, S-3630)", () => {
  const page = (year: string) => `<section>
    <form action="${location.origin}/places" data-year-map>
      <input type="number" name="year" min="1880" max="2000" value="${year}">
      <span data-year-slider="Slide" hidden></span>
      <button type="submit">Show</button>
      <a href="/places?view=map" data-year-every ${year === "" ? "hidden" : ""}>Every year</a>
    </form>
    <p data-year-said data-failed="Try again.">said ${year}</p>
    <div data-year-shown>list ${year}</div></section>`;
  const $ = (at: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(at);
    if (found === null) throw new Error(at);
    return found;
  };
  const box = (): HTMLInputElement => {
    const found = $("[name=year]");
    if (!(found instanceof HTMLInputElement)) throw new Error("no box");
    return found;
  };
  const start = (fetched: (address: string) => Promise<Response>) => {
    document.body.innerHTML = page("");
    vi.stubGlobal("fetch", vi.fn(fetched));
    runInThisContext(YEAR_MAP_SCRIPT);
    const moved = vi.fn();
    $("section").addEventListener("oculus-map", moved);
    return moved;
  };
  const answer = (address: string) =>
    Promise.resolve(new Response(page(new URL(address).searchParams.get("year") ?? "")));

  it("shows the year of the box, and every year again, without leaving the page", async () => {
    const moved = start(answer);
    const left = vi.fn();
    vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(left);
    box().value = "1925";
    $("button").click();
    await settled();
    await settled();
    expect($("[data-year-shown]").textContent).toBe("list 1925");
    expect($("[data-year-said]").textContent).toBe("said 1925");
    expect(location.search).toBe("?view=map&year=1925");
    expect(moved).toHaveBeenCalledTimes(1);
    expect($("[data-year-every]").hidden).toBe(false);

    $("[data-year-every]").click();
    await settled();
    await settled();
    expect($("[data-year-shown]").textContent).toBe("list ");
    expect(location.search).toBe("?view=map");
    expect(box().value).toBe("");
    expect($("[data-year-every]").hidden).toBe(true);
    expect(left).not.toHaveBeenCalled();
  });

  it("stays as it was and says so when the year can't be read", async () => {
    const moved = start(() => Promise.reject(new Error("offline")));
    box().value = "1925";
    $("button").click();
    await settled();
    await settled();
    expect($("[data-year-said]").textContent).toBe("Try again.");
    expect($("[data-year-shown]").textContent).toBe("list ");
    expect(moved).not.toHaveBeenCalled();
  });
});
