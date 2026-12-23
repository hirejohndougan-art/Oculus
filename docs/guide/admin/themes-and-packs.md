# Making themes and packs

<!-- Written 2026-12-14 (T-123d, N14) from autopilot/N14, where packs and the directory are "built, not merged" and may still change. Update when they merge, and when S-519 (removing a pack), S-520 (offering packs in a site's builder and inserting a preset) and S-521 (signing the directory at release) are built. -->

For people who make a look or ready-made page parts to share: a **theme** (colours, fonts, shapes and page layouts) or a **pack** (ready-made sections and widgets for the page builder). Both are one JSON file of data. Neither can hold code, markup, styles written as CSS, or a web address, and Oculus checks every file whole before it installs it: a file that breaks one rule is refused with every problem named, and nothing of it is installed.

## Who installs them

Only a **system manager** installs a theme or a pack, after entering their password again if they signed in a while ago. In the admin: **Site Design › Themes**. Themes come with **Install** buttons for the twenty designed ones and take a file through the API (`POST /api/themes`); packs are in **Packs of sections and widgets** with **Install a pack from a file**. Installing a file whose key is already installed installs it as that one's new version. Every install is in the audit trail with the file's name, version and (for a pack) its SHA-256.

Installing changes no site. A site's managers choose its theme in the design draft and publish it; a site's managers tick the packs their page builder offers (**Site Design › Themes › Ready-made sections for this site's pages**; none at first), a pack's presets are copied into a page only when someone inserts one from the builder's **Library › Packs**, and removing or updating a pack later never changes a page. **Remove**, beside an installed pack, takes it off the install after asking; it needs the same recent sign-in and is in the audit trail too. A removed pack can be installed again from its file or the directory.

## A theme file

```json
{
  "format": "oculus-theme",
  "formatVersion": 1,
  "key": "harbour",
  "name": "Harbour",
  "version": "1.0.0",
  "description": "Sea blue and sand.",
  "license": "CC0-1.0",
  "colors": { "page": "#ffffff", "text": "#1f2933", "…": "every colour role" },
  "fonts": { "heading": "lora", "body": "atkinson-hyperlegible", "mono": "ibm-plex-mono" },
  "text": { "baseSize": 18, "headingWeight": 700, "headingCase": "none", "navigationCase": "none" },
  "shape": { "corner": 4, "borderWidth": 1, "shadow": "soft", "spacing": "regular" },
  "header": { "style": "bar", "rule": "thin" },
  "footer": { "rule": "thin" },
  "layouts": { "item": "side", "collection": "list", "findingAid": "tree", "search": "list", "entity": "side", "notFound": "standard", "restricted": "standard", "password": "standard" }
}
```

- **key**: 2 to 40 lower-case letters, digits and hyphens, starting with a letter. It names the theme for good; a new version keeps it.
- **version**: three numbers, such as 1.2.0. **name** and **description**: plain words only.
- **license**: one of MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, CC0-1.0, CC-BY-4.0.
- **colors**: every colour role, each written `#` and six lower-case hex digits. The roles and the fonts Oculus bundles are listed in `packages/core/src/themes.ts` and `packages/core/src/theme-color-roles.ts`.
- **Contrast is checked** (WCAG 2.2 AA): body text on the page and on panels at least 4.5:1, links, headings, the header's and the footer's words likewise, and the edges of boxes to type in at least 3:1. A pair below that refuses the theme, naming the two roles and the ratio.
- The designed themes in `packages/core/src/starter-themes.ts` are complete examples.

## A pack file

```json
{
  "format": "oculus-pack",
  "formatVersion": 1,
  "key": "visitor-basics",
  "name": "Visitor basics",
  "version": "1.0.0",
  "description": "Sections for a page about visiting.",
  "license": "CC0-1.0",
  "layoutFormat": 1,
  "presets": [
    { "key": "opening-hours", "name": "Opening hours", "kind": "section", "node": { "…": "one section" } },
    { "key": "plan-a-visit", "name": "Plan a visit", "kind": "widget", "node": { "…": "one widget" } }
  ]
}
```

A pack holds 1 to 50 **presets**, each one ready-made **section** (with its columns, boxes and widgets) or one **widget** with its settings, written exactly as the page builder stores a page (`packages/core/src/builder-layout.ts`). The easiest way to make one: build the section in a page builder, export it from the builder's **Library** as a file, and copy its section into a preset. `directory/packs/visitor-basics.json` is a complete example. The whole file is at most 262,144 characters.

What a preset may hold:

- **Only the builder's own widgets** (headings, text, formatted text, buttons, galleries, accordions, tabs, icon lists, banners, spacers, dividers, the catalog blocks…) with only their own settings.
- **Only the theme's values for style**: colours by role (`surface`, `accent`, `text`…), sizes, spacing and corners by the theme's steps. **Custom colours and sizes (Advanced design) are refused** in a pack, even though a site with Advanced design on may use them on its own pages: a pack is made for any site.
- **Placeholder words**: text the site manager replaces, as plain text or the builder's formatted text.

What a preset may never hold, each refused with its own reason:

- HTML, an HTML entity, CSS text, or a setting named like markup or script (`html`, `css`, `class`, `src`, `onclick`…).
- **A web address of any kind**: no link, image, video or embed address. Every link is the placeholder `{ "type": "home" }`, and the site manager chooses where it goes after inserting the preset.
- **An ID of anything in someone's catalog**: a record, an image, a page, a global block. An image's or a gallery picture's `recordId` or `mediaId`, and a video's `videoId`, are left empty (`""`) and chosen after inserting.

What happens when a preset is inserted (S-520): the builder makes it from the widgets it can edit. A picture arrives empty, to be chosen. Accordions and tabs become headings with text, a gallery becomes pictures one after another, an icon list becomes a list, and a banner becomes a picture, a heading, text and a button. A preset holding a video, a film strip, a map of chosen places, an item grid, a finding-aid tree or visiting details is **left out of the Library**, because its video or record could not be chosen there. The pack still installs.

Then each preset goes through the same checks a page does before it is saved (the builder's limits and every widget's settings), and through the **accessibility check** drawn with the default theme, Reading Room: words too low in contrast on the background a preset gives them refuse the pack, naming the preset and the element; smaller problems (such as very small text) are listed as warnings when it is installed.

## Sharing one through the directory

The directory is a list of checked themes and packs kept in this repository's `directory/` folder, which every Oculus can open from **Site Design › Themes › Open the directory** and install from with one click. To add yours, open a pull request with the file (`directory/packs/<key>.json` or `directory/themes/<key>.json`) and its line in `directory/index.json` (kind, key, name, version, description, file, the file's size in bytes and its SHA-256). The checks every pull request runs (`packages/api/src/directory-folder.test.ts`) check your file exactly as a server will before installing it.

A server trusts the directory only through its index's signature, made with the publisher's update keys (`npm run release -- sign-directory`, [docs/RELEASING.md](../../RELEASING.md)), the same keys that sign Oculus's updates; it checks each file's size and SHA-256 against the signed index, and then checks the file in full again before installing it. Opening the directory is the only time the server asks GitHub for it: never in the background, and never for a visitor. A server with no update keys, or with `OCULUS_UPDATE_SOURCE=off`, has no directory; files can still be installed from the computer.
