/**
 * Oculus's own widgets in Blueprint's panel (T-199d, T-199e): recently
 * added, browse by decade, the collections list, the forms, a header's logo
 * and menu, and `oculus-block`, which holds any block of the simple editor
 * or T-131's builder that has no Blueprint widget (a gallery, a banner …)
 * so a page keeps it. T-200d adds the ones that answer Blueprint's map,
 * folder gallery, folder feed and album from the site's own records. A
 * record is chosen as a link is, by its name. Each is a block (site-pages.ts), read here from its
 * settings, so today's rules and drawing apply to it unchanged.
 */
import type { MenuLink } from "../site-menus.js";
import type { RandomKind, SitePageBlock } from "../site-pages.js";
import { SETTING_BLOCKS, WIDGETS } from "./data.js";
import type { LinkValue, Setting, SettingBlock, Settings, WidgetInfo } from "./types.js";
import { isTourWay, routePoints } from "../map-tiles.js";

/**
 * The most each block shows, as site-pages.ts has them (a test compares the
 * two): that module reads these widgets, so it can't be read from here.
 */
export const BLOCK_LIMITS = Object.freeze({
  places: 50,
  frames: 12,
  grid: 48,
  random: 12,
  recent: 12,
});

/** How many exhibit cards one element shows, and how long each stays (S-1320). */
export const EXHIBIT_CARDS = Object.freeze({ most: 12, usual: 7, shortest: 4, longest: 30 });

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const headingOf = (s: Settings) => (text(s.heading) ? { heading: text(s.heading) } : {});

const HEADING: Setting = {
  name: "heading",
  type: "text",
  label: "Heading",
  description: "Leave empty for the usual words.",
};

/** A record, chosen as a link is: its name typed, then picked from the list. */
const record = (name: string, label: string, description: string): Setting => ({
  name,
  type: "url",
  label,
  description: `Type its name and choose it from the list. ${description}`,
});

const howMany = (value: number, max: number): Setting => ({
  name: "count",
  type: "number",
  label: "How many to show",
  default: value,
  min: 1,
  max,
  step: 1,
});

const ALT: Setting = {
  name: "alt",
  type: "text",
  label: "Picture description",
  description: "For people who can't see the picture. Leave empty for the record's title.",
};

/** What the page's list of sources says of a record someone put on the page (S-2750). */
const ENTRY: Setting = {
  name: "entry",
  type: "text",
  label: "In the page's sources",
  description: "What the list of sources says of it. Filled in when you choose the record.",
};

const TITLE_OR_HEADING: Setting = {
  ...HEADING,
  description: "Leave empty for the record's title.",
};

/** Where a name goes in new credits (T-207o): shown in the editor, never to visitors. */
export const UNNAMED = "[Name]";

const HEADING_OR_NONE: Setting = { name: "heading", type: "text", label: "Heading" };

const content = (label: string, ...controls: Setting[]): SettingBlock => ({
  id: "section_content",
  tab: "content",
  label,
  controls,
});

/** A long row of cards is a long way to scroll on a phone (S-3720). */
const SHORT_LIST: Setting = {
  name: "short_list",
  type: "switch",
  label: "Show only the first three",
  responsive: true,
  selectors: { "{{WRAPPER}} li:nth-child(n+4)": "display: none;" },
};

const EMPTY_SWITCH: Setting = {
  name: "hide_empty",
  type: "switch",
  label: "Hide it while it has nothing to show",
  description:
    "Visitors see it once something in it has content, such as a published record or exhibit, or words in place of a blank in [square brackets].",
};

