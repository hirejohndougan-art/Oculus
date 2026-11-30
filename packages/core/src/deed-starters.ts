/**
 * The shared clause library and the nine starter deed templates (T-069b,
 * D-139), as data: docs/DEED_TEMPLATES.md §2 and §3, worded as there.
 *
 * NOT LEGAL ADVICE. The wording was written for Oculus from common
 * archival practice (the brief's sources). Starters ship as **draft**: an
 * organization copies one, has its own attorney review the wording, and
 * approves its own copy before any donor sees it (the brief, §4; T-069c).
 * Bracketed notes such as "[Attorney: …]" mark wording the attorney must
 * supply; they block nothing here, but no organization should approve a
 * copy that still holds one (T-069c shows them).
 *
 * Every starter passes `validateDeedTemplate` and `deedApprovalProblems`
 * (deed-starters.test.ts), so a copy can be approved once it is reviewed.
 */
type Block = Record<string, unknown>;

/** Freezes a value and everything in it, so no caller's edit changes a starter for everyone. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}
interface Section {
  id: string;
  title: string;
  staffOnly?: true;
  blocks: Block[];
}

// ---------------------------------------------------------------------------
// Small builders for the blocks the starters use

function text(id: string, body: string, clause?: string): Block {
  return { id, type: "text", text: body, ...(clause === undefined ? {} : { clause }) };
}

function agreement(id: string, body: string, required = true, clause?: string): Block {
  return {
    id,
    type: "agreement",
    text: body,
    required,
    ...(clause === undefined ? {} : { clause }),
  };
}

function choice(
  id: string,
  label: string,
  options: readonly (readonly [string, string])[],
  extra: Block = {},
): Block {
  return {
    id,
    type: "singleChoice",
    label,
    required: true,
    options: options.map(([optionId, optionLabel]) => ({ id: optionId, label: optionLabel })),
    ...extra,
  };
}

function signature(
  id: string,
  label: string,
  signer: string,
  required: boolean,
  extra: Block = {},
): Block {
  return { id, type: "signature", label, signer, required, allowTyped: true, ...extra };
}

// ---------------------------------------------------------------------------
// The shared clause library (§2)

const ELECTRONIC_SIGNATURE_CONSENT =
  "I agree to sign this form electronically. My electronic signature has the same effect as signing on paper. I can ask {{organization.name}} for a paper copy at any time.";
const OWNERSHIP =
  "I own the materials described in this form, or I am authorized to give them, and to my knowledge no one else has a claim to them.";
const APPRAISAL_AND_TAXES =
  "{{organization.name}} cannot appraise gifts or give tax advice. If you plan to claim a tax deduction, please talk to your tax advisor. The IRS generally asks donors to file Form 8283 when they claim more than $500 for donated property, and a qualified appraisal when the claim is over $5,000; check the IRS's current rules. We're happy to sign Form 8283 to confirm we received your gift.";
const ITEMS_WE_DONT_KEEP_LEAD =
  "Sometimes a gift includes items that don't fit our collection, such as duplicates or items outside our area.";
const USE_DIGITIZATION_DISPLAY =
  "{{organization.name}} may preserve, describe, copy, digitize and display the materials, in its buildings, in print and online, for research, education and exhibitions, subject to any restriction chosen above. It may decide how and when to display them and doesn't promise permanent display.";
const IF_THE_ORGANIZATION_CLOSES =
  "If {{organization.name}} ever can't care for the materials, it will transfer them to another nonprofit historical society, archive, library or museum that will.";
const LATER_ADDITIONS =
  "Materials I give later may be added under the terms of this deed, if we both agree in writing.";
const BINDING_ON_HEIRS = "This agreement binds me and my heirs, executors and successors.";
const ACCEPTANCE_LABEL =
  "Accepted for {{organization.name}} by {{representative.name}}, {{representative.title}}";

const RESTRICTION_OPTIONS: readonly (readonly [string, string])[] = [
  ["none", "No restrictions: the materials may be made available to the public."],
  ["closed-until", "Closed to the public until a date"],
  ["staff-and-researchers", "Available to staff and researchers only, not shown online."],
  ["other", "Other restriction, to be agreed with staff"],
];

/** The restriction choice, its date and its "other" answer (§2, "Restrictions"). */
function restrictions(extraOptions: readonly (readonly [string, string])[] = []): Block[] {
  return [
    choice("restriction", "Restrictions", [...RESTRICTION_OPTIONS, ...extraOptions], {
      clause: "restrictions",
      linkTo: "accession.restriction",
    }),
    {
      id: "closed-until-date",
      type: "date",
      label: "Closed to the public until",
      required: true,
      showIf: { block: "restriction", is: ["closed-until"] },
      linkTo: "accession.closedUntil",
    },
    {
      id: "restriction-other",
      type: "longAnswer",
      label: "The restriction you'd like",
      required: true,
      maxLength: 2000,
      showIf: { block: "restriction", is: ["other"] },
    },
  ];
}

