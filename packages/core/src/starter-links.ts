/**
 * The starter `item` template's record-link fields (S-371b, D-371): an
 * item's creator as a person, family or organization record, the places
 * it shows or is about as place records, and other items it relates to.
 *
 * Each is a public, repeatable `record_link`. Public output writes a link
 * only while the record it names is published on the same site (D-045,
 * `public-output.ts`): a link to a draft or staff-only record puts out
 * nothing, not even its label. New installs get them in the starter
 * template (first-setup.ts); an existing organization adds them with
 * `withStarterLinkFields`, which only adds fields, so no value is lost.
 */
import type { DublinCoreTerm } from "./dublin-core.js";
import type { RecordKind } from "./records.js";
import type { FieldDefinition, FieldTemplate } from "./templates.js";

interface StarterLink {
  readonly key: string;
  readonly label: string;
  readonly help: string;
  readonly recordKinds: readonly RecordKind[];
  readonly term: DublinCoreTerm;
}

const LINKS: readonly StarterLink[] = [
  {
    key: "creator_agent",
    label: "Creator (linked record)",
    help: "The person, family or organization record that made it. Shown on the public site only while that record is published.",
    recordKinds: ["agent"],
    term: "creator",
  },
  {
    key: "place_link",
    label: "Place (linked record)",
    help: "The place records it shows or is about. Shown on the public site only while that place is published.",
    recordKinds: ["place"],
    term: "spatial",
  },
  {
    key: "related_items",
    label: "Related items",
    help: "Other items, units or files it belongs with. Shown on the public site only while the related record is published.",
    recordKinds: ["object", "archival_unit", "digital_asset"],
    term: "relation",
  },
];

function definition(link: StarterLink): FieldDefinition {
  return Object.freeze({
    key: link.key,
    label: link.label,
    help: link.help,
    kind: "record_link",
    required: false,
    repeatable: true,
    inherited: false,
    visibility: "public",
    recordKinds: Object.freeze([...link.recordKinds]),
    standards: Object.freeze([
      Object.freeze({
        standard: "dcterms",
        element: link.term,
        uri: `http://purl.org/dc/terms/${link.term}`,
      }),
    ]),
  });
}

/** The three link fields, as the starter template has them. */
export const STARTER_LINK_FIELDS: readonly FieldDefinition[] = Object.freeze(LINKS.map(definition));

/** Each link field's Dublin Core term (as the linking record's creator, spatial, relation). */
export const STARTER_LINK_TERMS: ReadonlyMap<string, DublinCoreTerm> = new Map(
  LINKS.map((l) => [l.key, l.term]),
);

/**
 * Whether a template's field of a link field's key is that link field as
 * far as public output goes: a public, repeatable record link to exactly
 * the same kinds of record (or fewer). Anything else is in the way.
 */
function fits(field: FieldDefinition, link: FieldDefinition): boolean {
  if (field.kind !== "record_link" || field.visibility !== "public" || !field.repeatable) {
    return false;
  }
  const allowed = new Set(link.recordKinds ?? []);
  return (
    field.recordKinds !== undefined &&
    field.recordKinds.length > 0 &&
    field.recordKinds.every((k) => allowed.has(k))
  );
}

/**
 * The template with the link fields it lacks, added after its last public
 * field (its staff fields stay where they were). A field already there
 * under one of the keys is kept as it is: listed in `inTheWay` when it is
 * not a public, repeatable record link to the same kinds, and never
 * changed. Only adds: every field and value the template had stays.
 */
export function withStarterLinkFields(template: FieldTemplate): {
  readonly template: FieldTemplate;
  readonly added: readonly string[];
  readonly inTheWay: readonly string[];
} {
  const byKey = new Map(template.fields.map((f) => [f.key, f]));
  const missing = STARTER_LINK_FIELDS.filter((f) => !byKey.has(f.key));
  const inTheWay = STARTER_LINK_FIELDS.filter((link) => {
    const f = byKey.get(link.key);
    return f !== undefined && !fits(f, link);
  }).map((f) => f.key);
  let lastPublic = -1;
  template.fields.forEach((f, i) => {
    if (f.visibility === "public") lastPublic = i;
  });
  const fields: FieldDefinition[] = [
    ...template.fields.slice(0, lastPublic + 1),
    ...missing,
    ...template.fields.slice(lastPublic + 1),
  ];
  return {
    template: Object.freeze({ ...template, fields: Object.freeze(fields) }),
    added: Object.freeze(missing.map((f) => f.key)),
    inTheWay: Object.freeze(inTheWay),
  };
}

/**
 * The link fields a template holds that fit (see `fits`), whether just
 * added or there before: the ones a Dublin Core mapping may put out.
 */
export function fittingStarterLinks(template: FieldTemplate): readonly string[] {
  const byKey = new Map(template.fields.map((f) => [f.key, f]));
  return Object.freeze(
    STARTER_LINK_FIELDS.filter((link) => {
      const f = byKey.get(link.key);
      return f !== undefined && fits(f, link);
    }).map((f) => f.key),
  );
}