const OWN_BLOCKS: Readonly<Record<string, SettingBlock>> = {
  // What a section does on the public page (S-3720): a new site's home page uses both.
  "own-section-shown": {
    id: "own-shown",
    tab: "advanced",
    label: "On the public page",
    controls: [
      EMPTY_SWITCH,
      {
        name: "over_title",
        type: "switch",
        label: "Hide the page's title above it",
        description:
          "Only when this is the page's first section. Screen readers still say the title.",
      },
    ],
  },
  "own-box-shown": {
    id: "own-shown",
    tab: "advanced",
    label: "On the public page",
    controls: [EMPTY_SWITCH],
  },
  "recently-added": content("Recently added", HEADING, howMany(6, 12), SHORT_LIST),
  "browse-by-decade": content("Browse by decade", HEADING),
  "collections-list": content("Collections", HEADING),
  "people-list": content("People", HEADING, {
    name: "group",
    type: "text",
    label: "Which group",
    description: "A group's name, such as Archivists. Leave empty for everyone, by group.",
  }),
  "site-form": content(
    "Form",
    {
      name: "kind",
      type: "select",
      label: "Which form",
      default: "contact",
      options: {
        contact: "Contact",
        research_request: "Research request",
        donation_offer: "Donation offer",
      },
    },
    { name: "intro", type: "textarea", label: "Introduction", rows: 4 },
  ),
  "site-search": content("Site search", {
    name: "label",
    type: "text",
    label: "Label",
    description: "Leave empty for the usual words. The box has the advanced search under it.",
  }),
  "site-logo": content("Logo and site name"),
  // An exhibit's header always has it (T-207c): it can be moved and reworded, not removed.
  "site-link": content("Link back to the main site", {
    name: "label",
    type: "text",
    label: "Its words",
    description: "Leave empty for \u201cBack to\u201d and the site's name.",
  }),
  // On an exhibit's main page (T-207e): locked on one Oculus started.
  "exhibit-pages": content("The exhibit's pages", {
    ...HEADING,
    description:
      "Leave empty for the usual words. The list shows on an exhibit's main page only, and follows the order of its pages.",
  }),
  // An exhibit's card, or several that fade from one to the next (S-1320). What
  // a card shows is the exhibit's own (its Card tab), read when the page is drawn.
  "exhibit-card": content(
    "Exhibit card",
    {
      name: "which",
      type: "select",
      label: "Show",
      default: "all",
      options: { all: "Every exhibit on view, new ones too", chosen: "Only the ones I choose" },
      description:
        "Several fade from one to the next, with a Pause button. Each exhibit's photos, words and style are set on its own Card tab, under Design \u203a Exhibits.",
    },
    {
      name: "exhibits",
      type: "repeater",
      label: "Exhibits",
      description: `Up to ${String(EXHIBIT_CARDS.most)}. Choose one to show only that one. One shows once it's published.`,
      condition: { which: "chosen" },
      fields: [
        {
          name: "exhibit",
          type: "url",
          label: "Exhibit",
          description: "Type its name and choose its main page from the list.",
        },
      ],
    },
    {
      name: "seconds",
      type: "number",
      label: "Seconds each one stays",
      default: EXHIBIT_CARDS.usual,
      min: EXHIBIT_CARDS.shortest,
      max: EXHIBIT_CARDS.longest,
      step: 1,
    },
  ),
  // One item and its story at a time (S-3800), drawn by draw-cards.ts.
  "story-cards": content(
    "Cards",
    {
      name: "cards",
      type: "repeater",
      label: "Cards",
      description:
        "Each card is one photo and its story. Visitors see one at a time: they press the sides, swipe or use the arrow keys. Here they stand one under another.",
      title_field: "title",
      default: [1, 2, 3].map((n) => ({ _id: `card${String(n)}` })),
      fields: [
        { name: "image", type: "media", label: "Photo" },
        {
          name: "caption",
          type: "text",
          label: "Caption",
          description: "Under the photo. Filled in when you choose one from the archives.",
        },
        {
          name: "alt",
          type: "text",
          label: "Photo description",
          description:
            "What the photo shows, for people who can't see it. Leave empty for the photo's own description.",
        },
        { name: "date", type: "text", label: "Date" },
        { name: "title", type: "text", label: "Title" },
        { name: "content", type: "wysiwyg", label: "Story" },
        { name: "link_text", type: "text", label: "Words of a link" },
        {
          name: "link",
          type: "url",
          label: "Where the link goes",
          description: "Such as the item's record.",
        },
      ],
    },
    {
      name: "label",
      type: "text",
      label: "What the cards are called",
      description: "Read to people who use a screen reader. Leave empty for \u201cCards\u201d.",
    },
  ),
  // Who made an exhibit, paid for it or lent to it (T-207o), drawn by draw-credits.ts.
  credits: content(
    "Credits",
    { ...HEADING_OR_NONE, default: "Credits" },
    {
      name: "credits",
      type: "repeater",
      label: "People and organizations",
      description:
        "Those next to each other with the same role are listed together. One with no name and no logo doesn't show.",
      title_field: "name",
      default: ["Curator", "Sponsor", "Lender"].map((role, n) => ({
        _id: `credit${String(n + 1)}`,
        role,
        name: UNNAMED,
      })),
      fields: [
        {
          name: "role",
          type: "text",
          label: "Role",
          description: "Such as Curator, Sponsor or Lender.",
        },
        { name: "name", type: "text", label: "Name" },
        { name: "logo", type: "media", label: "Logo" },
        {
          name: "alt",
          type: "text",
          label: "Logo description",
          description:
            "What the logo shows, for people who can't see it. Leave empty for the picture's own description.",
        },
        { name: "link", type: "url", label: "Link" },
      ],
    },
  ),
  // Where the page's facts and pictures came from (S-2750), drawn by draw-sources.ts.
  "page-sources": content(
    "Sources for this page",
    { ...HEADING_OR_NONE, default: "Sources for this page" },
    {
      name: "entries",
      type: "repeater",
      label: "Sources you add",
      description:
        "Such as a book, a newspaper or a letter. They are numbered first. Pictures and records on the page add their own after them, and take them away when they go.",
      title_field: "text",
      default: [],
      fields: [
        { name: "text", type: "text", label: "Source" },
        { name: "link", type: "url", label: "Link" },
      ],
    },
  ),
  "nav-menu": content("Menu", {
    name: "menu",
    type: "select",
    label: "Which menu",
    default: "main",
    options: { main: "Main menu", footer: "Footer menu" },
    // Or a secondary menu, by its ID (T-206c): site-menus.ts's SECONDARY_MENU_ID (a test compares them).
    also: "^m[a-z0-9]{7,15}$",
  }),
  "places-map": content(
    "Map of places",
    HEADING_OR_NONE,
    {
      name: "places",
      type: "repeater",
      label: "Places",
      description: `Up to ${String(BLOCK_LIMITS.places)}. A place shows once its record is public and has a position.`,
      fields: [record("place", "Place", "")],
    },
    {
      name: "tour",
      type: "select",
      label: "Make it a tour",
      description: "Numbers the places as stops, in this order, with directions to each.",
      default: "",
      options: { "": "No", walking: "A walking tour", driving: "A driving tour" },
    },
    {
      name: "route",
      type: "route",
      label: "Route line",
      condition: { tour: ["walking", "driving"] },
    },
  ),
  "records-map": content("Map of records", HEADING, {
    name: "linked_places",
    type: "switch",
    label: "Include linked places",
    description: "Also shows records with no position of their own, at a place they link to.",
  }),
  "collection-items": content(
    "Items in a collection",
    record("collection", "Collection", "Its public items show, with a link to the rest."),
    howMany(12, BLOCK_LIMITS.grid),
  ),
  "collection-outline": content(
    "Outline of a collection",
    record("collection", "Collection", "Its public series, folders and items show as an outline."),
  ),
  filmstrip: content("Film strip", HEADING_OR_NONE, {
    name: "frames",
    type: "repeater",
    label: "Records",
    description: `Up to ${String(BLOCK_LIMITS.frames)}. A record shows once it's public and has a picture.`,
    fields: [record("record", "Record", "")],
  }),
  "random-items": content(
    "Random items",
    HEADING,
    howMany(6, BLOCK_LIMITS.random),
    {
      name: "kind",
      type: "select",
      label: "Only",
      default: "",
      options: {
        "": "Any kind of record",
        object: "Items",
        archival_unit: "Archives",
        agent: "People and organizations",
        place: "Places",
        event: "Events",
      },
    },
    SHORT_LIST,
  ),
  "featured-record": content(
    "Featured record",
    record("record", "Record", "It shows once it's public."),
    ALT,
    { name: "caption", type: "text", label: "Caption" },
    ENTRY,
  ),
  postcard: content(
    "Postcard",
    record("record", "Record", "It shows once it's public."),
    ALT,
    {
      name: "message",
      type: "textarea",
      label: "Message",
      rows: 4,
    },
    ENTRY,
  ),
  "browse-facets": content("Browse the collection", HEADING),
  "arrivals-board": content("Arrivals board", HEADING, howMany(6, BLOCK_LIMITS.recent)),
  recording: content(
    "Recording",
    record(
      "record",
      "Recording's record",
      "Its public sound and film files play here, with their captions and transcript.",
    ),
    TITLE_OR_HEADING,
    ENTRY,
  ),
  video: content(
    "Video",
    {
      name: "address",
      type: "text",
      label: "The video's address",
      description:
        "On YouTube or Vimeo, copied from the browser or its Share button. It loads only when a visitor opens it.",
    },
    {
      name: "title",
      type: "text",
      label: "Title",
      description: "What it is called. Nothing shows until it has one.",
    },
    {
      name: "transcript",
      type: "url",
      label: "Transcript",
      description: "A page or address with its words, for people who can't hear it.",
    },
  ),
  "file-download": content(
    "File download",
    record("record", "Record", "Its public files show with their kind and size."),
    TITLE_OR_HEADING,
    ENTRY,
  ),
  "visiting-details": content(
    "Visiting details",
    record("institution", "Institution", "Its public address, hours and contacts show."),
    HEADING,
  ),
  "oculus-block": content("Oculus block", { name: "block", type: "block" }),
  "own-style": {
    id: "section_style",
    tab: "style",
    label: "Style",
    controls: [
      {
        name: "align",
        type: "choose",
        label: "Alignment",
        options: {
          left: { title: "Left", icon: "align-left" },
          center: { title: "Center", icon: "align-center" },
          right: { title: "Right", icon: "align-right" },
        },
        selectors: { "{{WRAPPER}}": "text-align: {{VALUE}};" },
        responsive: true,
      },
      {
        name: "heading_color",
        type: "color",
        label: "Heading color",
        selectors: { "{{WRAPPER}} :is(h2, h3)": "color: {{VALUE}};" },
      },
      {
        name: "text_color",
        type: "color",
        label: "Text color",
        selectors: { "{{WRAPPER}}": "color: {{VALUE}};" },
      },
      {
        name: "link_color",
        type: "color",
        label: "Link color",
        selectors: { "{{WRAPPER}} a": "color: {{VALUE}};" },
      },
      {
        name: "text_typography",
        type: "typography",
        label: "Typography",
        selector: "{{WRAPPER}}",
      },
    ],
  },
};