/** "Items we don't keep" (§2). */
function itemsWeDontKeep(): Block[] {
  return [
    text("disposal-lead", ITEMS_WE_DONT_KEEP_LEAD),
    choice(
      "disposal",
      "If that happens, I'd like {{organization.name}} to:",
      [
        ["return", "Return them to me (I'll keep my contact details up to date)."],
        ["offer", "Offer them to another historical society, library or museum."],
        ["dispose", "Dispose of them as it sees fit."],
      ],
      { clause: "items-we-dont-keep", linkTo: "accession.disposal" },
    ),
  ];
}

const useDigitizationDisplay = () =>
  text("use-digitization-display", USE_DIGITIZATION_DISPLAY, "use-digitization-display");
const ifTheOrganizationCloses = () =>
  text("if-the-organization-closes", IF_THE_ORGANIZATION_CLOSES, "if-the-organization-closes");
const laterAdditions = (body = LATER_ADDITIONS, showIf?: Block) => ({
  ...text("later-additions", body, "later-additions"),
  ...(showIf === undefined ? {} : { showIf }),
});
const bindingOnHeirs = () => text("binding-on-heirs", BINDING_ON_HEIRS, "binding-on-heirs");
const appraisalAndTaxes = () =>
  text("appraisal-and-taxes", APPRAISAL_AND_TAXES, "appraisal-and-taxes");
const ownership = () => agreement("ownership", OWNERSHIP, true, "ownership");
const consent = () =>
  agreement(
    "electronic-signature-consent",
    ELECTRONIC_SIGNATURE_CONSENT,
    true,
    "electronic-signature-consent",
  );
const acceptance = () =>
  signature("acceptance", ACCEPTANCE_LABEL, "representative", false, { clause: "acceptance" });

/**
 * The clause library (§2) as the builder offers it (T-069e): each clause's
 * blocks, inserted as they are (with these IDs) into a template.
 */
export const DEED_CLAUSE_LIBRARY: Readonly<
  Record<string, { readonly title: string; readonly blocks: readonly Block[] }>
> = deepFreeze({
  "electronic-signature-consent": { title: "Electronic signature consent", blocks: [consent()] },
  ownership: { title: "Ownership", blocks: [ownership()] },
  "appraisal-and-taxes": { title: "Appraisal and taxes", blocks: [appraisalAndTaxes()] },
  restrictions: { title: "Restrictions", blocks: restrictions() },
  "items-we-dont-keep": { title: "Items we don't keep", blocks: itemsWeDontKeep() },
  "use-digitization-display": {
    title: "Use, digitization and display",
    blocks: [useDigitizationDisplay()],
  },
  "if-the-organization-closes": {
    title: "If the organization closes",
    blocks: [ifTheOrganizationCloses()],
  },
  "later-additions": { title: "Later additions", blocks: [laterAdditions()] },
  "binding-on-heirs": { title: "Binding on heirs", blocks: [bindingOnHeirs()] },
  acceptance: { title: "Acceptance", blocks: [acceptance()] },
});

// ---------------------------------------------------------------------------
// Sections the starters share

