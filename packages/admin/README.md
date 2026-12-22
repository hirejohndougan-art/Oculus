# @oculus/admin

The staff admin in the browser (D-073): React 19 on Vite 7, React Router 8,
TanStack Query 5 and React Aria Components styled with the design tokens
(`design/DESIGN.md`) through CSS Modules. Fonts are served from the admin
itself (`public/fonts`, SIL Open Font License 1.1 for the font files only,
listed in `FONTS.json`).

Today it has the sign-in screens and the frame (T-045, D-081): Login, the
code from the authenticator app (or a recovery code), setting up two-step
sign-in (QR code drawn in the browser with `uqr`, recovery codes shown once),
choosing an organization, "Forgot your password?" and choosing a new password
from a link (`/reset#<token>`), then the sidebar with the site selector and
the top bar with the person and signing out.

The item screens (T-046, D-083, `src/records/`): a site's home page lists its
item records (staff search, filters for status and record type, ordering,
pages; filters stay in the tab's memory, never in the address);
"Waiting for review" lists records sent for review for people who may
publish; the record editor builds its form from the record's template, shows
inherited values, checks fields with the server's dry run, saves with
`If-Match` (a 412 offers to reload, never overwrites), says before saving a
published record that the change goes live at once, offers the workflow moves
and Delete only where the server says the person may, and has a history panel
(view, compare, restore) for people who may read history. Leaving with unsaved
changes asks first. Confirmations appear in the page beside their control.

## Running it

- `npm run build` at the repository root builds every package, this one
  last (`dist/`). The admin's server (`npm run admin`, `packages/api`'s
  `admin-cli.ts`) serves `dist/` on `OCULUS_ADMIN_ORIGIN` with its own CSP
  (`script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'
  data:`, and on its pages the map tile provider's one host for images,
  D-640), beside the API. It needs `OCULUS_FILES_DIR`: a folder of its
  own, owned by the user it runs as and writable by that user alone (for
  example `mkdir -m 700 ~/oculus-files`), where uploaded files are kept
  (D-086).
- In development, run the admin's server with `NODE_ENV=development` on
  port 3000, `OCULUS_ORIGINS=http://localhost:5173` and
  `OCULUS_ADMIN_ORIGIN=http://localhost:5173`, then `npm run dev -w
  @oculus/admin`: Vite forwards `/api` to it on the same origin, so the
  Origin, cookie and CSRF checks run unchanged.
- Tests: the screen tests run with the rest (`npx vitest run packages/admin`,
  jsdom); `npm run e2e` at the root builds and runs Playwright against the
  built admin and a throwaway database, with Siteimprove Alfa's rules (WCAG
  A and AA, plus best practices) on every screen it passes.

## Manual accessibility checklist (WCAG 2.1 AA)

Alfa and the screen tests check names, roles, contrast and structure. These
need a person, before each release that changes a screen. Use the keyboard
alone first, then a screen reader (NVDA with Firefox or Chrome on Windows,
VoiceOver with Safari on macOS or iOS).

Keyboard (no mouse at all):

- [ ] Tab from the top of each screen: the first stop is "Skip to main
      content", and Enter on it moves focus to the form or page.
- [ ] Every control is reached in reading order, and the focus ring is
      always visible (dark blue outline), including on the site selector,
      the account button and the radio and checkbox cards.
- [ ] Login: type the address and password, Enter submits. "Forgot your
      password?" opens with Enter.
- [ ] Code screen: the code field has focus on arrival; "Use a recovery code
      instead" switches the field and focus stays sensible.
- [ ] Choosing an organization: arrow keys move between the choices, Space
      selects, Tab leaves the group.
- [ ] Set-up: the QR code is skipped; the key can be selected and copied;
      the code field and Confirm are reachable. On the recovery codes screen,
      Space ticks "I have saved these codes", then "Continue to Oculus".
- [ ] Frame: the site selector opens with Enter or Space or Alt+Down, arrows
      move, Enter chooses, Escape closes and returns focus to it. The account
      button opens its menu with Enter; arrows move; Escape closes.
- [ ] Item records: the search field, Search, the Status, Record type and
      Order selects, each title link and the page buttons are reached in
      order; Enter in the search field searches.
- [ ] Record editor: every field is reached in order and announces its label,
      "(required)", "Staff only" and its help; leaving a field with a problem
      announces it. Save, Discard, the status buttons and Delete work with
      Enter or Space. A confirmation (delete, restore, leaving with unsaved
      changes) takes focus when it opens, Tab reaches its buttons, Escape
      cancels it.
- [ ] History: each "View version", "Restore version" and the Compare selects
      are reached in order; the comparison table has a caption and headers.
- [ ] People, a person's page, Invite, Roles and the Audit trail (T-048): the
      sidebar's Administration links open with Enter; each "…" button opens
      its confirmation in the page and moves focus to it; Cancel and the
      confirm button are reached next by Tab; the re-entry form ("Confirm
      it's you") opens in place when a change asks for it.
- [ ] Nothing traps focus; nothing moves focus unexpectedly while typing.

Screen reader:

- [ ] Each screen's heading is announced and is the only h1; the page has a
      `main` landmark, and the frame a navigation landmark named "Oculus".
- [ ] Each field announces its label, whether it is required, and its help
      text; after a wrong code or password the message is announced at once
      (role alert) without moving focus.
- [ ] The QR code is announced as "QR code to add Oculus to your
      authenticator app", and the key that follows can be read character by
      character.
- [ ] The recovery codes are announced as a list of 10.
- [ ] The site selector announces its label "Site", the chosen site, and the
      organization headings inside the list.
- [ ] Signing out everywhere else announces how many sessions ended.

Zoom and reflow:

- [ ] At 200% browser zoom and at 400% (320 CSS pixels wide), nothing is cut
      off or overlaps and no sideways scrolling is needed; the sidebar wraps
      above the content.
- [ ] With the browser's default text size raised, the paragraph text grows
      (it is set in rem).