/** The Advanced tab every widget shares, as Blueprint's own have it. */
const SHARED = (WIDGETS.spacer?.sections ?? []).filter((s) => s !== "spacer");

const own = (
  name: string,
  title: string,
  icon: string,
  keywords: readonly string[],
  show = true,
): readonly [string, WidgetInfo] => [
  name,
  {
    title,
    icon,
    type: "widget",
    categories: ["oculus"],
    keywords,
    show,
    sections: [name, "own-style", ...SHARED],
  },
];

export const OCULUS_WIDGETS: Readonly<Record<string, WidgetInfo>> = Object.fromEntries([
  own("recently-added", "Recently Added", "clock", ["new", "latest", "records", "items"]),
  own("browse-by-decade", "Browse by Decade", "calendar", ["years", "dates", "timeline"]),
  own("collections-list", "Collections List", "grid", ["collections", "fonds", "browse"]),
  own("people-list", "People", "users", ["archivists", "volunteers", "staff", "board", "team"]),
  own("site-form", "Form", "mail", ["contact", "research request", "donation offer"]),
  own("site-search", "Site Search", "search", ["find", "advanced search", "box"]),
  own("places-map", "Map of Places", "map-pin", ["map", "location", "openstreetmap"]),
  own("records-map", "Map of Records", "globe", ["location", "pins", "openstreetmap"]),
  own("collection-items", "Collection Items", "folder-image", [
    "folder",
    "album",
    "grid",
    "gallery",
  ]),
  own("collection-outline", "Collection Outline", "list", ["finding aid", "tree", "folder"]),
  own("filmstrip", "Film Strip", "carousel", ["pictures", "records", "row"]),
  own("random-items", "Random Items", "gift", ["from the collection", "surprise"]),
  own("featured-record", "Featured Record", "star", ["item of the month", "highlight"]),
  own("postcard", "Postcard", "image", ["message", "picture", "record"]),
  own("browse-facets", "Browse the Collection", "filter", ["types", "subjects", "facets"]),
  own("arrivals-board", "Arrivals Board", "table", ["departures", "newest", "latest"]),
  own("recording", "Recording", "audio", [
    ...["audio", "video", "oral history", "interview", "transcript", "captions"],
    ...["podcast", "playlist", "player", "film"],
  ]),
  own("video", "Video", "video", ["youtube", "vimeo", "film", "movie", "embed"]),
  own("file-download", "File Download", "download", ["pdf", "document", "files", "folder"]),
  own("visiting-details", "Visiting Details", "clock", ["hours", "address", "contact"]),
  own("site-logo", "Logo and Site Name", "home", ["brand", "header"], false),
  own("site-link", "Link Back to the Main Site", "home", ["back", "header", "exhibit"], false),
  own("exhibit-pages", "Pages of the Exhibit", "list", ["exhibit", "contents", "pages", "list"]),
  own("exhibit-card", "Exhibit Card", "carousel", [
    ...["exhibit", "card", "featured", "fade", "slideshow", "carousel"],
  ]),
  own("credits", "Credits", "users", [
    ...["credits", "curator", "sponsor", "lender", "donor", "thanks"],
    ...["acknowledgements", "logos", "exhibit"],
  ]),
  own("page-sources", "Sources for This Page", "list", [
    ...["sources", "references", "bibliography", "citation", "credit", "footnotes"],
  ]),
  own("nav-menu", "Menu", "menu", ["navigation", "links", "header"], false),
  own("oculus-block", "Oculus Block", "box", [], false),
  // In the theme's own colors, which are checked to be readable: a card is a box of its own.
  [
    "story-cards",
    {
      title: "Cards",
      icon: "carousel",
      type: "widget",
      categories: ["oculus"],
      keywords: ["story", "swipe", "slideshow", "deck", "one at a time", "exhibit", "photos"],
      show: true,
      sections: ["story-cards", ...SHARED],
    },
  ],
]);