function aboutYou(withAddress = true): Section {
  return {
    id: "about-you",
    title: "About you",
    blocks: [
      { id: "donor-name", type: "name", label: "Your name", required: true, linkTo: "donor.name" },
      ...(withAddress
        ? [
            {
              id: "donor-address",
              type: "address",
              label: "Your address",
              required: true,
              addressFormat: "free",
              linkTo: "donor.address",
            },
          ]
        : []),
      {
        id: "donor-email",
        type: "email",
        label: "Your email",
        required: false,
        linkTo: "donor.email",
      },
      {
        id: "donor-phone",
        type: "phone",
        label: "Your phone",
        required: false,
        phoneFormat: "international",
        linkTo: "donor.phone",
      },
    ],
  };
}

function staffOnly(): Section {
  return {
    id: "staff-only",
    title: "Staff only",
    staffOnly: true,
    blocks: [
      {
        id: "accession-number",
        type: "shortAnswer",
        label: "Accession number",
        required: false,
        maxLength: 100,
      },
      {
        id: "received-by",
        type: "shortAnswer",
        label: "Received by",
        required: false,
        maxLength: 200,
      },
      { id: "date-received", type: "date", label: "Date received", required: false },
      { id: "staff-notes", type: "longAnswer", label: "Notes", required: false, maxLength: 5000 },
    ],
  };
}

function items(columns: readonly string[], label = "What you're giving"): Block {
  return {
    id: "items",
    type: "itemList",
    label,
    required: true,
    columns: [...columns],
    linkTo: "accession.materials",
  };
}

const photos = (label = "Photos of the items (optional)"): Block => ({
  id: "photos",
  type: "file",
  label,
  required: false,
});

const GIFT =
  "I, {{donor.name}}, give to {{organization.name}}, permanently and without conditions except those in this form, all my rights, title and interest in the materials described above.";
const COPYRIGHT_TRANSFER =
  "I also transfer to {{organization.name}} any copyright I hold in these materials. I understand that I may not hold copyright in everything (for example, photographs taken by someone else, or published items), and that {{organization.name}} will respect the rights of others.";

/** §3.2's copyright choice (the donor keeps copyright and gives a license). */
function keepCopyright(id = "copyright", showIf?: Block): Block[] {
  return [
    choice(
      id,
      "Copyright",
      [
        [
          "license",
          "I keep the copyright and give {{organization.name}} a permanent, non-exclusive, royalty-free license to copy, publish, display and share the materials, online and in print, for non-commercial research, education and exhibition.",
        ],
        [
          "license-cc-by-nc",
          "I keep the copyright and give the same license, and also allow anyone to reuse the materials under a Creative Commons Attribution-NonCommercial license (CC BY-NC 4.0).",
        ],
        [
          "ask-first",
          "I keep the copyright, and {{organization.name}} must ask me (or my heirs) before publishing copies.",
        ],
      ],
      { linkTo: "accession.rights", ...(showIf === undefined ? {} : { showIf }) },
    ),
    {
      id: `${id}-contact`,
      type: "longAnswer",
      label: "How to reach me or my heirs",
      required: true,
      maxLength: 2000,
      showIf: { block: id, is: ["ask-first"] },
    },
  ];
}

function template(title: string, sections: Section[], extra: Block = {}): Block {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title,
    language: "en",
    ...extra,
    sections,
  };
}

// ---------------------------------------------------------------------------
// The nine starters (§3)

const standardDeed = template("Deed of gift (gift and copyright)", [
  aboutYou(),
  {
    id: "the-materials",
    title: "What you're giving",
    blocks: [
      items(["description", "quantity", "date", "condition"]),
      {
        id: "provenance",
        type: "longAnswer",
        label: "How did these come to you? (optional)",
        required: false,
        maxLength: 5000,
      },
      photos(),
    ],
  },
  { id: "the-gift", title: "The gift", blocks: [text("gift", GIFT)] },
  {
    id: "copyright-section",
    title: "Copyright",
    blocks: [text("copyright-transfer", COPYRIGHT_TRANSFER)],
  },
  {
    id: "terms",
    title: "Terms",
    blocks: [
      ...restrictions(),
      ...itemsWeDontKeep(),
      useDigitizationDisplay(),
      ifTheOrganizationCloses(),
      laterAdditions(),
      bindingOnHeirs(),
    ],
  },
  { id: "taxes", title: "Appraisal and taxes", blocks: [appraisalAndTaxes()] },
  { id: "agreements", title: "Agreements", blocks: [ownership(), consent()] },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [
      signature("donor-signature", "Donor's signature", "donor", true),
      signature(
        "second-donor-signature",
        "Second donor's signature (for joint owners, optional)",
        "secondDonor",
        false,
      ),
      acceptance(),
    ],
  },
  staffOnly(),
]);

