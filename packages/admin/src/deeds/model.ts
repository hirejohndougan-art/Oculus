/**
 * Deed of gift templates as the admin edits them (T-069e, D-139, D-145):
 * the shapes the server sends and takes, and the labels shown for core's
 * closed lists (DEED_TEMPLATES.md §1). The server checks every save
 * (`validateDeedTemplate`) and says what stops approval; these lists only
 * offer the choices.
 */

export type BlockType =
  | "heading"
  | "text"
  | "shortAnswer"
  | "longAnswer"
  | "name"
  | "email"
  | "phone"
  | "address"
  | "date"
  | "singleChoice"
  | "multipleChoice"
  | "agreement"
  | "itemList"
  | "file"
  | "initials"
  | "signature"
  | "pageBreak";

export interface DeedOption {
  readonly id: string;
  readonly label: string;
}

export type DeedCondition =
  | { readonly block: string; readonly is: readonly string[] }
  | { readonly block: string; readonly isNot: readonly string[] };

export interface DeedBlock {
  readonly id: string;
  readonly type: BlockType;
  readonly text?: string;
  readonly label?: string;
  readonly required?: boolean;
  readonly maxLength?: number;
  readonly phoneFormat?: "us" | "international";
  readonly addressFormat?: "us" | "free";
  readonly today?: boolean;
  readonly options?: readonly DeedOption[];
  readonly columns?: readonly string[];
  readonly signer?: string;
  readonly allowTyped?: boolean;
  readonly clause?: string;
  readonly showIf?: DeedCondition;
  readonly linkTo?: string;
}

export interface DeedSection {
  readonly id: string;
  readonly title: string;
  readonly staffOnly?: boolean;
  readonly blocks: readonly DeedBlock[];
}

export interface DeedTemplate {
  readonly format: "oculus-deed-template";
  readonly formatVersion: 1;
  readonly title: string;
  readonly language: string;
  readonly paperOnly?: boolean;
  readonly sections: readonly DeedSection[];
}

export interface Problem {
  readonly path: readonly (string | number)[];
  readonly code: string;
  readonly message: string;
}

export interface DeedTemplateSummary {
  readonly id: string;
  readonly title: string;
  readonly language: string;
  readonly status: "draft" | "approved" | "retired";
  readonly version: number;
  readonly approvedVersion: number | null;
  readonly copiedFrom: string | null;
  readonly changedAt: string;
}

export interface DeedTemplateView extends DeedTemplateSummary {
  readonly shownVersion: number;
  readonly template: DeedTemplate;
  readonly problems: readonly Problem[];
}

export interface StarterSummary {
  readonly key: string;
  readonly title: string;
  readonly purpose: string;
}

export const BLOCK_LABELS: Readonly<Record<BlockType, string>> = {
  heading: "Heading",
  text: "Text",
  shortAnswer: "Short answer",
  longAnswer: "Long answer",
  name: "Name",
  email: "Email",
  phone: "Phone",
  address: "Address",
  date: "Date",
  singleChoice: "Choose one",
  multipleChoice: "Choose any",
  agreement: "Agreement checkbox",
  itemList: "Item list",
  file: "File or photo",
  initials: "Initials",
  signature: "Signature",
  pageBreak: "Page break",
};

export const BLOCK_TYPES = Object.keys(BLOCK_LABELS) as BlockType[];

/** Blocks whose wording is `text` (with merge fields); the rest have a `label`. */
export const TEXT_TYPES: ReadonlySet<BlockType> = new Set(["heading", "text", "agreement"]);
export const CHOICE_TYPES: ReadonlySet<BlockType> = new Set(["singleChoice", "multipleChoice"]);
/** Blocks that take an answer, and so may be required. */
export const ANSWER_TYPES: ReadonlySet<BlockType> = new Set([
  "shortAnswer",
  "longAnswer",
  "name",
  "email",
  "phone",
  "address",
  "date",
  "singleChoice",
  "multipleChoice",
  "agreement",
  "itemList",
  "file",
  "initials",
  "signature",
]);