/** Every widget there is, Blueprint's and Oculus's own. */
export const ALL_WIDGETS: Readonly<Record<string, WidgetInfo>> = {
  ...WIDGETS,
  ...withShown("section", "own-section-shown"),
  ...withShown("inner-section", "own-box-shown"),
  ...withShown("container", "own-box-shown"),
  ...OCULUS_WIDGETS,
};

/** One of Blueprint's own layout elements with Oculus's settings after its own (S-3720). */
function withShown(name: string, block: string): Readonly<Record<string, WidgetInfo>> {
  const info = WIDGETS[name];
  return info === undefined ? {} : { [name]: { ...info, sections: [...info.sections, block] } };
}

export function settingBlock(name: string): SettingBlock | undefined {
  if (Object.hasOwn(OWN_BLOCKS, name)) return OWN_BLOCKS[name];
  return Object.hasOwn(SETTING_BLOCKS, name) ? SETTING_BLOCKS[name] : undefined;
}

/** The widgets that go only in a header or footer; a menu may be on a page too (T-206c). */
export const HEADER_WIDGETS: ReadonlySet<string> = new Set(["site-logo", "site-link"]);
/** Those listed in the editor though a page isn't their usual place. */
export const MENU_WIDGET = "nav-menu";

/** The record a setting's link names, if it names one. */
const recordOf = (value: unknown): string | undefined => {
  const link = (value as LinkValue | undefined)?.link;
  return link?.type === "record" ? link.recordId : undefined;
};