const donorKeepsCopyright = template("Deed of gift, donor keeps copyright", [
  aboutYou(),
  {
    id: "the-materials",
    title: "What you're giving",
    blocks: [
      items(["description", "quantity", "date", "condition"]),
      {
        id: "provenance",
        type: "longAnswer",
        label: "How did these come to you? (optional)",
        required: false,
        maxLength: 5000,
      },
      photos(),
    ],
  },
  { id: "the-gift", title: "The gift", blocks: [text("gift", GIFT)] },
  {
    id: "copyright-section",
    title: "Copyright",
    blocks: [
      ...keepCopyright(),
      {
        id: "copyright-heirs",
        type: "longAnswer",
        label: "When I die, my copyright passes to: (optional)",
        required: false,
        maxLength: 2000,
      },
    ],
  },
  {
    id: "terms",
    title: "Terms",
    blocks: [
      ...restrictions(),
      ...itemsWeDontKeep(),
      useDigitizationDisplay(),
      ifTheOrganizationCloses(),
      laterAdditions(),
      bindingOnHeirs(),
    ],
  },
  { id: "taxes", title: "Appraisal and taxes", blocks: [appraisalAndTaxes()] },
  { id: "agreements", title: "Agreements", blocks: [ownership(), consent()] },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [
      signature("donor-signature", "Donor's signature", "donor", true),
      signature(
        "second-donor-signature",
        "Second donor's signature (for joint owners, optional)",
        "secondDonor",
        false,
      ),
      acceptance(),
    ],
  },
  staffOnly(),
]);

const photographsAndRecordings = template("Deed of gift: photographs, film and recordings", [
  aboutYou(),
  {
    id: "the-materials",
    title: "What you're giving",
    blocks: [
      items(["description", "format", "quantity", "dateRange", "creator"]),
      {
        id: "people-shown",
        type: "longAnswer",
        label: "Who are the people shown? (optional)",
        required: false,
        maxLength: 5000,
      },
      photos(),
    ],
  },
  { id: "the-gift", title: "The gift", blocks: [text("gift", GIFT)] },
  {
    id: "copyright-section",
    title: "Copyright",
    blocks: [
      choice("made-them", "Did you take or make these yourself?", [
        ["yes-all", "Yes, all of them"],
        ["some", "Some of them"],
        ["no", "No"],
        ["dont-know", "I don't know"],
      ]),
      ...keepCopyright("copyright", { block: "made-them", is: ["yes-all", "some"] }),
      {
        ...text(
          "copyright-others",
          "The copyright in these materials belongs to whoever made them. {{organization.name}} will respect the rights of others.",
        ),
        showIf: { block: "made-them", isNot: ["yes-all", "some"] },
      },
      agreement(
        "living-people",
        "Some of these may show people who are still living. I'd like {{organization.name}} to check with me before putting any of them online.",
        false,
      ),
    ],
  },
  {
    id: "terms",
    title: "Terms",
    blocks: [
      ...restrictions(),
      ...itemsWeDontKeep(),
      useDigitizationDisplay(),
      ifTheOrganizationCloses(),
      laterAdditions(),
      bindingOnHeirs(),
    ],
  },
  { id: "taxes", title: "Appraisal and taxes", blocks: [appraisalAndTaxes()] },
  { id: "agreements", title: "Agreements", blocks: [ownership(), consent()] },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [
      signature("donor-signature", "Donor's signature", "donor", true),
      signature(
        "second-donor-signature",
        "Second donor's signature (for joint owners, optional)",
        "secondDonor",
        false,
      ),
      acceptance(),
    ],
  },
  staffOnly(),
]);

