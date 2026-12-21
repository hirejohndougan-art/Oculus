# Blueprint's editor in Oculus: the design (T-199a)

**Status: approved by John (2026-12-21).** Decision D-634. Source: Blueprint `45598c0` (MIT, its D-005; keep its licence notice in every copied file). Clickable mockup: https://claude.ai/artifact/9FJ8hcNZnyjcAYPcSqNa2f (private to John).

John's brief (2026-12-15): the page builder "should work just like it does on wordpress with the drag and drop" and "should match blueprints overall". It replaces T-131's builder.

## 1. What is copied, and how

- `src/editor/` (49 files) and `src/canvas.js` go to `packages/admin/src/builder/blueprint/`, file names and code kept as close to line for line as possible, so a later Blueprint fix can be carried over by a diff. The files stay `.jsx` and `.js` (`allowJs`, not type-checked); everything new around them is TypeScript.
- **One small file stands in for WordPress**, `wp.ts`, and the copied files import it in place of the `wp` global:
  - `wp.element` is React 19's own exports. Blueprint uses only ordinary hooks, `createRoot` and one old `render` call, which becomes `createRoot`.
  - `wp.i18n` (`__`, `sprintf`) reads the admin's word catalogue, so the editor can be translated like the rest of the admin.
  - `wp.apiFetch` is the adapter in part 3.
  - `wp.media` (3 uses) opens Oculus's own picker of record pictures and site pictures.
- It loads only on the builder screen, as a chunk of its own, so the admin's first download does not grow (S-546's budget).
- **Left out, with their buttons:** Generate with AI, Theme Builder and display conditions, content types, Mailchimp, "Edit in WordPress", the Control Panel, paste from a website, custom fonts and icons, custom CSS and code fields, CSS classes. Each needs WordPress, an outside service, or free HTML or CSS on a public page (refused by D-247).

## 2. How a page is stored

- **Blueprint's own format, on the page it already belongs to.** A page in the site's pages document (D-161) gets `blueprint: { v: 1, elements }` in place of `layout`: sections, columns, Boxes and widgets, with Blueprint's setting names and its `_tablet` and `_mobile` versions. Drafts, publishing, addresses, menus, revisions and who may edit all stay as they are.
- *Why not translate to today's `layout` (D-247)?* Its closed style steps cannot hold Blueprint's settings (12 column structures up to 6 columns, percent widths, per-device sizes, borders, shadows), so a page would come back different from how it was left.
- **Checked as strictly as today.** Core knows every widget's settings and each one's type. An unknown widget, setting or value is refused, not stored. Limits: 40 sections, 6 columns, 3 levels of Boxes, 300 elements a page.
- **Three values are translated where the editor meets the server,** so stored data stays safe and links do not break:
  - text (Blueprint keeps HTML) is stored as Oculus's formatted text data (T-131o), never as markup;
  - a link to a page or record is stored by its ID, so it survives a changed address and hides when the record is not public;
  - a picture is stored as a record's file or a site picture, never as a web address.

## 3. The adapter

Blueprint calls about 36 addresses. They fall into four groups:

| Group | Blueprint | Oculus |
|---|---|---|
| Save, drafts, revisions, publish check | `save`, `draft`, `autosave`, `revisions`, `publish-check` | Site Design's draft (with its version tag, so two editors cannot overwrite each other), page revisions (T-131c), the accessibility check (T-131e) |
| Drawing | `render`, `render-elements`, `kit` | one new staff route that draws given elements with the public renderer and changes nothing |
| Library, components, presets, notes | `library/*`, `presets`, `notes` | the site's builder templates (T-131l); presets and notes get small tables of their own; components wait |
| Not carried over | `ai/*`, `geocode`, `clipboard/import`, `share`, `performance` | answered "not available"; their buttons are hidden |

Every route checks the same permissions as today's builder. The adapter never touches the live site: only Publish does.

## 4. The canvas

- The page is drawn in a frame by the **public renderer**, so the canvas and the public site cannot differ. A change redraws only the element that changed.
- The frame is a staff-only page on the admin's own address, for signed-in people who may edit that site. The admin's security policy gains one entry, `frame-src 'self'`; the canvas page alone allows being framed, and only by the admin. Public pages keep refusing to be framed.
- **Blueprint writes live styles in two ways the security policy blocks** (a `<style>` tag's text in five files, and one `style="…"` in canvas.js's column picker). Both change to constructed stylesheets and `element.style`, which the policy allows. The policy is not loosened.

## 5. The drawing engine

About 4,500 lines of PHP (`class-css-generator`, `class-element-base`, `class-element-styles`, `class-common-controls`, `class-controls`, `class-document`, `class-frontend`, `class-element-validator`) are rewritten in TypeScript in `packages/core`, once, for the canvas, the public site and the server's checks. Each widget is one file: its settings, its checks and its drawing.

- Styles reach a public page as today: one stylesheet per page from its own address, written from checked values. No inline styles.
- Breakpoints are Oculus's (tablet below 64rem, phone below 48rem), and the editor's previews use the same.
- **Check:** the same page saved in Blueprint on WordPress and drawn here is compared side by side (T-199h).

## 6. Widgets in this phase

- **From Blueprint:** section, column, Box, heading, text, button group, icon list, search form (wired to Oculus search), image, spacer, divider.
- **Oculus's own, in the same widget panel:** recently added, browse by decade, collections list, forms (contact, research request, donation offer).
- **For the header and footer:** logo and site name, menu.
- **Widgets today's builder has that are not above** (gallery, video, accordion, tabs, banner, finding-aid tree, map and the rest) keep working: a page that uses one keeps it, drawn by today's code, movable and removable. Neither live site uses any (checked 2026-12-15). They become Blueprint's versions in Phase 10.

## 7. The ADA lock and Advanced design

- **Locked (the default):** color settings offer the theme's colors; text sizes, spacing and widths offer the theme's steps in place of free numbers. Serious accessibility problems stop a publish.
- **Advanced design on (system managers only):** Blueprint's full settings: custom colors, sizes, spacing, borders and shadows, within limits. Problems become warnings, shown on the element and at publish.
- Moving, editing and resizing all work from the keyboard, with screen-reader labels, as today's builder has.

## 8. Moving the existing pages

A page changes over when the switch-over runs (T-199g), not when someone opens it: every builder page, header, footer and saved template is converted, the old layout is kept as a revision, and a page that cannot be converted keeps its old layout and is named. It can be run again safely after stopping partway.

## 9. Order

T-199b, T-199d and the drawing engine, T-199c, T-199e's widgets, T-199f, T-199h, T-199g. One part at a time, each branch on the one before, all held (docs/HELD.md) and merged back to back.

## John's answers (2026-12-21)

1. **Motion: only gentle fade-ins.** An element can fade in, made with CSS alone (no script on the public page), and off for visitors who ask their device for less motion. Blueprint's scroll effects, mouse effects, tilt and looping motion are left out. Simple hover changes stay.
2. **The look: build it like the mockup.** Blueprint's toolbar tabs across the top, widgets and settings on the left, the page in the middle, Structure on the right, in Oculus's colours.
