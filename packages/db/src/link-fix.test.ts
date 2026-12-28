// One link of a stored document sent elsewhere or taken off (S-2860),
// wherever core keeps one; every address and name is invented.
import { describe, expect, it } from "vitest";
import { changeLink } from "./link-fix.js";

const GONE = "https://gone.invented-society.net/old";
const NEW = "https://new.invented-society.net/";
const old = { type: "url", url: GONE };
const home = { type: "home" };
const target = { kind: "url", target: GONE } as const;
const to = { type: "url", url: NEW } as const;
const off = (document: unknown) => changeLink(document, target, null).document;

describe("sending a link somewhere else", () => {
  it("changes every link to that address, and nothing else", () => {
    const document = {
      title: `About ${GONE}`,
      blocks: [
        {
          type: "links",
          items: [
            { label: "Old", link: old },
            { label: "Home", link: home },
          ],
        },
        { type: "richtext", content: [{ runs: [{ text: "here", link: old }] }] },
      ],
      blueprint: {
        elements: [{ widget: "button", settings: { text: "Go", link: { link: old } } }],
      },
    };
    const { document: now, changed } = changeLink(document, target, to);
    expect(changed).toBe(3);
    const was = JSON.stringify(document);
    // The words of the page that say the address stay as they are.
    expect(JSON.stringify(now)).toBe(was.replaceAll(JSON.stringify(old), JSON.stringify(to)));
    expect(JSON.stringify(document)).toBe(was);
    const page = { type: "page", pageId: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b" } as const;
    expect(changeLink([{ label: "Old", link: old }], target, page).document).toEqual([
      { label: "Old", link: page },
    ]);
    // Another kind of link with the same target isn't this one.
    expect(changeLink([{ label: "x", link: old }], { ...target, kind: "page" }, to).changed).toBe(
      0,
    );
  });
});

describe("taking a link off", () => {
  it("takes its item out of a menu, but leaves a heading its drop-down", () => {
    expect(
      off([
        { label: "Old", link: old },
        { label: "Home", link: home },
        { label: "More", link: old, children: [{ label: "Home", link: home }] },
        { label: "Under", link: home, children: [{ label: "Old", link: old }] },
        { label: "Only it", link: old, children: [{ label: "Old", link: old }] },
      ]),
    ).toEqual([
      { label: "Home", link: home },
      { label: "More", children: [{ label: "Home", link: home }] },
      { label: "Under", link: home, children: [] },
    ]);
  });

  it("keeps a text's words, and drops a list of links with none left", () => {
    expect(
      off({
        title: "Visit",
        blocks: [
          { type: "links", items: [{ label: "Old", link: old }] },
          { type: "richtext", content: [{ runs: [{ text: "here", link: old }, { text: "!" }] }] },
        ],
      }),
    ).toEqual({
      title: "Visit",
      blocks: [{ type: "richtext", content: [{ runs: [{ text: "here" }, { text: "!" }] }] }],
    });
  });

  it("takes the page builder's wrapper of a link with it", () => {
    expect(
      off({ widget: "button", settings: { text: "Donate", link: { link: old, new_tab: true } } }),
    ).toEqual({ widget: "button", settings: { text: "Donate" } });
  });
});