const oralHistoryNarrator = template("Oral history release (narrator)", [
  aboutYou(),
  {
    id: "the-interview",
    title: "The interview",
    blocks: [
      text(
        "interview-note",
        "Staff fill these in before sending the form; please correct anything that's wrong.",
      ),
      { id: "project", type: "shortAnswer", label: "Project name", required: true, maxLength: 200 },
      {
        id: "interview-dates",
        type: "shortAnswer",
        label: "Date or dates of the interview",
        required: true,
        maxLength: 200,
      },
      {
        id: "interviewer",
        type: "shortAnswer",
        label: "Interviewer's name",
        required: true,
        maxLength: 200,
      },
      {
        id: "interview-place",
        type: "shortAnswer",
        label: "Place",
        required: false,
        maxLength: 200,
      },
    ],
  },
  {
    id: "rights",
    title: "Rights",
    blocks: [
      choice(
        "copyright",
        "Rights in my interview",
        [
          [
            "transfer",
            "I transfer the copyright in my interview (recording and transcript) to {{organization.name}}, which gives me back a non-exclusive license to use my own interview however I like.",
          ],
          [
            "license",
            "I keep the copyright and give {{organization.name}} a permanent, non-exclusive license to preserve, transcribe, publish and share my interview for research and education.",
          ],
          [
            "public-domain",
            "I dedicate my interview to the public domain (CC0), so anyone may use it.",
          ],
        ],
        { linkTo: "accession.rights" },
      ),
    ],
  },
  {
    id: "review",
    title: "Your review",
    blocks: [
      agreement(
        "review-offered",
        "I've been offered the chance to review the transcript before it's shared.",
      ),
      agreement("review-wanted", "I'd like to review the transcript before it's shared.", false),
    ],
  },
  {
    id: "restrictions-section",
    title: "Restrictions",
    blocks: restrictions([
      [
        "recording-after-death",
        "The recording itself may not be published until after my death; the transcript may be.",
      ],
    ]),
  },
  {
    id: "understanding",
    title: "Understanding",
    blocks: [
      text(
        "voluntary",
        "Taking part is voluntary. I can stop the interview, skip any question, and ask for parts to be closed. My interview will be kept permanently by {{organization.name}} and may be shared with researchers and the public as I've chosen above.",
      ),
      bindingOnHeirs(),
      consent(),
    ],
  },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [signature("narrator-signature", "Narrator's signature", "donor", true), acceptance()],
  },
  staffOnly(),
]);

const oralHistoryInterviewer = template("Oral history release (interviewer)", [
  aboutYou(false),
  {
    id: "the-interviews",
    title: "The interviews",
    blocks: [
      { id: "project", type: "shortAnswer", label: "Project name", required: true, maxLength: 200 },
      {
        id: "interviews",
        type: "itemList",
        label: "The interviews (narrator and date)",
        required: true,
        columns: ["description", "date"],
        linkTo: "accession.materials",
      },
    ],
  },
  {
    id: "rights",
    title: "Rights",
    blocks: [
      choice(
        "copyright",
        "Rights in these interviews",
        [
          [
            "transfer",
            "I transfer to {{organization.name}} any copyright I hold in these interviews, their recordings, transcripts and my notes.",
          ],
          [
            "license",
            "I keep the copyright and give {{organization.name}} a permanent, non-exclusive, royalty-free license to copy, publish, display and share the interviews, online and in print, for non-commercial research, education and exhibition.",
          ],
        ],
        { linkTo: "accession.rights" },
      ),
      agreement("explained", "I explained the narrator's choices to them before the interview."),
      consent(),
    ],
  },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [
      signature("interviewer-signature", "Interviewer's signature", "interviewer", true),
      acceptance(),
    ],
  },
  staffOnly(),
]);

