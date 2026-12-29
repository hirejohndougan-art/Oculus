/**
 * Deed of gift templates as the admin edits them (T-069e, D-139, D-145):
 * the shapes the server sends and takes, and the labels shown for core's
 * closed lists (DEED_TEMPLATES.md §1). The server checks every save
 * (`validateDeedTemplate`) and says what stops approval; these lists only
 * offer the choices.
 */

import { t } from "../i18n";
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
  get heading() {
    return t("admin.deeds.model.heading");
  },
  get text() {
    return t("admin.deeds.model.text");
  },
  get shortAnswer() {
    return t("admin.deeds.model.short_answer");
  },
  get longAnswer() {
    return t("admin.deeds.model.long_answer");
  },
  get name() {
    return t("admin.deeds.model.name");
  },
  get email() {
    return t("admin.deeds.model.email");
  },
  get phone() {
    return t("admin.deeds.model.phone");
  },
  get address() {
    return t("admin.deeds.model.address");
  },
  get date() {
    return t("admin.deeds.model.date");
  },
  get singleChoice() {
    return t("admin.deeds.model.choose_one");
  },
  get multipleChoice() {
    return t("admin.deeds.model.choose_any");
  },
  get agreement() {
    return t("admin.deeds.model.agreement_checkbox");
  },
  get itemList() {
    return t("admin.deeds.model.item_list");
  },
  get file() {
    return t("admin.deeds.model.file_or_photo");
  },
  get initials() {
    return t("admin.deeds.model.initials");
  },
  get signature() {
    return t("admin.deeds.model.signature");
  },
  get pageBreak() {
    return t("admin.deeds.model.page_break");
  },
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
  {
    key: "organization.name",
    get label() {
      return t("admin.deeds.model.organization_s_name");
    },
  },
  {
    key: "organization.address",
    get label() {
      return t("admin.deeds.model.organization_s_address");
    },
  },
  {
    key: "organization.email",
    get label() {
      return t("admin.deeds.model.organization_s_email");
    },
  },
  {
    key: "organization.phone",
    get label() {
      return t("admin.deeds.model.organization_s_phone");
    },
  },
  {
    key: "site.name",
    get label() {
      return t("admin.deeds.model.site_s_name");
    },
  },
  {
    key: "donor.name",
    get label() {
      return t("admin.deeds.model.donor_s_name");
    },
  },
  {
    key: "donor.address",
    get label() {
      return t("admin.deeds.model.donor_s_address");
    },
  },
  {
    key: "donor.email",
    get label() {
      return t("admin.deeds.model.donor_s_email");
    },
  },
  {
    key: "donor.phone",
    get label() {
      return t("admin.deeds.model.donor_s_phone");
    },
  },
  {
    key: "gift.date",
    get label() {
      return t("admin.deeds.model.date_of_the_gift");
    },
  },
  {
    key: "gift.description",
    get label() {
      return t("admin.deeds.model.description_of_the_gift");
    },
  },
  {
    key: "accession.number",
    get label() {
      return t("admin.deeds.model.accession_number_staff_only_sections");
    },
  },
  {
    key: "representative.name",
    get label() {
      return t("admin.deeds.model.representative_s_name");
    },
  },
  {
    key: "representative.title",
    get label() {
      return t("admin.deeds.model.representative_s_title");
    },
  },
  {
    key: "today",
    get label() {
      return t("admin.deeds.model.today_s_date");
    },
  },
];

export const SIGNERS: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "donor",
    get label() {
      return t("admin.deeds.model.donor");
    },
  },
  {
    id: "secondDonor",
    get label() {
      return t("admin.deeds.model.second_donor");
    },
  },
  {
    id: "executor",
    get label() {
      return t("admin.deeds.model.executor_or_administrator");
    },
  },
  {
    id: "officer",
    get label() {
      return t("admin.deeds.model.authorized_officer");
    },
  },
  {
    id: "interviewer",
    get label() {
      return t("admin.deeds.model.interviewer");
    },
  },
  {
    id: "representative",
    get label() {
      return t("admin.deeds.model.for_the_organization");
    },
  },
];

export const ITEM_COLUMNS: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "description",
    get label() {
      return t("admin.deeds.model.description");
    },
  },
  {
    id: "format",
    get label() {
      return t("admin.deeds.model.format");
    },
  },
  {
    id: "quantity",
    get label() {
      return t("admin.deeds.model.quantity");
    },
  },
  {
    id: "date",
    get label() {
      return t("admin.deeds.model.date");
    },
  },
  {
    id: "condition",
    get label() {
      return t("admin.deeds.model.condition");
    },
  },
  {
    id: "notes",
    get label() {
      return t("admin.deeds.model.notes");
    },
  },
];