/** A video's provider and ID from any of the addresses they give out; undefined for anything else. */
export function videoOf(
  address: string,
): { readonly provider: "youtube" | "vimeo"; readonly videoId: string } | undefined {
  let url: URL;
  try {
    url = new URL(/^https?:/i.test(address) ? address : `https://${address}`);
  } catch {
    return undefined;
  }
  const host = url.hostname.replace(/^(www|m)\./, "");
  const parts = url.pathname.split("/").filter((p) => p !== "");
  if (host === "youtu.be" || host === "youtube.com" || host === "youtube-nocookie.com") {
    const id =
      host === "youtu.be"
        ? parts[0]
        : parts[0] === "watch"
          ? url.searchParams.get("v")
          : ["embed", "shorts", "live"].includes(parts[0] ?? "")
            ? parts[1]
            : undefined;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? { provider: "youtube", videoId: id } : undefined;
  }
  if (host !== "vimeo.com" && host !== "player.vimeo.com") return undefined;
  const id = parts.find((p) => /^\d{1,12}$/.test(p));
  return id === undefined ? undefined : { provider: "vimeo", videoId: id };
}

/** Each record a list names, once. */
function recordsOf(value: unknown, field: string, max: number): { readonly recordId: string }[] {
  const ids = (Array.isArray(value) ? (value as readonly Settings[]) : []).flatMap(
    (entry) => recordOf(entry[field]) ?? [],
  );
  return [...new Set(ids)].slice(0, max).map((recordId) => ({ recordId }));
}