const organizationRecords = template("Deed of gift: organization records", [
  {
    id: "about-the-organization",
    title: "About the organization",
    blocks: [
      // The organization is the donor on the accession; the person signing is not.
      {
        id: "organization-name",
        type: "name",
        label: "The organization's name",
        required: true,
        linkTo: "donor.name",
      },
      {
        id: "donor-address",
        type: "address",
        label: "The organization's address",
        required: true,
        addressFormat: "free",
        linkTo: "donor.address",
      },
      {
        id: "signer-name",
        type: "name",
        label: "Your name (the person signing)",
        required: true,
      },
      {
        id: "signer-title",
        type: "shortAnswer",
        label: "Your title",
        required: true,
        maxLength: 200,
      },
      {
        id: "donor-email",
        type: "email",
        label: "Your email",
        required: false,
        linkTo: "donor.email",
      },
      {
        id: "donor-phone",
        type: "phone",
        label: "Your phone",
        required: false,
        phoneFormat: "international",
        linkTo: "donor.phone",
      },
    ],
  },
  {
    id: "authority",
    title: "Authority",
    blocks: [
      agreement(
        "authorized",
        "I am authorized by the organization to give these records and sign this deed.",
      ),
      {
        id: "authority-document",
        type: "file",
        label: "Board minute or letter authorizing the gift (optional)",
        required: false,
      },
    ],
  },
  {
    id: "the-records",
    title: "What you're giving",
    blocks: [
      items(["description", "dateRange", "quantity"]),
      choice("more-later", "Will the organization send more records later?", [
        ["yes", "Yes"],
        ["no", "No"],
      ]),
      laterAdditions(
        "Records the organization sends later will be added under the terms of this deed, as a standing agreement for future transfers, unless either of us asks in writing to agree new terms.",
        { block: "more-later", is: ["yes"] },
      ),
    ],
  },
  {
    id: "the-gift",
    title: "Gift and copyright",
    blocks: [
      text(
        "gift",
        "The organization gives to {{organization.name}}, permanently and without conditions except those in this form, all its rights, title and interest in the records described above.",
      ),
      text(
        "copyright-transfer",
        "The organization also transfers to {{organization.name}} any copyright it holds in these records. It may not hold copyright in everything (for example, items created by others, or published items), and {{organization.name}} will respect the rights of others.",
      ),
    ],
  },
  {
    id: "access",
    title: "Access",
    blocks: [
      ...restrictions(),
      {
        id: "private-records",
        type: "longAnswer",
        label:
          "Some records may hold private information about members or staff (for example, personnel or membership files). Please list any to be closed, and for how long.",
        required: false,
        maxLength: 5000,
      },
    ],
  },
  {
    id: "terms",
    title: "Terms",
    blocks: [
      ...itemsWeDontKeep(),
      useDigitizationDisplay(),
      ifTheOrganizationCloses(),
      appraisalAndTaxes(),
      consent(),
    ],
  },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [
      signature(
        "officer-signature",
        "Signature of the organization's authorized officer",
        "officer",
        true,
      ),
      signature(
        "second-officer-signature",
        "Second officer's signature (optional)",
        "secondDonor",
        false,
      ),
      acceptance(),
    ],
  },
  staffOnly(),
]);

