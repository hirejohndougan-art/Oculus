/**
 * The page set a new site starts with (S-195, D-303): the structure built by
 * hand for the Dickinson Historical Society's archive site, made generic
 * (the standing rule at the top of ROADMAP.md: what one site gets by hand,
 * every new site gets by default). Pure: the service saves it as the new
 * site's design drafts (D-149), so nothing reaches the public site until a
 * manager has filled in the placeholders and published.
 *
 * Nine pages (About, Our Collections, Research, Timeline, Archivists,
 * Resources, Donate Materials, Contact, and "How to read our records", S-426,
 * which the footer links to by itself), the main and footer menus and a
 * footer. No page at `/`: the built-in home page (search, picture cards,
 * "From the collection", decades; S-189, S-193, T-113) stays the home page
 * until the site adds one of its own. No names, places, images or records:
 * wording in square brackets (`[Your organization's name]`) is for the site
 * to replace, and every collection block draws the site's own public
 * records (search, facets, recent additions, decades).
 *
 * Every value passes the same checks a manager's own draft does
 * (`validateSitePages`, `validateSiteMenus`, `validateSiteHeaderFooter`);
 * `starter-site.test.ts` holds it to them.
 */
import { readingPage } from "./reading-page.js";
import type { SiteHeaderFooter } from "./site-header-footer.js";
import type { MenuItem, SiteMenus } from "./site-menus.js";
import type { SitePage, SitePages } from "./site-pages.js";

/** The starter's pages, by key; each gets its own random ID when a site is made. */
export const STARTER_PAGE_KEYS = Object.freeze([
  "about",
  "collections",
  "research",
  "timeline",
  "archivists",
  "resources",
  "donate",
  "contact",
  "reading",
] as const);
export type StarterPageKey = (typeof STARTER_PAGE_KEYS)[number];

/** A site's starter design: its pages, menus and header and footer. */
export interface StarterSite {
  readonly pages: SitePages;
  readonly menus: SiteMenus;
  readonly headerFooter: SiteHeaderFooter;
}

/**
 * The starter design, with `newId` giving each page its ID (the service
 * passes `randomUUID`: a version 4 UUID, as the admin makes them).
 */
export function starterSite(newId: () => string): StarterSite {
  const ids = Object.fromEntries(STARTER_PAGE_KEYS.map((k) => [k, newId()])) as Record<
    StarterPageKey,
    string
  >;
  const to = (key: StarterPageKey): MenuItem["link"] => ({ type: "page", pageId: ids[key] });

  const pages: SitePage[] = [
    {
      id: ids.about,
      title: "About",
      address: "/about",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[Your organization's name] collects, preserves and shares the history of [your town or region]. Replace this text with a few sentences about who you are and why your collection matters.",
            "[When the organization began, who started it, and what it cares for today.]",
          ],
        },
        { type: "heading", level: 2, text: "Our mission" },
        { type: "text", paragraphs: ["[Your mission statement.]"] },
        { type: "heading", level: 2, text: "Visit us" },
        {
          type: "text",
          paragraphs: [
            "[Street address, city, state and postal code]",
            "[Opening days and hours, and how to make an appointment]",
          ],
        },
        {
          type: "links",
          items: [
            { label: "Plan a research visit", link: to("research") },
            { label: "Contact us", link: to("contact") },
          ],
        },
      ],
    },
    {
      id: ids.collections,
      title: "Our Collections",
      address: "/our-collections",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[A short description of what the collection holds: photographs, documents, maps, objects, recordings, and the years and places they cover.]",
          ],
        },
        { type: "search", label: "Search the collection" },
        { type: "facets", heading: "Browse the collection" },
        { type: "recent", heading: "Recently added", count: 8 },
      ],
    },
    {
      id: ids.research,
      title: "Research",
      address: "/research",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "Much of the collection can be searched and viewed on this site. Items that aren't online yet can often be seen in person.",
            "[How researchers can visit: by appointment, opening hours, what to bring, and any fees for copies.]",
          ],
        },
        { type: "search", label: "Search the collection" },
        { type: "heading", level: 2, text: "Ask for help with your research" },
        {
          type: "form",
          kind: "research_request",
          intro:
            "Tell us what you're looking for and we'll reply with what we find or when you can visit.",
        },
      ],
    },
    {
      id: ids.timeline,
      title: "Timeline",
      address: "/timeline",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "Browse the collection decade by decade. [Add a few sentences about the key moments in your community's history.]",
          ],
        },
        { type: "decades", heading: "Browse by decade" },
      ],
    },
    {
      id: ids.archivists,
      title: "Archivists",
      address: "/archivists",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[A sentence about the people who care for the collection. Add them under People on the site; each one you mark is listed below. List only people who have agreed to it.]",
          ],
        },
        // Everyone the site lists, by group (T-201): marking someone adds them here.
        { type: "personnel" },
        { type: "heading", level: 2, text: "Volunteer with us" },
        {
          type: "text",
          paragraphs: [
            "[How volunteers help: scanning, describing photographs, transcribing letters, and how to get in touch.]",
          ],
        },
        { type: "links", items: [{ label: "Contact us", link: to("contact") }] },
      ],
    },
    {
      id: ids.resources,
      title: "Resources",
      address: "/resources",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[Guides, links to other archives and libraries, and help for people starting their own research. Add links below.]",
          ],
        },
        {
          type: "links",
          items: [
            { label: "Our collections", link: to("collections") },
            { label: "Browse by decade", link: to("timeline") },
            { label: "Research visits", link: to("research") },
          ],
        },
      ],
    },
    {
      id: ids.donate,
      title: "Donate Materials",
      address: "/donate-materials",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "Do you have photographs, letters, maps or other items about [your town or region]? We'd like to hear from you.",
            "[What the collection accepts, and what it doesn't. Please don't bring or send items before we've talked.]",
          ],
        },
        {
          type: "form",
          kind: "donation_offer",
          intro: "Tell us about the items and we'll be in touch.",
        },
      ],
    },
    {
      id: ids.contact,
      title: "Contact",
      address: "/contact",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[Street address, city, state and postal code]",
            "[Phone number] · [Email address]",
            "[Opening days and hours]",
          ],
        },
        { type: "form", kind: "contact" },
      ],
    },
    { id: ids.reading, ...readingPage() },
  ];

  const menus: SiteMenus = {
    main: [
      { label: "Home", link: { type: "home" } },
      { label: "About", link: to("about") },
      { label: "Our Collections", link: to("collections") },
      { label: "Research", link: to("research") },
      { label: "Timeline", link: to("timeline") },
      { label: "Donate Materials", link: to("donate") },
      { label: "Contact", link: to("contact") },
    ],
    footer: [
      { label: "About", link: to("about") },
      { label: "Archivists", link: to("archivists") },
      { label: "Resources", link: to("resources") },
      { label: "Donate Materials", link: to("donate") },
      { label: "Contact", link: to("contact") },
    ],
  };

  const headerFooter: SiteHeaderFooter = {
    header: { blocks: [] },
    footer: {
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[Your organization's name] · [Street address, city, state and postal code] · [Phone number] · [Email address]",
          ],
        },
      ],
    },
  };

  return { pages: { pages }, menus, headerFooter };
}