export const MERGE_FIELDS: readonly { readonly key: string; readonly label: string }[] = [
  { key: "organization.name", label: "Organization's name" },
  { key: "organization.address", label: "Organization's address" },
  { key: "organization.email", label: "Organization's email" },
  { key: "organization.phone", label: "Organization's phone" },
  { key: "site.name", label: "Site's name" },
  { key: "donor.name", label: "Donor's name" },
  { key: "donor.address", label: "Donor's address" },
  { key: "donor.email", label: "Donor's email" },
  { key: "donor.phone", label: "Donor's phone" },
  { key: "gift.date", label: "Date of the gift" },
  { key: "gift.description", label: "Description of the gift" },
  { key: "accession.number", label: "Accession number (staff-only sections)" },
  { key: "representative.name", label: "Representative's name" },
  { key: "representative.title", label: "Representative's title" },
  { key: "today", label: "Today's date" },
];

export const SIGNERS: readonly { readonly id: string; readonly label: string }[] = [
  { id: "donor", label: "Donor" },
  { id: "secondDonor", label: "Second donor" },
  { id: "executor", label: "Executor or administrator" },
  { id: "officer", label: "Authorized officer" },
  { id: "interviewer", label: "Interviewer" },
  { id: "representative", label: "For the organization" },
];

export const ITEM_COLUMNS: readonly { readonly id: string; readonly label: string }[] = [
  { id: "description", label: "Description" },
  { id: "format", label: "Format" },
  { id: "quantity", label: "Quantity" },
  { id: "date", label: "Date" },
  { id: "condition", label: "Condition" },
  { id: "notes", label: "Notes" },
];

/** The accession fields an answer can fill, and the block types that may fill each. */
export const LINK_TARGETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly types: readonly BlockType[];
}[] = [
  { id: "donor.name", label: "Donor's name", types: ["name"] },
  { id: "donor.address", label: "Donor's address", types: ["address"] },
  { id: "donor.email", label: "Donor's email", types: ["email"] },
  { id: "donor.phone", label: "Donor's phone", types: ["phone"] },
  { id: "accession.materials", label: "What was given", types: ["itemList", "longAnswer"] },
  { id: "accession.restriction", label: "Access restriction", types: ["singleChoice"] },
  { id: "accession.closedUntil", label: "Closed until", types: ["date"] },
  { id: "accession.rights", label: "Rights", types: ["singleChoice"] },
  { id: "accession.disposal", label: "Items not kept", types: ["singleChoice", "longAnswer"] },
];

export const STATUS_LABELS: Readonly<Record<string, string>> = {
  draft: "Draft",
  approved: "Approved",
  retired: "Retired",
};

/** A new ID like `block-3`, unused in `taken`. */
export function freshId(prefix: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n += 1) {
    const id = `${prefix}-${String(n)}`;
    if (!taken.has(id)) return id;
  }
}

/** Every block and section ID in the template. */
export function idsOf(template: DeedTemplate): Set<string> {
  const ids = new Set<string>();
  for (const s of template.sections) {
    ids.add(s.id);
    for (const b of s.blocks) ids.add(b.id);
  }
  return ids;
}

/** A new block of `type` with what the server needs for it. */
export function newBlock(type: BlockType, id: string): DeedBlock {
  if (type === "pageBreak") return { id, type };
  if (TEXT_TYPES.has(type)) {
    return { id, type, text: type === "heading" ? "New heading" : "New wording." };
  }
  const base: DeedBlock = { id, type, label: BLOCK_LABELS[type] };
  if (CHOICE_TYPES.has(type)) {
    return {
      ...base,
      options: [
        { id: "option-1", label: "First choice" },
        { id: "option-2", label: "Second choice" },
      ],
    };
  }
  if (type === "itemList") return { ...base, columns: ["description"] };
  if (type === "signature") return { ...base, signer: "donor", allowTyped: true };
  return base;
}

/** A short line saying what a block is, for the block list. */
export function blockSummary(block: DeedBlock): string {
  const kind = BLOCK_LABELS[block.type];
  const words = block.label ?? block.text ?? "";
  const short = words.length > 80 ? `${words.slice(0, 77)}…` : words;
  return short === "" ? kind : `${kind}: ${short}`;
}

/** Moves the item at `from` to `to` (both in range), returning a new list. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  if (item !== undefined) copy.splice(to, 0, item);
  return copy;
}

/** A problem's place in plain words ("Section 2, block 3"), from its path. */
export function problemPlace(path: readonly (string | number)[]): string {
  const parts: string[] = [];
  for (let i = 0; i < path.length; i += 1) {
    const step = path[i];
    const next = path[i + 1];
    if (step === "sections" && typeof next === "number") parts.push(`Section ${String(next + 1)}`);
    if (step === "blocks" && typeof next === "number") parts.push(`block ${String(next + 1)}`);
  }
  return parts.join(", ");
}
