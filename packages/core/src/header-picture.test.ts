import { describe, expect, it } from "vitest";
import { newRecordId } from "./record-id.js";
import {
  headerPictures,
  headerWithMainMenu,
  validateSiteHeaderFooter,
} from "./site-header-footer.js";
import { blueprintHeaderFooter } from "./blueprint/move.js";

const MEDIA = newRecordId();
const RECORD = newRecordId();

const read = (picture: unknown, more: object = {}) =>
  validateSiteHeaderFooter({ header: { blocks: [], picture, ...more }, footer: { blocks: [] } });
const codes = (picture: unknown) => {
  const result = read(picture);
  return result.ok ? [] : result.issues.map((i) => [i.path.at(-1), i.code]);
};

describe("a header's picture (T-206b)", () => {
  it("is the icons, an image with its description or marked decoration, a theme color or nothing", () => {
    for (const picture of [
      { kind: "icons" },
      { kind: "icons", height: 240, phoneHeight: 40, width: "page", place: "behind" },
      { kind: "image", mediaId: MEDIA, description: "The depot in 1910" },
      { kind: "image", mediaId: MEDIA, decorative: true, place: "below" },
      { kind: "image", recordId: MEDIA, description: "The depot in 1910" },
      { kind: "color", color: "accent" },
      { kind: "none" },
    ]) {
      const result = read(picture);
      expect(result.ok && result.value.header.picture).toEqual(picture);
    }
    // One that was never chosen isn't written down.
    const none = read(undefined);
    expect(none.ok && "picture" in none.value.header).toBe(false);
  });

  it("refuses anything else, saying where", () => {
    expect(codes({ kind: "video" })).toEqual([["kind", "invalid_kind"]]);
    expect(codes("icons")).toEqual([["picture", "not_an_object"]]);
    expect(codes({ kind: "image", mediaId: MEDIA })).toEqual([["description", "empty"]]);
    expect(codes({ kind: "image", mediaId: "x", decorative: true })).toEqual([
      ["mediaId", "invalid_media"],
    ]);
    expect(codes({ kind: "image", mediaId: MEDIA, decorative: true, description: "Both" })).toEqual(
      [["description", "described_decoration"]],
    );
    // A record's picture or an uploaded one (S-2950), never both.
    expect(codes({ kind: "image", mediaId: MEDIA, recordId: MEDIA, decorative: true })).toEqual([
      ["mediaId", "invalid_media"],
    ]);
    expect(codes({ kind: "color", color: "accent", recordId: MEDIA })).toEqual([
      ["recordId", "unknown_key"],
    ]);
    expect(codes({ kind: "color" })).toEqual([["color", "missing"]]);
    expect(codes({ kind: "color", color: "red;}body{display:none" })).toEqual([
      ["color", "invalid_value"],
    ]);
    expect(codes({ kind: "icons", height: 5000 })).toEqual([["height", "invalid_height"]]);
    expect(codes({ kind: "icons", phoneHeight: 60.5 })).toEqual([
      ["phoneHeight", "invalid_height"],
    ]);
    expect(codes({ kind: "none", height: 100 })).toEqual([["height", "unknown_key"]]);
    expect(codes({ kind: "icons", mediaId: MEDIA })).toEqual([["mediaId", "unknown_key"]]);
    const footer = validateSiteHeaderFooter({
      header: { blocks: [] },
      footer: { blocks: [], picture: { kind: "none" } },
    });
    expect(footer.ok).toBe(false);
  });

  it("is kept when the header gets its menu back, or moves to today's builder", () => {
    const layout = {
      sections: [
        {
          id: "sec0001",
          kind: "section",
          children: [
            {
              id: "col0001",
              kind: "column",
              span: { desktop: 12 },
              children: [{ id: "log0001", kind: "widget", widget: "logo", settings: {} }],
            },
          ],
        },
      ],
    };
    const stored = read({ kind: "none" }, { layout });
    if (!stored.ok) throw new Error(JSON.stringify(stored.issues));
    const back = headerWithMainMenu(stored.value);
    expect(back.ok && back.value.header.picture).toEqual({ kind: "none" });
    const moved = blueprintHeaderFooter(stored.value, { spacing: 1, corner: 4, borderWidth: 1 });
    expect(moved.switched).toEqual(["header"]);
    expect(moved.headerFooter.header.picture).toEqual({ kind: "none" });
  });

  it("may have pictures among a header's elements, never in the footer or as a background", () => {
    const image = (id: string, picture: object) => ({
      id,
      elType: "widget",
      widgetType: "image",
      settings: { image: picture, decorative: "yes" },
    });
    const page = (settings: object, ...elements: object[]) => ({
      blocks: [],
      blueprint: { v: 1, elements: [{ id: "row", elType: "container", settings, elements }] },
    });
    const pictures = page({}, image("a", { mediaId: MEDIA }), image("b", { recordId: RECORD }));
    const good = validateSiteHeaderFooter({
      header: { ...pictures, picture: { kind: "image", mediaId: MEDIA, decorative: true } },
      footer: { blocks: [] },
    });
    if (!good.ok) throw new Error(JSON.stringify(good.issues));
    expect(headerPictures(good.value)).toEqual({ mediaIds: [MEDIA], recordIds: [RECORD] });
    expect(validateSiteHeaderFooter({ header: { blocks: [] }, footer: pictures }).ok).toBe(false);
    const background = page({
      background: { type: "classic", image: { mediaId: MEDIA } },
    });
    const refused = validateSiteHeaderFooter({ header: background, footer: { blocks: [] } });
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["not_here"]);
  });

  it("may have slides and the short elements Elementor's headers have (S-2510, S-2520)", () => {
    const widget = (widgetType: string, settings: object = {}) => ({
      ...{
        id: widgetType.replaceAll("-", "").slice(0, 10),
        elType: "widget",
        widgetType,
        settings,
      },
    });
    const page = (...elements: object[]) => ({
      blocks: [],
      blueprint: { v: 1, elements: [{ id: "row", elType: "container", settings: {}, elements }] },
    });
    const slides = widget("slides", {
      slides: [{ _id: "one", title: "Trains", image: { mediaId: MEDIA } }],
      turn: "yes",
    });
    const logos = widget("logo-carousel", {
      logos: [{ _id: "one", name: "Lamp works", image: { recordId: RECORD } }],
    });
    const header = page(
      slides,
      logos,
      ...["icon", "icon-box", "call-to-action", "dual-heading", "business-hours"].map((name) =>
        widget(name),
      ),
    );
    const good = validateSiteHeaderFooter({ header, footer: { blocks: [] } });
    if (!good.ok) throw new Error(JSON.stringify(good.issues));
    expect(headerPictures(good.value)).toEqual({ mediaIds: [MEDIA], recordIds: [RECORD] });
    // None in the footer, and no forms or collection lists in either.
    for (const parts of [
      { header: { blocks: [] }, footer: page(slides) },
      { header: page(widget("contact-form")), footer: { blocks: [] } },
      { header: page(widget("gallery")), footer: { blocks: [] } },
    ]) {
      expect(validateSiteHeaderFooter(parts).ok).toBe(false);
    }
  });
});