const digitalFiles = template("Deed of gift: digital files and email", [
  aboutYou(),
  {
    id: "the-files",
    title: "What you're giving",
    blocks: [
      {
        id: "where",
        type: "multipleChoice",
        label: "Where are the files?",
        required: true,
        options: [
          { id: "computer", label: "A computer" },
          { id: "drive", label: "A drive" },
          { id: "phone", label: "A phone" },
          { id: "cloud", label: "A cloud account" },
          { id: "email", label: "An email account" },
        ],
      },
      {
        id: "how-many",
        type: "shortAnswer",
        label: "Roughly how many files",
        required: false,
        maxLength: 200,
      },
      {
        id: "file-dates",
        type: "shortAnswer",
        label: "Date range",
        required: false,
        maxLength: 200,
      },
      {
        id: "file-types",
        type: "shortAnswer",
        label: "File types, if you know them",
        required: false,
        maxLength: 500,
      },
      {
        id: "items",
        type: "longAnswer",
        label: "Describe the files",
        required: true,
        maxLength: 5000,
        linkTo: "accession.materials",
      },
      { id: "file-list", type: "file", label: "A list of the files (optional)", required: false },
    ],
  },
  {
    id: "receiving",
    title: "How we'll receive them",
    blocks: [
      choice("delivery", "How should we receive the files?", [
        ["bring", "I'll bring the device to you."],
        ["copy-together", "We'll copy them together."],
        ["shared-link", "I'll send them by a shared link."],
        ["mail", "I'll mail them on a drive."],
      ]),
    ],
  },
  {
    id: "gift-and-copyright",
    title: "Gift and copyright",
    blocks: [
      text("gift", GIFT),
      choice(
        "copyright",
        "Copyright",
        [
          ["transfer", COPYRIGHT_TRANSFER],
          [
            "license",
            "I keep the copyright and give {{organization.name}} a permanent, non-exclusive, royalty-free license to copy, publish, display and share the materials, online and in print, for non-commercial research, education and exhibition.",
          ],
        ],
        { linkTo: "accession.rights" },
      ),
    ],
  },
  {
    id: "privacy",
    title: "Privacy",
    blocks: [
      text(
        "privacy-note",
        "Digital files often include private information about you and others, such as passwords, financial or medical details, or messages from other people.",
      ),
      choice(
        "private-information",
        "If {{organization.name}} finds private information like that",
        [
          [
            "remove",
            "I'd like {{organization.name}} to remove anything it finds like that, without asking me.",
          ],
          ["ask", "Please ask me before keeping anything like that."],
        ],
      ),
      agreement(
        "copies",
        "I understand {{organization.name}} may make copies to preserve the files, and may check them for viruses.",
      ),
    ],
  },
  {
    id: "device",
    title: "Copies and the original device",
    blocks: [
      // Only when a device changes hands: nobody sending a link is asked to
      // choose "wipe it".
      choice(
        "original-device",
        "The original device",
        [
          ["return", "Return the device to me."],
          ["wipe-and-return", "Wipe it and return it to me."],
          ["keep", "Keep it as part of the gift."],
        ],
        { showIf: { block: "delivery", is: ["bring", "mail"] } },
      ),
    ],
  },
  {
    id: "terms",
    title: "Terms",
    blocks: [
      ...restrictions(),
      useDigitizationDisplay(),
      ifTheOrganizationCloses(),
      appraisalAndTaxes(),
      ownership(),
      consent(),
    ],
  },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [signature("donor-signature", "Donor's signature", "donor", true), acceptance()],
  },
  staffOnly(),
]);

const giftFromEstate = template("Deed of gift from an estate", [
  {
    ...aboutYou(),
    blocks: [
      ...aboutYou().blocks,
      choice("role", "Your role", [
        ["executor", "Executor or administrator"],
        ["heir", "Heir"],
        ["other", "Other"],
      ]),
      {
        id: "role-other",
        type: "longAnswer",
        label: "Your role",
        required: true,
        maxLength: 1000,
        showIf: { block: "role", is: ["other"] },
      },
    ],
  },
  {
    id: "about-the-person",
    title: "About the person",
    blocks: [
      {
        id: "decedent-name",
        type: "shortAnswer",
        label: "Their name",
        required: true,
        maxLength: 200,
      },
      { id: "date-of-death", type: "date", label: "Date of death (optional)", required: false },
      {
        id: "connection",
        type: "longAnswer",
        label: "Their connection to the materials",
        required: false,
        maxLength: 5000,
      },
    ],
  },
  {
    id: "authority",
    title: "Authority",
    blocks: [
      agreement("authorized", "I am authorized to give these materials on behalf of the estate."),
      {
        id: "authority-document",
        type: "file",
        label: "Letters testamentary or other proof (optional; kept by staff only)",
        required: false,
      },
    ],
  },
  {
    id: "the-materials",
    title: "What you're giving",
    blocks: [items(["description", "quantity", "date", "condition"])],
  },
  {
    id: "gift-and-copyright",
    title: "Gift and copyright",
    blocks: [
      text(
        "gift",
        "On behalf of the estate, I give to {{organization.name}}, permanently and without conditions except those in this form, all the estate's rights, title and interest in the materials described above.",
      ),
      choice(
        "copyright",
        "Copyright the estate holds",
        [
          [
            "transfer",
            "The estate transfers to {{organization.name}} any copyright it holds in these materials, and {{organization.name}} will respect the rights of others.",
          ],
          [
            "license",
            "The estate keeps the copyright and gives {{organization.name}} a permanent, non-exclusive, royalty-free license to copy, publish, display and share the materials, online and in print, for non-commercial research, education and exhibition.",
          ],
          [
            "ask-first",
            "The estate keeps the copyright, and {{organization.name}} must ask its heirs before publishing copies.",
          ],
        ],
        { linkTo: "accession.rights" },
      ),
      {
        id: "copyright-contact",
        type: "longAnswer",
        label: "How to reach the heirs",
        required: true,
        maxLength: 2000,
        showIf: { block: "copyright", is: ["ask-first"] },
      },
    ],
  },
  {
    id: "terms",
    title: "Terms",
    blocks: [
      ...restrictions(),
      ...itemsWeDontKeep(),
      useDigitizationDisplay(),
      ifTheOrganizationCloses(),
      appraisalAndTaxes(),
      consent(),
    ],
  },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [
      signature("executor-signature", "Signature of the executor or heir", "executor", true),
      signature(
        "second-heir-signature",
        "Second heir's signature (optional)",
        "secondDonor",
        false,
      ),
      acceptance(),
    ],
  },
  staffOnly(),
]);