/** The accession fields an answer can fill, and the block types that may fill each. */
export const LINK_TARGETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly types: readonly BlockType[];
}[] = [
  {
    id: "donor.name",
    get label() {
      return t("admin.deeds.model.donor_s_name");
    },
    types: ["name"],
  },
  {
    id: "donor.address",
    get label() {
      return t("admin.deeds.model.donor_s_address");
    },
    types: ["address"],
  },
  {
    id: "donor.email",
    get label() {
      return t("admin.deeds.model.donor_s_email");
    },
    types: ["email"],
  },
  {
    id: "donor.phone",
    get label() {
      return t("admin.deeds.model.donor_s_phone");
    },
    types: ["phone"],
  },
  {
    id: "accession.materials",
    get label() {
      return t("admin.deeds.model.what_was_given");
    },
    types: ["itemList", "longAnswer"],
  },
  {
    id: "accession.restriction",
    get label() {
      return t("admin.deeds.model.access_restriction");
    },
    types: ["singleChoice"],
  },
  {
    id: "accession.closedUntil",
    get label() {
      return t("admin.deeds.model.closed_until");
    },
    types: ["date"],
  },
  {
    id: "accession.rights",
    get label() {
      return t("admin.deeds.model.rights");
    },
    types: ["singleChoice"],
  },
  {
    id: "accession.disposal",
    get label() {
      return t("admin.deeds.model.items_not_kept");
    },
    types: ["singleChoice", "longAnswer"],
  },
];

export const STATUS_LABELS: Readonly<Record<string, string>> = {
  get draft() {
    return t("admin.deeds.model.draft");
  },
  get approved() {
    return t("admin.deeds.model.approved");
  },
  get retired() {
    return t("admin.deeds.model.retired");
  },
};

/** A new ID like `block-3`, unused in `taken`. */
export function freshId(prefix: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n += 1) {
    const id = `${prefix}-${String(n)}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * Every block and section ID in the template, and every one a condition still
 * names: a new question never takes the ID of a removed one that others
 * depended on, or they would silently depend on it (S-1803).
 */
export function idsOf(template: DeedTemplate): Set<string> {
  const ids = new Set<string>();
  for (const s of template.sections) {
    ids.add(s.id);
    for (const b of s.blocks) {
      ids.add(b.id);
      if (b.showIf !== undefined) ids.add(b.showIf.block);
    }
  }
  return ids;
}

/**
 * The template without one choice of a question, taken out of every condition
 * on that question too: its ID may be given to the next choice added (S-1803).
 */
export function withoutChoice(
  template: DeedTemplate,
  blockId: string,
  optionId: string,
): DeedTemplate {
  const left = (ids: readonly string[]) => ids.filter((id) => id !== optionId);
  const block = (b: DeedBlock): DeedBlock => {
    if (b.id === blockId) {
      return { ...b, options: (b.options ?? []).filter((o) => o.id !== optionId) };
    }
    const c = b.showIf;
    if (c?.block !== blockId) return b;
    return {
      ...b,
      showIf:
        "is" in c ? { block: blockId, is: left(c.is) } : { block: blockId, isNot: left(c.isNot) },
    };
  };
  return {
    ...template,
    sections: template.sections.map((s) => ({ ...s, blocks: s.blocks.map(block) })),
  };
}

/** A new block of `type` with what the server needs for it. */
export function newBlock(type: BlockType, id: string): DeedBlock {
  if (type === "pageBreak") return { id, type };
  if (TEXT_TYPES.has(type)) {
    return {
      id,
      type,
      text:
        type === "heading"
          ? t("admin.deeds.model.new_heading")
          : t("admin.deeds.model.new_wording"),
    };
  }
  const base: DeedBlock = { id, type, label: BLOCK_LABELS[type] };
  if (CHOICE_TYPES.has(type)) {
    return {
      ...base,
      options: [
        { id: "option-1", label: t("admin.deeds.model.first_choice") },
        { id: "option-2", label: t("admin.deeds.model.second_choice") },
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
    if (step === "sections" && typeof next === "number")
      parts.push(t("admin.deeds.model.section_next", { next: next + 1 }));
    if (step === "blocks" && typeof next === "number")
      parts.push(t("admin.deeds.model.block_next", { next: next + 1 }));
  }
  return parts.join(", ");
}
