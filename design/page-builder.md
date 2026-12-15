# The page builder: screen sketches (T-131a, D-247)

Sketches for T-131g to T-131r, against [DESIGN.md](DESIGN.md): charcoal frame, white working surfaces, one orange accent, plain sentences, React Aria controls. The builder is a full-page screen (like the wizards) so the canvas gets the width.

## The builder screen

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◂ Site Design   About us  /about      [Desktop|Tablet|Phone]  ↶ ↷  Save draft  Publish │  top bar (frame-darker)
├────────────┬─────────────────────────────────────────────┬───────────────────┤
│ Add        │                                             │ Heading           │
│ ─────────  │   ┌───────────── section ─────────────┐     │ [Content|Style|Advanced]
│ Heading    │   │  About the Archives (h2)           │     │ Text  [About the…]│
│ Text       │   │  ┌──────────┐ ┌──────────┐         │     │ Level (•)2 ( )3   │
│ Image      │   │  │ column   │ │ column   │         │     │                   │
│ Button …   │   │  └──────────┘ └──────────┘         │     │ Style: Colour     │
│ ─────────  │   └───────────────────────────────────┘     │ [Text ▾] [Heading▾]│
│ Structure  │   + Add section                             │ Size  [lg ▾] ⧉dev  │
│ ▸ Section  │                                             │                   │
│   ▸ Column │                                             │ ⚠ 1 accessibility │
│     Heading│                                             │   note            │
└────────────┴─────────────────────────────────────────────┴───────────────────┘
```

- **Top bar:** back to Site Design › Pages, the page's title and address, the device switch (T-131j), undo and redo (T-131i), Save draft and Publish (Publish lists the accessibility findings first, T-131e).
- **Left panel:** "Add" (widgets as a list of buttons with an icon and one plain line each; drag onto the canvas or press Enter to add after the selected element, T-131h) and "Structure" (the navigator: a tree with Move up / Move down, the same drag and drop by keyboard).
- **Canvas:** the page drawn as the public site draws it, the selected element outlined in the accent with its kind named above it; an empty section says "Add a widget from the left, or press Ctrl+K".
- **Element panel:** Content, Style and Advanced tabs. Style offers only the theme's choices (colour roles by name and swatch, size and spacing steps) unless the site has Advanced design on; then each control also offers "Custom…" and shows its live warning under it in the amber callout (rule, element, how to fix). The device switch beside a value marks it as differing on tablet or phone.
- **Accessibility notes** sit at the bottom of the element panel for the selected element, and in a list for the whole page behind the Publish button. Locked sites: serious findings in red say publishing waits for them; Advanced design sites: the same findings in amber, as warnings.

## Command palette (T-131k)

Ctrl/Cmd+K opens a centred dialog: one search box over commands ("Add section", "Duplicate", "Switch to phone"), elements on the page, widgets and the site's other pages. Typing a shorthand such as `section > heading + text + button*2` offers "Build this".

## Library (T-131l)

A dialog from the left panel: "Starter sections" (hero, about, collection highlight, visit and hours, contact, donate, in the site's theme) and "Saved" (the site's own saved sections and pages), each with a small preview and "Insert". Export and import as a JSON file, checked like any page.

## Advanced design setting (T-131f)

Site settings › Advanced design, system managers only: one sentence ("Lets this site use colours, sizes and spacing outside its theme."), the warning ("Choices outside the theme can make pages hard or impossible to use for people with disabilities, and the site responsible under the ADA. The builder will warn about each one, but won't stop it."), and a switch; turning it on shows the warning and an "I understand" box that must be ticked before saving. Turning it off: "Pages keep their custom values, but can't be published until each is replaced with a theme value. The builder lists them."
