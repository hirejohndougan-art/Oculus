/**
 * The approved starter wording for a site's legal pages (T-102, D-213 on
 * D-170): the privacy notice, the terms of use and the accessibility
 * statement of docs/LEGAL_PAGES.md, which John's attorney approved as
 * written (John, 2026-11-30 22:15 CT). The words are those of
 * LEGAL_PAGES.md sections 2 to 4, word for word; only the Markdown is
 * gone (bold markers, bullets): each becomes a page's headings and text
 * blocks, which are plain text (D-161).
 *
 * - Words in `[square brackets]` are for the organization to fill in. The
 *   Pages tab lists the ones a page still holds, and publishing refuses a
 *   legal page that still holds one of these exact placeholders (core's
 *   `LEGAL_STARTER_PLACEHOLDERS`, kept equal to this file's by a test).
 * - A block with a `feature` is one LEGAL_PAGES.md marks "Include only
 *   if": it is put in only when the site uses that feature.
 *
 * A change to this wording needs John's approval (and his attorney's), as
 * LEGAL_PAGES.md says; a change to what the public sites collect or send
 * must change both files.
 */
import { t as tr } from "../i18n";
import type { LEGAL_PAGES, PageBlock } from "./types";

export type LegalKind = (typeof LEGAL_PAGES)[number]["kind"];

/** The features some paragraphs depend on (LEGAL_PAGES.md's "Include only if"). */
export type LegalFeature = "password" | "popups" | "maps" | "forms" | "deedForm";

export const LEGAL_FEATURES: readonly { readonly id: LegalFeature; readonly label: string }[] = [
  {
    id: "password",
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_password");
    },
  },
  {
    id: "popups",
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_popups");
    },
  },
  {
    id: "maps",
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_maps");
    },
  },
  {
    id: "forms",
    // Item messages are such a form (T-196c5): every public site offers them.
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_forms");
    },
  },
  {
    id: "deedForm",
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_deedform");
    },
  },
];

interface StarterBlock {
  readonly block: PageBlock;
  readonly feature?: LegalFeature;
}

const h = (text: string, feature?: LegalFeature): StarterBlock => ({
  block: { type: "heading", level: 2, text },
  ...(feature === undefined ? {} : { feature }),
});
const t = (paragraphs: readonly string[], feature?: LegalFeature): StarterBlock => ({
  block: { type: "text", paragraphs },
  ...(feature === undefined ? {} : { feature }),
});

const PRIVACY: readonly StarterBlock[] = [
  t([
    "Last updated: [date]",
    'This notice explains what [organization name] ("we") collects when you visit [site name] at [site address], and what we do with it. We are a [kind of organization, for example "nonprofit historical society"] in [city, state or country].',
  ]),
  h("The short version"),
  t([
    "You can read and search this site without an account and without telling us who you are.",
    "This site does not use advertising, analytics services or tracking cookies, and we don't sell or rent information about visitors.",
    "We only learn who you are if you tell us, for example by sending us a form.",
  ]),
  h("What our server records when you visit"),
  t([
    "Like every website, our server receives your device's internet address (IP address), the page you asked for, and the time. We use the address for a short time to keep the site working, for example to slow down a visitor or program that sends too many requests. The server's log records the pages requested and when. [Organizations that keep web server or proxy logs with addresses: say so here, and for how long, for example \"Our hosting company also keeps access logs that include addresses for [number] days.\"]",
  ]),
  h("Cookies"),
  t(["This site sets no cookies when you simply read it."]),
  t(
    [
      "If a page or the whole site is protected by a password and you enter it, we set one cookie so you don't have to enter it again on every page. It holds a random code, nothing about you, and ends after 7 days or when the password changes.",
    ],
    "password",
  ),
  t(
    [
      "If you close an announcement box on this site, we set one small cookie that remembers it was closed, so it isn't shown to you again. It holds nothing about you and is not used for anything else.",
    ],
    "popups",
  ),
  t(["We don't use cookies for advertising or to follow you between websites."]),
  h("Maps", "maps"),
  t(
    [
      "Some pages show a map. The map's picture tiles are loaded by your browser directly from [map provider, for example \"the OpenStreetMap Foundation\"], so that provider receives your internet address and the address of our site, as any website you visit would. Its own privacy policy explains what it does with that: [link to the provider's privacy policy]. Pages without a map contact no one but us.",
    ],
    "maps",
  ),
  h("Forms you send us", "forms"),
  t(
    [
      'When you send us a form we receive what you typed: your name, your email address, your phone number if you gave one, and your message. We use it to answer you and to do what you asked. Our staff who handle enquiries can read it. We keep it for [how long, for example "two years after our last contact with you"] and then delete it, unless it becomes part of a donation\'s records (see below). To limit spam we also check how quickly a form was filled in and how many forms came from one internet address.',
    ],
    "forms",
  ),
  h("Donations and deeds of gift", "deedForm"),
  t(
    [
      "If you offer or give materials to us and fill in our deed of gift form, we keep the form you signed: your name and contact details, what you gave, the choices you made about rights and access, your signature, and the date, time and internet address it was signed from. A deed of gift is a legal record of who gave us what, so we keep it permanently as part of our collection's records. Only staff who work with donors can read it. We never publish a donor's contact details. We publish a donor's name as a credit line only as the deed says.",
    ],
    "deedForm",
  ),
  h("What is in the collections"),
  t([
    "The records, photographs and documents on this site are historical materials. Some name or show people, including people who may still be living. If something here about you or your family concerns you, please write to us at [contact email]. We will look at each request, and we can restrict or take down material where that is the right thing to do. [Organizations with a written takedown policy: link to it here.]",
  ]),
  h("Who we share information with"),
  t([
    "We don't sell information about visitors. We share it only with companies that run services for us, such as [hosting company] which hosts this site [and email provider, which delivers our email], and only so they can provide that service; or when the law requires us to.",
  ]),
  h("Your choices and rights"),
  t([
    "You can ask us what information we hold about you, ask us to correct it, or ask us to delete it. We will do so unless we need to keep it, for example a signed deed of gift. Depending on where you live, the law may give you further rights. [Attorney: add the rights that apply, for example under state privacy laws or the GDPR, and how to complain to a regulator where one exists.] To make a request, write to us at the address below.",
  ]),
  h("Children"),
  t([
    "This site is for general audiences. We don't knowingly collect personal information from children under 13 through this site. [Attorney: confirm against how the organization works with schools and families.]",
  ]),
  h("Changes to this notice"),
  t(["If we change this notice we will post the new version here and change the date at the top."]),
  h("Contact"),
  t(["[Organization name], [postal address]. Email: [contact email]. Phone: [phone]."]),
];