const countOf = (s: Settings, otherwise: number): number =>
  typeof s.count === "number" ? Math.round(s.count) : otherwise;

/** One of Oculus's own widgets as the block it stands for (its settings already checked). */
export function ownBlock(widgetType: string, s: Settings): SitePageBlock | undefined {
  switch (widgetType) {
    case "recently-added":
      return {
        type: "recent",
        ...headingOf(s),
        count: countOf(s, 6),
      };
    case "arrivals-board":
      return { type: "departures", ...headingOf(s), count: countOf(s, 6) };
    case "random-items":
      return {
        type: "random",
        ...headingOf(s),
        count: countOf(s, 6),
        ...(text(s.kind) ? { kind: text(s.kind) as RandomKind } : {}),
      };
    case "browse-facets":
      return { type: "facets", ...headingOf(s) };
    case "records-map":
      return {
        type: "recordmap",
        ...headingOf(s),
        ...(s.linked_places === "yes" ? { linkedPlaces: true } : {}),
      };
    case "places-map": {
      const places = recordsOf(s.places, "place", BLOCK_LIMITS.places);
      const route = routePoints(s.route);
      return places.length === 0
        ? undefined
        : {
            type: "map",
            ...headingOf(s),
            places,
            ...(isTourWay(s.tour)
              ? {
                  tour: {
                    by: s.tour,
                    ...(route === undefined || route.length < 2
                      ? {}
                      : { route: s.route as string }),
                  },
                }
              : {}),
          };
    }
    case "filmstrip": {
      const frames = recordsOf(s.frames, "record", BLOCK_LIMITS.frames);
      return frames.length === 0 ? undefined : { type: "filmstrip", ...headingOf(s), frames };
    }
    case "collection-items": {
      const recordId = recordOf(s.collection);
      return recordId === undefined
        ? undefined
        : { type: "items", recordId, count: countOf(s, 12) };
    }
    case "collection-outline": {
      const recordId = recordOf(s.collection);
      return recordId === undefined ? undefined : { type: "tree", recordId };
    }
    case "video": {
      const video = videoOf(text(s.address));
      const title = text(s.title);
      const transcript = (s.transcript as LinkValue | undefined)?.link as MenuLink | undefined;
      return video === undefined || title === ""
        ? undefined
        : { type: "video", ...video, title, ...(transcript === undefined ? {} : { transcript }) };
    }
    case "recording":
    case "file-download": {
      const recordId = recordOf(s.record);
      return recordId === undefined
        ? undefined
        : {
            type: "recordfiles",
            recordId,
            show: widgetType === "recording" ? "play" : "download",
            ...headingOf(s),
          };
    }
    case "visiting-details": {
      const recordId = recordOf(s.institution);
      return recordId === undefined
        ? undefined
        : { type: "institution", recordId, ...headingOf(s) };
    }
    case "featured-record": {
      const recordId = recordOf(s.record);
      return recordId === undefined
        ? undefined
        : {
            type: "featured",
            recordId,
            description: text(s.alt),
            ...(text(s.caption) ? { caption: text(s.caption) } : {}),
          };
    }
    case "postcard": {
      const recordId = recordOf(s.record);
      return recordId === undefined
        ? undefined
        : {
            type: "postcard",
            recordId,
            description: text(s.alt),
            ...(text(s.message) ? { message: text(s.message) } : {}),
          };
    }
    case "browse-by-decade":
      return { type: "decades", ...headingOf(s) };
    case "collections-list":
      return { type: "collections", ...headingOf(s) };
    case "people-list":
      return {
        type: "personnel",
        ...headingOf(s),
        ...(text(s.group) ? { group: text(s.group) } : {}),
      };
    case "site-form":
      return {
        type: "form",
        kind: s.kind === "research_request" || s.kind === "donation_offer" ? s.kind : "contact",
        ...(text(s.intro) ? { intro: text(s.intro) } : {}),
      };
    case "site-search":
      return { type: "search", ...(text(s.label) ? { label: text(s.label) } : {}) };
    case "oculus-block":
      return s.block as SitePageBlock | undefined;
    default:
      return undefined;
  }
}

/** The widgets of Blueprint's editor a header or footer holds (T-199d): what T-131's holds, and no more. */
export const HEADER_FOOTER_ELEMENTS: ReadonlySet<string> = new Set([
  "site-logo",
  "nav-menu",
  "search-form",
  "heading",
  "text-editor",
  "button-group",
  "icon-list",
  "social-icons",
  "copyright",
  "site-title",
  "back-to-top",
  "spacer",
  "divider",
  "oculus-block",
]);

/**
 * What a header holds besides: pictures (T-206b), slides (S-2510), and what
 * Elementor's headers hold too and is short enough for the top of every page
 * (S-2520).
 */
export const HEADER_ELEMENTS: ReadonlySet<string> = new Set([
  ...HEADER_FOOTER_ELEMENTS,
  "image",
  "slides",
  "image-carousel",
  "logo-carousel",
  "image-box",
  "icon",
  "icon-box",
  "call-to-action",
  "dual-heading",
  "text-path",
  "business-hours",
  "notification-bar",
]);
/** What an exhibit's header holds besides (T-207c): its link back to the main site. */
export const EXHIBIT_HEADER_ELEMENTS: ReadonlySet<string> = new Set([
  ...HEADER_ELEMENTS,
  "site-link",
]);
