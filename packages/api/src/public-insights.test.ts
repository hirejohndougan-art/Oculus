import { describe, expect, it } from "vitest";
import { layoutOf } from "./public-insights.js";

const PICTURE = '<img class="home-card-picture" src="/site/images/a/b?size=card" alt="">';
const card = (inside: string) =>
  `<li>\n <a href="/records/a">${inside}<span class="home-card-title">A lamp</span></a>\n</li>`;
const page = (cards: readonly string[], after = "<p>More</p>") =>
  `<main id="main"><h1>Home</h1><ul class="home-cards">${cards.join("\n")}</ul>${after}</main>`;

describe("a page's shape, which its click map is kept by", () => {
  it("is the same whichever items were picked at random (S-1340)", () => {
    const plain = page([card(PICTURE), card(PICTURE)]);
    const others = page([
      card('<span class="home-card-picture"><img src="/site/artifact-icons/lamp.svg"></span>'),
      card(
        `${PICTURE}<span class="home-card-type">Photograph</span><span class="muted">1921</span>`,
      ),
    ]);
    expect(layoutOf(others)).toBe(layoutOf(plain));
  });

  it("changes with how many cards there are, and with anything else on the page", () => {
    const two = layoutOf(page([card(PICTURE), card(PICTURE)]));
    expect(layoutOf(page([card(PICTURE)]))).not.toBe(two);
    expect(layoutOf(page([card(PICTURE), card(PICTURE)], "<h2>More</h2>"))).not.toBe(two);
    // Another list's items still count.
    const list = (item: string) => layoutOf(`<main id="main"><ul><li>${item}</li></ul></main>`);
    expect(list("<b>One</b>")).not.toBe(list("One"));
  });
});