const TERMS: readonly StarterBlock[] = [
  t([
    "Last updated: [date]",
    "[Site name] is published by [organization name] to share its collections with researchers, students and the public. By using this site you agree to these terms.",
  ]),
  h("Using the site"),
  t([
    "You are welcome to read, search and link to this site for research, teaching, private study and enjoyment. Please don't try to break into the site, get around a password, overload it with automated requests, or use it to harm anyone. We may limit or block access that does.",
  ]),
  h("Copyright and reuse"),
  t([
    "The collection materials. Each item's page says what we know about its rights, usually with a rights statement or license. That statement, not this page, tells you what you may do with the item. Where it says the item is in the public domain or under an open license, you may reuse it as that statement allows. Where it says the item is in copyright or its status isn't known, you need the rights holder's permission to do more than the law's exceptions (such as fair use in the United States) allow. We often don't own the copyright in the materials we care for and can't give that permission ourselves.",
    'Our descriptions. [Choose one and delete the other:] The catalog descriptions on this site are released under [license, for example "CC0 1.0"]. / The catalog descriptions on this site are © [organization name]; you may quote them with credit.',
    "Finding out more. If you want to publish or reuse something and aren't sure what is allowed, write to us at [contact email]. We will tell you what we know. Deciding whether a use is lawful, and getting any permission needed, is your responsibility.",
  ]),
  h("How to credit us"),
  t(['Please credit items as: "[Item title], [identifier], [organization name]."']),
  h("If you think something shouldn't be here"),
  t([
    "We publish materials in good faith after checking what we know about rights and privacy. If you own rights in something on this site and believe we shouldn't have published it, or if material here is inaccurate or harmful to you, write to [contact email] with the address of the page, who you are and what the concern is. We will reply, and we may take the material down while we look into it. [Attorney: if the organization has a registered agent for copyright notices under 17 U.S.C. § 512, name the agent and the required contents of a notice here.]",
  ]),
  h("Historical materials and language"),
  t([
    "Our collections record the past. Some materials show or describe people in ways that are offensive or harmful, or use words we would not use today. We keep and share them as evidence of history; that is not agreement with what they say. Descriptions written long ago may also use outdated words, and we correct them as we find them. Tell us if you see one.",
  ]),
  h("Accuracy"),
  t([
    "We describe our collections as carefully as we can, but descriptions can be wrong or incomplete, and the site may be unavailable from time to time. The site and its content are provided as they are, without warranties of any kind, as far as the law allows. [Attorney: add or adjust the disclaimer and limit of liability for the organization's state.]",
  ]),
  h("Things you send us"),
  t([
    "If you send us a correction, a comment or an offer of materials through a form, you agree that we may use what you wrote to improve our records and to reply to you. Sending an offer doesn't make a donation: nothing is given until we both sign a deed of gift.",
  ]),
  h("Links to other sites"),
  t([
    "This site links to other websites we think are useful. We don't control them and aren't responsible for what they say or do.",
  ]),
  h("Changes and governing law"),
  t([
    "We may change these terms; the date at the top shows when. These terms are governed by the law of [state or country]. [Attorney: confirm, and add a venue clause if wanted.]",
  ]),
  h("Contact"),
  t(["[Organization name], [postal address]. Email: [contact email]."]),
];