describe("the home page's own picture and a menu that stays (T-209a)", () => {
  const NO_MENU = {
    v: 1,
    elements: [
      {
        id: "box",
        elType: "container",
        settings: {},
        elements: [{ id: "logo", elType: "widget", widgetType: "site-logo", settings: {} }],
      },
    ],
  };
  it("are checked as the picture is, kept through a menu put back and the move, and named", () => {
    const other = newRecordId();
    const more = { homePicture: { kind: "image", mediaId: other, decorative: true }, sticky: true };
    const result = read({ kind: "image", mediaId: MEDIA, decorative: true }, more);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.value.header).toMatchObject(more);
    expect(headerPictures(result.value).mediaIds).toEqual([MEDIA, other]);
    const ofRecord = read({ kind: "image", recordId: MEDIA, decorative: true }, more);
    expect(ofRecord.ok && headerPictures(ofRecord.value)).toEqual({
      mediaIds: [other],
      recordIds: [MEDIA],
    });
    // A header built without its menu gets it back, and loses none of these.
    const built = read({ kind: "icons" }, { ...more, blueprint: NO_MENU });
    const back = built.ok ? headerWithMainMenu(built.value) : built;
    if (!back.ok) throw new Error(JSON.stringify(back.issues));
    expect(back.value.header).toMatchObject(more);
    // Off is the same as never chosen.
    const off = validateSiteHeaderFooter({ header: { blocks: [], sticky: false } });
    expect(off.ok && Object.keys(off.value.header)).toEqual(["blocks"]);
  });

  it("are refused when they aren't one, saying where, and never in the footer", () => {
    const said = (more: object, footer: object = { blocks: [] }) => {
      const result = validateSiteHeaderFooter({ header: { blocks: [], ...more }, footer });
      return result.ok ? [] : result.issues.map((i) => [i.path.join("."), i.code]);
    };
    expect(said({ homePicture: { kind: "video" } })).toEqual([
      ["header.homePicture.kind", "invalid_kind"],
    ]);
    expect(said({ sticky: "yes" })).toEqual([["header.sticky", "invalid_value"]]);
    expect(said({}, { blocks: [], sticky: true })).toEqual([["footer.sticky", "unknown_key"]]);
  });
});
