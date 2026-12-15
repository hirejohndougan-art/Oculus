# The page builder

<!-- Written 2026-12-14 (T-131s) on the page builder's branch, before it is merged or reviewed: it may still change. The simple page editor described in part 5 stays until the switch-over (T-131u). Update this page when they merge. -->

The page builder lays out a site's own pages, and its header and footer, by dragging sections, columns and widgets onto the page and seeing them as visitors will. It is for the people who manage a site, and system managers; anyone else is told that only the site's managers can build its pages. What a page holds is still checked data: there is no free HTML, no custom CSS and no scripts on a public page, and every picture needs a description in words. Read [part 5](the-public-site-design.md) first for drafts, publishing and the rest of Design.

## Opening it

- **A page:** in Design › **Pages**, a saved page built in the builder says "This page is built in the page builder" with **Open in the page builder**. A page still on the simple editor offers **Switch this page to the builder** when you open it there: its blocks come with it.
- **From the site:** on one of the site's pages, the edit bar's **Edit page** opens the builder for a page built in it.
- **The header and footer:** in Design › **Headers and Footers**, **Build the header in the page builder** (or the footer). Once built, the site draws that part from the builder; the old blocks stay saved underneath.
- **Back to Pages** leaves the builder. Changes you haven't saved are marked **Changes not saved**.

## The screen

- **Left: Add and structure.** **Add** has new sections (one to four columns), a **Box**, and the **Widgets**. **Structure** is the page as a tree: choose anything in it, and drag its handle (or use the keyboard) to move it.
- **Middle: the page,** as the chosen device shows it. Click an element to choose it; drag widgets in from the left, and drag the edge between two columns to change their widths (columns are counted in twelfths of the row).
- **Right: the chosen element,** with three tabs: **Content** (its words, links and pictures), **Style** (colours, sizes, spacing, alignment, from the theme) and **Advanced** (hiding it on a device, and the like). **Move up**, **Move down** and **Remove** are there too.

A page holds up to 40 sections and 300 elements; a section up to 4 columns; boxes go 3 deep. A **Box** lays out what it holds in a row, a column or a grid (up to 6 grid columns).

## Widgets

Heading, Text, **Formatted text** (bold, italic and links, nothing else), Links, a record's image, a site image, the catalog's widgets (search box, browse facets, item grid, finding-aid tree, featured item, recent additions, collections and the theme's own), a **Global block**, and the builder's own: **Button**, **Spacer**, **Divider**, **Image gallery** (up to 24 pictures), **Video**, **Accordion**, **Tabs** (up to 8), **Icon list** and **Banner with a picture**. The header and footer also have **Logo and site name**, **Menu** and **Search the site**.

- A **Video** is a YouTube or Vimeo video, given by its ID, with a title. Visitors see "Play the video" and the player loads only when they open it (YouTube's privacy-enhanced address). Give it a link to its captions and transcript if it has spoken words.
- A link to a record shows only while the record is public on this site; a link to a page shows only once that page is published.

## Phones and tablets

**Preview on** switches between Desktop, Tablet and Phone. A change you make while a smaller device is shown applies only to it, and the field says "Different on the Phone" (or the Tablet); a field left alone says "Same as on the Desktop". Columns can have their own widths on each device, and **Hide on the Phone** (or Tablet, or Desktop) hides an element there.

## The library, starters and files

**Library** has **Starter sections** (Welcome banner, About us, From the collection, Visit and hours, Contact, Offer a donation) and what this site has saved: **Save the chosen section** or **Save the whole page** under a name, then **Insert** it on any of the site's pages. **Export** writes a section or page to a file and **Import a file** reads one back (up to 1 MB), checked like everything else: a file can't bring in anything a page couldn't hold.

## Undo, copy and the keyboard

The builder keeps the last 100 changes. **Keyboard shortcuts** (or Shift+?) lists them; Ctrl is Cmd on a Mac:

| Keys | Does |
|---|---|
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y | Undo, redo |
| Ctrl+C, Ctrl+V, Ctrl+D | Copy, paste, duplicate the chosen element |
| Ctrl+Alt+C, Ctrl+Alt+V | Copy its style, paste the style onto another element |
| Delete | Remove the chosen element |
| Alt+Up, Alt+Down | Move it up or down |
| Ctrl+S | Save the draft |
| Ctrl+K | **Find a command**: a command, a widget, an element on the page or another page |

Right-click an element for the same actions. In **Find a command** you can also type a shorthand that builds several elements at once, such as `section > heading + text*2` (a section holding a heading and two text widgets).

## Saving and publishing

**Save draft** keeps the page in the site's draft; visitors see nothing until **Publish**. Publishing runs the accessibility check (text contrast on its real background, heading order, picture descriptions, link and button names, target sizes, motion). With Advanced design off, a serious problem stops the publish until it is fixed; lesser ones are listed with **Go back and fix them** or **Publish anyway**, as in the rest of Design.

## Accessibility, and Advanced design

Every choice in the Style tab comes from the site's theme, whose colours already pass the contrast check (WCAG 2.2 AA). This keeps the site's pages in step with the ADA by default.

A system manager can turn on **Advanced design** for a site, in **Site settings**. It unlocks **Custom…** in the Style tab: your own colours (as #rrggbb), text sizes, spacing and widths, within limits. Nothing else: still no HTML, CSS or scripts.

- With it on, serious problems no longer stop a publish: they become warnings. **The builder checks the page as you work**. The Style tab lists every problem on the chosen element on the device shown: which rule, which element, and how to fix it (for example text too pale on its background). Publishing checks again. The builder warns but doesn't stop you, so someone must check every warning.
- Site managers see whether it is on but can't change it. Turning it on asks the system manager to confirm they understand; turning it on or off is in the audit trail.
- **Turned off again,** pages keep their custom values, but a page holding one can't be published until each is replaced with one of the theme's values. The builder lists them.

## Drop-down menus

In Design › **Menus**, a main-menu item can open a drop-down of up to 12 links. **Into the drop-down above** puts a link under the item above it; **Out of the drop-down** takes it back out. Tick **Only a heading for its drop-down** for an item that only opens its drop-down and goes nowhere itself. The **order** list under the menu lets you drag items, onto another to nest them or out to un-nest, all also by keyboard. The footer menu stays a flat list.

On the site, a drop-down opens by click, tap, Enter or Space, and on a wide screen also when the pointer rests on it; on a phone it opens as a list inside the menu. A drop-down whose links are all hidden (records not public yet) is shown as a plain link, or not at all.