const ACCESSIBILITY: readonly StarterBlock[] = [
  t([
    "Last updated: [date]",
    "[Organization name] wants everyone to be able to use [site name], including people who use screen readers, keyboards, voice control, magnification or their own colours and text sizes.",
  ]),
  h("What we aim for"),
  t([
    "We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA. [Choose one:] We believe this site meets that level except as listed below. / This site partly meets that level; the parts that don't are listed below.",
  ]),
  h("How this site is built to help"),
  t([
    'Every page can be used with a keyboard alone, with a visible focus marker and a "Skip to the main content" link.',
    "Pages are readable without scripts.",
    "The site's colours are checked for contrast before a design is published.",
    "Pages use headings, landmarks and labels that screen readers announce.",
    "Images that carry meaning have a text description. [Remove this line if the list below says otherwise.]",
  ]),
  h("What we know doesn't work well yet"),
  t([
    "[List honestly what applies. Common ones for archives:]",
    "Scanned documents and photographs. Many items are images of handwritten or printed pages. Where we have a transcription or description it is on the item's page, but many items don't have one yet, so their content isn't available to screen readers. We add transcriptions as we can; tell us which items you need and we will put them first.",
    "Older PDF files may not be tagged for screen readers.",
  ]),
  t(
    [
      "Maps show places as pins on a picture; the same places are listed as text links under each map.",
    ],
    "maps",
  ),
  t([
    "Audio and video [may not all have captions or transcripts yet].",
    "[Anything else found in testing.]",
  ]),
  h("How we tested"),
  t([
    'We last checked this site on [date] by [how, for example "running automated checks on each kind of page and trying the main tasks with a keyboard and a screen reader"]. [If an outside person or firm tested it, say who.]',
  ]),
  h("Tell us about a problem, or ask for another format"),
  t([
    "If you can't use part of this site, or need something from our collections in another format (for example a transcription, larger print, or a description read to you), write to [contact name or role] at [contact email] or call [phone]. Tell us the address of the page and what went wrong. We aim to reply within [number] working days.",
  ]),
  h("If you aren't satisfied with our reply"),
  t([
    "[Attorney: say here what applies to the organization, for example a complaint to the organization's director, and any enforcement body where the law names one (in the United States, the Department of Justice for bodies covered by the ADA's Title II rule, or the funding agency for Section 504; in the EU and UK, the national enforcement body).]",
  ]),
];

const STARTERS: Readonly<Record<LegalKind, readonly StarterBlock[]>> = {
  privacy: PRIVACY,
  terms: TERMS,
  accessibility: ACCESSIBILITY,
};

/** Every block of a starter, whatever the features (for tests and the placeholder list). */
export function allStarterBlocks(kind: LegalKind): readonly PageBlock[] {
  return STARTERS[kind].map((s) => s.block);
}

/** The starter's blocks for a site that uses `features`: "Include only if" blocks only for those. */
export function legalStarterBlocks(
  kind: LegalKind,
  features: ReadonlySet<LegalFeature>,
): readonly PageBlock[] {
  return STARTERS[kind]
    .filter((s) => s.feature === undefined || features.has(s.feature))
    .map((s) => s.block);
}

/** The features a starter has "Include only if" blocks for, in LEGAL_FEATURES order. */
export function starterFeatures(kind: LegalKind): readonly LegalFeature[] {
  const used = new Set(STARTERS[kind].flatMap((s) => (s.feature === undefined ? [] : [s.feature])));
  return LEGAL_FEATURES.map((f) => f.id).filter((id) => used.has(id));
}

/**
 * The bracketed spans in `text`, each with its brackets, in the order they
 * open: an outer one before those it holds (a placeholder may hold
 * another, as the log line's "[number]" does). `outer` keeps only the
 * outermost.
 */
export function bracketsIn(text: string, outer = false): readonly string[] {
  const found: { at: number; span: string }[] = [];
  const open: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === "[") open.push(i);
    else if (c === "]" && open.length > 0) {
      const at = open.pop() ?? 0;
      if (!outer || open.length === 0) found.push({ at, span: text.slice(at, i + 1) });
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.span);
}

/** Every distinct bracketed placeholder in every starter, in order. */
export function starterPlaceholders(): readonly string[] {
  const seen = new Set<string>();
  for (const kind of Object.keys(STARTERS) as LegalKind[]) {
    for (const block of allStarterBlocks(kind)) {
      const texts =
        block.type === "heading" ? [block.text] : block.type === "text" ? block.paragraphs : [];
      for (const text of texts) for (const b of bracketsIn(text)) seen.add(b);
    }
  }
  return [...seen];
}