const temporaryReceipt = template("Temporary receipt (not a deed of gift)", [
  aboutYou(),
  {
    id: "the-items",
    title: "What you left with us",
    blocks: [
      items(["description", "quantity", "condition"], "What you left with us"),
      { id: "date-left", type: "date", label: "Date left", required: true, today: true },
      photos(),
    ],
  },
  {
    id: "understanding",
    title: "Understanding",
    blocks: [
      text(
        "in-our-care",
        "These items are in the care of {{organization.name}} while it decides whether to accept them. They still belong to you. If they are accepted, we'll ask you to sign a deed of gift. If they aren't, we'll contact you to collect them by the date below. {{organization.name}} will take reasonable care of them but can't insure them.",
      ),
      { id: "collect-by", type: "date", label: "Collect by", required: true },
      choice("not-collected", "If you don't collect them by that date", [
        ["contact-again", "We'll contact you again."],
        [
          "treat-as-gift",
          "We may treat them as a gift. [Attorney: add the wording that follows Texas law on unclaimed property.]",
        ],
      ]),
      consent(),
    ],
  },
  {
    id: "signatures",
    title: "Signatures",
    blocks: [
      signature("owner-signature", "Owner's signature", "donor", true),
      signature(
        "receiver-signature",
        "Received for {{organization.name}} by",
        "representative",
        false,
      ),
    ],
  },
  staffOnly(),
]);

/** One starter template, as shipped (draft: an organization copies and approves its own). */
export interface StarterDeedTemplate {
  /** A stable name for the starter. */
  readonly key: string;
  /** What it is for, from the brief. */
  readonly purpose: string;
  /** The template, as plain data (`validateDeedTemplate` accepts it). */
  readonly template: Readonly<Record<string, unknown>>;
}

/** The nine starters of DEED_TEMPLATES.md §3, in its order. */
export const STARTER_DEED_TEMPLATES: readonly StarterDeedTemplate[] = deepFreeze([
  {
    key: "standard-deed",
    purpose:
      "Family papers, photographs, objects and documents, where the donor gives everything, including any copyright they hold.",
    template: standardDeed,
  },
  {
    key: "donor-keeps-copyright",
    purpose:
      "The donor keeps copyright and gives a license. Common for writers, artists, photographers and their families.",
    template: donorKeepsCopyright,
  },
  {
    key: "photographs-and-recordings",
    purpose:
      "Photographs, film and recordings, with the questions archives need for visual and audio material.",
    template: photographsAndRecordings,
  },
  {
    key: "oral-history-narrator",
    purpose:
      "For a person interviewed for an oral history; each person interviewed signs their own release.",
    template: oralHistoryNarrator,
  },
  {
    key: "oral-history-interviewer",
    purpose:
      "For the person who conducted the interviews, so the organization holds both halves of the rights.",
    template: oralHistoryInterviewer,
  },
  {
    key: "organization-records",
    purpose: "For a church, club, business, school or other group giving its records.",
    template: organizationRecords,
  },
  {
    key: "digital-files",
    purpose: "Born-digital gifts: files on a computer, drive, phone or cloud account, and email.",
    template: digitalFiles,
  },
  {
    key: "gift-from-estate",
    purpose:
      "For an executor, administrator or heir giving items on behalf of someone who has died.",
    template: giftFromEstate,
  },
  {
    key: "temporary-receipt",
    purpose:
      "Items left with the organization before it decides whether to accept them. Not a deed: it doesn't transfer ownership.",
    template: temporaryReceipt,
  },
]);
