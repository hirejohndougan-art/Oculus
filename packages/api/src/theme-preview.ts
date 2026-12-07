/**
 * A theme's preview picture for the Themes tab's cards (John, 2026-12-07):
 * a small public page drawn with the theme's own colours, fonts, corners and
 * header style, so each card shows roughly how a site will look. Drawn from
 * the theme file itself, so a theme added later gets its picture too.
 *
 * An SVG, served as an image (`GET /api/themes/:key/preview.svg`): fonts
 * named in it fall back to the reader's serif, sans or monospace when the
 * picture can't load the theme's own (an image never loads other files), so
 * the shapes and colours are exact and the type is close. Every value drawn
 * comes from a checked theme (colours are `#rrggbb`, fonts from a fixed list);
 * the theme's name is not drawn, and the page's words are fixed.
 */
import type { Theme } from "@oculus/core";
import { fontStack } from "./public-fonts.js";

/** The picture's size, in its own units (the card scales it). */
export const PREVIEW_WIDTH = 320;
export const PREVIEW_HEIGHT = 200;

/** Escapes text and attribute values (font stacks have quotes). */
function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** A number as SVG writes it, to two decimals at most. */
function n(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function bar(x: number, y: number, w: number, h: number, fill: string, r = 0): string {
  return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}" fill="${fill}"/>`;
}

/** Four menu items, centred on `cx` (every site's menu is centred). */
function menu(cx: number, y: number, color: string, upper: boolean): string {
  const widths = upper ? [26, 30, 24, 28] : [22, 28, 20, 26];
  const gap = 8;
  const total = widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1);
  let x = cx - total / 2;
  return widths
    .map((w) => {
      const out = bar(x, y, w, 4, color, 2);
      x += w + gap;
      return out;
    })
    .join("");
}

/** The picture of a page drawn with `theme`. */
export function themePreviewSvg(theme: Theme): string {
  const c = theme.colors;
  const W = PREVIEW_WIDTH;
  const H = PREVIEW_HEIGHT;
  const corner = Math.min(Math.max(theme.shape.corner, 0), 12) * 0.6;
  const border = Math.min(Math.max(theme.shape.borderWidth, 1), 4) * 0.6;
  const heading = esc(fontStack(theme.fonts.heading));
  const body = esc(fontStack(theme.fonts.body));
  const weight = String(theme.text.headingWeight);
  const upper = theme.text.navigationCase === "uppercase";
  const title = theme.text.headingCase === "uppercase" ? "OUR COLLECTIONS" : "Our collections";
  const style = theme.header.style;
  const parts: string[] = [bar(0, 0, W, H, c.page)];

  // The header, by its style; the main area starts at `top`, beside `left`.
  let top = 0;
  let left = 0;
  if (style === "sidebar") {
    left = 78;
    parts.push(bar(0, 0, left, H, c.headerBackground));
    parts.push(
      `<text x="10" y="22" font-family="${heading}" font-weight="${weight}" font-size="11" fill="${c.headerTitle}">Archives</text>`,
    );
    for (let i = 0; i < 4; i += 1)
      parts.push(bar(10, 36 + i * 12, 40 + (i % 2) * 10, 4, c.headerText, 2));
  } else if (style === "centered") {
    top = 50;
    parts.push(bar(0, 0, W, top, c.headerBackground));
    parts.push(
      `<text x="${String(W / 2)}" y="22" text-anchor="middle" font-family="${heading}" font-weight="${weight}" font-size="13" fill="${c.headerTitle}">Archives</text>`,
    );
    parts.push(menu(W / 2, 34, c.headerText, upper));
  } else {
    top = 32;
    if (style === "bar") parts.push(bar(0, 0, W, top, c.headerBackground));
    else parts.push(bar(0, top - 1.5, W, 1.5, c.border));
    // Plain headers sit on the page, so their text is the page's own.
    const titleColor = style === "bar" ? c.headerTitle : c.heading;
    const navColor = style === "bar" ? c.headerText : c.link;
    parts.push(
      `<text x="12" y="20" font-family="${heading}" font-weight="${weight}" font-size="12" fill="${titleColor}">Archives</text>`,
    );
    parts.push(menu(W / 2 + 20, 14, navColor, upper));
  }

  // The page: a heading, a few lines of text, a search box and its button,
  // and two picture cards on the theme's surface.
  const x = left + 14;
  const width = W - left - 28;
  const footer = 22;
  parts.push(
    `<text x="${String(x)}" y="${String(top + 24)}" font-family="${heading}" font-weight="${weight}" font-size="15" fill="${c.heading}">${title}</text>`,
  );
  parts.push(bar(x, top + 32, width * 0.92, 3.5, c.text, 1.5));
  parts.push(bar(x, top + 39, width * 0.7, 3.5, c.muted, 1.5));
  const searchY = top + 48;
  const buttonW = 44;
  parts.push(
    `<rect x="${String(x)}" y="${String(searchY)}" width="${n(width - buttonW - 6)}" height="14" rx="${n(corner)}" fill="${c.inputBackground}" stroke="${c.inputBorder}" stroke-width="${n(border)}"/>`,
  );
  parts.push(bar(x + width - buttonW, searchY, buttonW, 14, c.accent, corner));
  parts.push(
    `<text x="${String(x + width - buttonW / 2)}" y="${String(searchY + 10)}" text-anchor="middle" font-family="${body}" font-weight="600" font-size="8" fill="${c.onAccent}">Search</text>`,
  );
  const cardsY = searchY + 22;
  const cardH = H - footer - cardsY - 8;
  if (cardH > 20) {
    const cardW = (width - 8) / 2;
    for (let i = 0; i < 2; i += 1) {
      const cx = x + i * (cardW + 8);
      parts.push(
        `<rect x="${n(cx)}" y="${String(cardsY)}" width="${n(cardW)}" height="${n(cardH)}" rx="${n(corner)}" fill="${c.surface}" stroke="${c.border}" stroke-width="${n(border)}"/>`,
      );
      parts.push(
        bar(
          cx + 5,
          cardsY + 5,
          cardW - 10,
          Math.max(cardH - 22, 6),
          c.placeholderBackground,
          corner / 2,
        ),
      );
      parts.push(bar(cx + 5, cardsY + cardH - 12, cardW * 0.6, 3.5, c.link, 1.5));
    }
  }

  // The footer, centred like every site's.
  parts.push(bar(left, H - footer, W - left, footer, c.footerBackground));
  const fx = left + (W - left) / 2;
  parts.push(bar(fx - 50, H - footer + 7, 100, 3, c.footerText, 1.5));
  parts.push(bar(fx - 30, H - footer + 13, 60, 3, c.footerText, 1.5));

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(W)} ${String(H)}" width="${String(W)}" height="${String(H)}" role="img" aria-hidden="true">${parts.join("")}</svg>`;
}
