/**
 * Standards presets: starting templates (PLATFORM_PLAN.md §1, decision D-012).
 *
 * Field templates an organization can start from instead of a blank
 * one, built with the T-005 template model (`templates.ts`, D-010):
 * - `dacs-archival-unit`: archival units described with DACS (the default
 *   for US organizations).
 * - `isadg-archival-unit` and `rad-archival-unit` (T-137a, D-292): archival
 *   units described with ISAD(G) or with Canada's RAD. A field with a DACS
 *   equivalent keeps the DACS field's key, so EAD import and export (keyed by
 *   field, `EAD_DACS_FIELDS`) and a record's move between the three
 *   templates work unchanged; only the labels and citations differ.
 * - `isaar-cpf-agent` (T-138b1, D-295): persons, families and organizations
 *   (agent records), described with ISAAR(CPF) and DACS Part II.
 * - `place-authority` (S-371a, D-370): named places (towns, buildings,
 *   landmarks) as records items link to, mapped to Dublin Core `spatial`
 *   (as the linking record's place) and EAD `geogname`.
 * - `spectrum-object`: museum objects described with Spectrum's units of
 *   information.
 * - `dublin-core-digital-asset`: digital assets (scans, recordings,
 *   born-digital files) described with Dublin Core terms.
 * - `newspaper-title` and `newspaper-issue` (T-118, D-444): a newspaper
 *   and each of its issues, both archival units, an issue filed under its
 *   title with its pages as its files.
 * - `photograph`, `document`, `oral-history`, `recording`, `map-or-plan`,
 *   `clothing-textile`, `grave-marker`, `historic-building` and
 *   `historic-event` (S-3160): plain forms for the kinds of thing most local
 *   collections hold.
 *
 * They are plain, frozen data with no organization: an organization's
 * template is made from one with `templateFromPreset`, which adds the
 * organization and validates the copy like any other template (D-030,
 * T-019a). The admin then edits that copy in the browser. Nothing here is
 * for one organization; a historical society that
 * keeps both archives and objects (such as the Dickinson Historical Society)
 * uses the DACS and Spectrum presets side by side, with the digital asset
 * preset for its scans.
 *
 * Fields cite the standard element they come from, in `standards`:
 * - DACS: SAA's "Describing Archives: A Content Standard", second edition,
 *   element numbers and names as published by SAA at
 *   https://saa-ts-dacs.github.io/dacs/ (version 2022.0.4, read 2026-11-20).
 *   DACS elements have no stable URIs there, so none are given.
 * - ISAD(G): the International Council on Archives' "ISAD(G): General
 *   International Standard Archival Description", second edition (2000),
 *   its 26 elements by number (3.1.1 to 3.7.3). The title (3.1.2) is the
 *   record's own title and the level of description (3.1.4) the archival
 *   unit's own `level`, so neither is a template field.
 * - RAD: the Canadian Council of Archives' "Rules for Archival
 *   Description" (2008 revision), chapter 1's general rules by number, as
 *   published at https://gphippard.github.io/Rules_Archival_Description/
 *   (read 2026-12-07). RAD has no rule for a reference code, the repository
 *   or description control: those fields cite the ISAD(G) element RAD
 *   follows there.
 * - ISAAR(CPF) and DACS Part II (T-138b1, D-295): the `isaar-cpf-agent`
 *   preset for agent records cites the ICA's "ISAAR(CPF): International
 *   Standard Archival Authority Record for Corporate Bodies, Persons and
 *   Families", second edition (2004), by element number, and DACS's Part II
 *   chapters 10, 11 and 13 (the 2022 text at
 *   https://github.com/saa-ts-dacs/dacs, read 2026-12-07). The authorized
 *   form of the name (DACS 10.1, ISAAR 5.1.2) is the record's title, made
 *   with `composeAuthorizedName`; the type of entity (10.2, 5.1.1) is the
 *   agent's `agentType`; the authority record identifier (13.2, 5.4.1) is
 *   the record's ID. Relationships (DACS 12 and 14, ISAAR 5.3 and 6) are
 *   links between records (T-015, T-138c), not fields.
 * - Spectrum: Collections Trust's Spectrum 5.1 unit of information names, as
 *   written in its Cataloguing and Acquisition and accessioning procedures
 *   (2022). Where only the information group could be confirmed (rights,
 *   valuation), the group is cited and its element text ends
 *   "(information group)".
 * - Dublin Core: DCMI Metadata Terms (2020-01-20), with their
 *   `http://purl.org/dc/terms/` URIs, on public fields only. The digital
 *   asset preset's staff fields cite nothing: a Dublin Core cite there would
 *   read as if the field were published.
 * The title is not a template field: every record has a `title` of its own,
 * which is DACS 2.3 Title, Spectrum "Title" and Dublin Core `title`.
 *
 * Visibility is chosen field by field, and fails closed: anything that can
 * name a private person or reveal what staff keep to themselves starts as
 * `staff`, and an organization that wants it published switches it. That
 * covers donors and acquisition, custodial and object history, provenance,
 * owners and rights holders, sources, where originals or copies are, storage
 * location, appraisal, valuation and insurance, credit lines, and notes. Two
 * fields that could match those words stay public on purpose: the conditions
 * governing access (researchers need them; the help text says not to give
 * personal or donor-confidential reasons) and the repository's own name and
 * location. Every preset has the `rights` field (`RIGHTS_FIELD_KEY`, D-011)
 * as a public field.
 *
 * What gets published, and as which Dublin Core term, is in
 * `dublin-core.ts`, not in `standards` here.
 */
import { RIGHTS_FIELD_KEY } from "./rights.js";
import { types } from "node:util";
import { issue, isPlainObject, type Validated } from "./issues.js";
import { isOrganizationId } from "./organizations.js";
import {
  validateTemplate,
  type FieldDefinition,
  type FieldTemplate,
  type StandardMapping,
} from "./templates.js";
import type { DublinCoreTerm } from "./dublin-core.js";
import type { RecordKind } from "./records.js";

/** A starting template with no organization yet (`templateFromPreset`). */
export type TemplatePreset = Omit<FieldTemplate, "organizationId">;

const DC = "http://purl.org/dc/terms/";

function dacs(element: string): StandardMapping {
  return { standard: "dacs", element };
}
function spectrum(element: string): StandardMapping {
  return { standard: "spectrum", element };
}
function isadg(element: string): StandardMapping {
  return { standard: "isadg", element };
}
function rad(element: string): StandardMapping {
  return { standard: "rad", element };
}
function isaar(element: string): StandardMapping {
  return { standard: "isaar-cpf", element };
}
/** EAD3 elements by tag name (Library of Congress and SAA, 2015). */
function ead(element: string): StandardMapping {
  return { standard: "ead", element };
}
function dcterms(term: string): StandardMapping {
  return { standard: "dcterms", element: term, uri: `${DC}${term}` };
}

const RIGHTS_HELP =
  "A rightsstatements.org statement or Creative Commons license URI. A record can't be published without one.";

const ACCESS_POINT_HELP = "Access points for searching and browsing.";

// ---------------------------------------------------------------------------
// DACS archival units.

const DACS_FIELDS: readonly FieldDefinition[] = [
  {
    key: "reference_code",
    label: "Reference code",
    help: "The unit's identifier, unique within the repository.",
    kind: "identifier",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("2.1 Reference Code")],
  },
  {
    key: "repository",
    label: "Name and location of repository",
    kind: "text",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [dacs("2.2 Name and Location of Repository")],
  },
  {
    key: "date",
    label: "Date",
    help: "The date or inclusive dates of the material, as EDTF (1909, 1920/1935, 195X).",
    kind: "date",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("2.4 Date")],
  },
  {
    key: "bulk_date",
    label: "Bulk dates",
    help: "The dates most of the material falls within, if different.",
    kind: "date",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("2.4 Date")],
  },
  {
    key: "extent",
    label: "Extent",
    help: "Quantity and kind, such as 2.5 linear feet or 34 photographs.",
    kind: "text",
    required: true,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dacs("2.5 Extent")],
  },
  {
    key: "creators",
    label: "Creators",
    help: "Required if known.",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: true,
    standards: [dacs("2.6 Name of Creator(s)")],
  },
  {
    key: "admin_bio_history",
    label: "Administrative or biographical history",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [dacs("2.7 Administrative/Biographical History")],
  },
  {
    key: "scope_and_content",
    label: "Scope and content",
    kind: "long_text",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("3.1 Scope and Content")],
  },
  {
    key: "arrangement",
    label: "System of arrangement",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("3.2 System of Arrangement")],
  },
  {
    key: "access_conditions",
    label: "Conditions governing access",
    help: "Published. Who may see the material and when, such as open to researchers. Don't give personal or donor-confidential reasons here.",
    kind: "long_text",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [dacs("4.1 Conditions Governing Access")],
  },
  {
    key: "physical_access",
    label: "Physical access",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [dacs("4.2 Physical Access")],
  },
  {
    key: "technical_access",
    label: "Technical access",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [dacs("4.3 Technical Access")],
  },
  {
    key: "reproduction_and_use",
    label: "Conditions governing reproduction and use",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [dacs("4.4 Conditions Governing Reproduction and Use")],
  },
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [dacs("4.4 Conditions Governing Reproduction and Use")],
  },
  {
    key: "languages",
    label: "Languages and scripts of the material",
    kind: "controlled_term",
    required: true,
    repeatable: true,
    visibility: "public",
    inherited: true,
    standards: [dacs("4.5 Languages and Scripts of the Material")],
  },
  {
    key: "finding_aids",
    label: "Finding aids",
    kind: "link",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dacs("4.6 Finding Aids")],
  },
  {
    key: "custodial_history",
    label: "Custodial history",
    help: "Staff only until the organization chooses to publish it: the chain of ownership and custody can name private owners and donors.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: true,
    standards: [dacs("5.1 Custodial History")],
  },
  {
    key: "acquisition_source",
    label: "Immediate source of acquisition",
    help: "Staff only. The donor or seller, the date and the terms.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [dacs("5.2 Immediate Source of Acquisition")],
  },
  {
    key: "appraisal",
    label: "Appraisal, destruction and scheduling",
    help: "Staff only.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [dacs("5.3 Appraisal, Destruction, and Scheduling Information")],
  },
  {
    key: "accruals",
    label: "Accruals",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("5.4 Accruals")],
  },
  {
    key: "originals_location",
    label: "Existence and location of originals",
    help: "Staff only until the organization chooses to publish it: it can name a private owner or where they live.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [dacs("6.1 Existence and Location of Originals")],
  },
  {
    key: "copies_location",
    label: "Existence and location of copies",
    help: "Staff only until the organization chooses to publish it: it can name a private owner or where they live.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [dacs("6.2 Existence and Location of Copies")],
  },
  {
    key: "related_materials",
    label: "Related archival materials",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("6.3 Related Archival Materials")],
  },
  {
    key: "publication_note",
    label: "Publication note",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("6.4 Publication Note")],
  },
  {
    key: "notes",
    label: "Notes",
    help: "Staff only until the organization chooses to publish it: general notes often hold private details.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [dacs("7.1 Notes")],
  },
  {
    key: "subjects",
    label: "Subjects",
    help: ACCESS_POINT_HELP,
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dacs("Access points")],
  },
  {
    key: "places",
    label: "Places",
    help: ACCESS_POINT_HELP,
    kind: "place",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dacs("Access points")],
  },
  {
    key: "description_control",
    label: "Description control and processing notes",
    help: "Staff only. Who described the unit, when, from what sources, and processing notes.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [dacs("8.1 Description Control")],
  },
  {
    key: "storage_location",
    label: "Storage location",
    help: "Staff only. Building, room, shelf and box.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: true,
    // DACS 2.2 names the repository, not where in it the material is kept.
    standards: [spectrum("Current location")],
  },
];

// ---------------------------------------------------------------------------
// ISAD(G) archival units (T-137a, D-292). Same keys as DACS where the element
// is the same, so EAD and record moves between the templates keep working.

const ISADG_FIELDS: readonly FieldDefinition[] = [
  {
    key: "reference_code",
    label: "Reference code(s)",
    help: "Country code, repository code and the unit's own local reference code.",
    kind: "identifier",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.1.1 Reference code(s)")],
  },
  {
    key: "repository",
    label: "Repository",
    help: "The holding repository's name, the code in its reference code spelled out.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.1.1 Reference code(s)")],
  },
  {
    key: "date",
    label: "Date(s)",
    help: "The date or inclusive dates of the material, as EDTF (1909, 1920/1935, 195X).",
    kind: "date",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.1.3 Date(s)")],
  },
  {
    key: "bulk_date",
    label: "Predominant dates",
    help: "The dates most of the material falls within, if different.",
    kind: "date",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.1.3 Date(s)")],
  },
  {
    key: "extent",
    label: "Extent and medium of the unit of description",
    help: "Quantity, bulk or size, and the medium, such as 2.5 linear metres of textual records.",
    kind: "text",
    required: true,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.1.5 Extent and medium of the unit of description")],
  },
  {
    key: "creators",
    label: "Name of creator(s)",
    help: "Required if known.",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.2.1 Name of creator(s)")],
  },
  {
    key: "admin_bio_history",
    label: "Administrative or biographical history",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.2.2 Administrative / Biographical history")],
  },
  {
    key: "custodial_history",
    label: "Archival history",
    help: "Staff only until the organization chooses to publish it: the chain of ownership and custody can name private owners and donors.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: true,
    standards: [isadg("3.2.3 Archival history")],
  },
  {
    key: "acquisition_source",
    label: "Immediate source of acquisition or transfer",
    help: "Staff only. The donor or transferring office, the date and the terms.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isadg("3.2.4 Immediate source of acquisition or transfer")],
  },
  {
    key: "scope_and_content",
    label: "Scope and content",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.3.1 Scope and content")],
  },
  {
    key: "appraisal",
    label: "Appraisal, destruction and scheduling information",
    help: "Staff only.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isadg("3.3.2 Appraisal, destruction and scheduling information")],
  },
  {
    key: "accruals",
    label: "Accruals",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.3.3 Accruals")],
  },
  {
    key: "arrangement",
    label: "System of arrangement",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.3.4 System of arrangement")],
  },
  {
    key: "access_conditions",
    label: "Conditions governing access",
    help: "Published. Who may see the material and when, such as open to researchers. Don't give personal or donor-confidential reasons here.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.4.1 Conditions governing access")],
  },
  {
    key: "reproduction_and_use",
    label: "Conditions governing reproduction",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.4.2 Conditions governing reproduction")],
  },
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.4.2 Conditions governing reproduction")],
  },
  {
    key: "languages",
    label: "Language/scripts of material",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.4.3 Language/scripts of material")],
  },
  {
    key: "physical_access",
    label: "Physical characteristics and technical requirements",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.4.4 Physical characteristics and technical requirements")],
  },
  {
    key: "finding_aids",
    label: "Finding aids",
    kind: "link",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.4.5 Finding aids")],
  },
  {
    key: "originals_location",
    label: "Existence and location of originals",
    help: "Staff only until the organization chooses to publish it: it can name a private owner or where they live.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isadg("3.5.1 Existence and location of originals")],
  },
  {
    key: "copies_location",
    label: "Existence and location of copies",
    help: "Staff only until the organization chooses to publish it: it can name a private owner or where they live.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isadg("3.5.2 Existence and location of copies")],
  },
  {
    key: "related_materials",
    label: "Related units of description",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.5.3 Related units of description")],
  },
  {
    key: "publication_note",
    label: "Publication note",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.5.4 Publication note")],
  },
  {
    key: "notes",
    label: "Note",
    help: "Staff only until the organization chooses to publish it: general notes often hold private details.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isadg("3.6.1 Note")],
  },
  {
    key: "subjects",
    label: "Subjects",
    help: ACCESS_POINT_HELP,
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [isadg("Access points")],
  },
  {
    key: "places",
    label: "Places",
    help: ACCESS_POINT_HELP,
    kind: "place",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [isadg("Access points")],
  },
  {
    key: "description_control",
    label: "Archivist's note",
    help: "Staff only. Who prepared the description, from what sources, and processing notes.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isadg("3.7.1 Archivist's note")],
  },
  {
    key: "description_rules",
    label: "Rules or conventions",
    help: "Staff only. The rules the description follows, such as ISAD(G) and a national standard.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: true,
    standards: [isadg("3.7.2 Rules or conventions")],
  },
  {
    key: "description_dates",
    label: "Date(s) of descriptions",
    help: "Staff only. When the description was prepared or revised.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isadg("3.7.3 Date(s) of descriptions")],
  },
  {
    key: "storage_location",
    label: "Storage location",
    help: "Staff only. Building, room, shelf and box.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: true,
    // ISAD(G) names the repository, not where in it the material is kept.
    standards: [spectrum("Current location")],
  },
];

// ---------------------------------------------------------------------------
// RAD archival units (T-137a, D-292): RAD's chapter 1 rules, DACS keys again.

const RAD_FIELDS: readonly FieldDefinition[] = [
  {
    key: "reference_code",
    label: "Reference code",
    help: "The unit's identifier, unique within the repository. RAD has no rule for it; ISAD(G)'s element is used.",
    kind: "identifier",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isadg("3.1.1 Reference code(s)")],
  },
  {
    key: "repository",
    label: "Repository",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.1.1 Reference code(s)")],
  },
  {
    key: "date",
    label: "Dates of creation",
    help: "The date or inclusive dates of creation, as EDTF (1909, 1920/1935, 195X).",
    kind: "date",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [rad("1.4B Date(s) of creation")],
  },
  {
    key: "extent",
    label: "Extent of descriptive unit",
    help: "Quantity and kind of material, such as 2.5 m of textual records or 34 photographs.",
    kind: "text",
    required: true,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [rad("1.5B Extent of descriptive unit")],
  },
  {
    key: "creators",
    label: "Name of creator(s)",
    help: "Required if known. RAD names the creator in its access points (chapter 21); ISAD(G)'s element is cited.",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: true,
    standards: [isadg("3.2.1 Name of creator(s)")],
  },
  {
    key: "admin_bio_history",
    label: "Administrative history / Biographical sketch",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [rad("1.7B Administrative history / Biographical sketch")],
  },
  {
    key: "custodial_history",
    label: "Custodial history",
    help: "Staff only until the organization chooses to publish it: the chain of ownership and custody can name private owners and donors.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: true,
    standards: [rad("1.7C Custodial history")],
  },
  {
    key: "scope_and_content",
    label: "Scope and content",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [rad("1.7D Scope and content")],
  },
  {
    key: "physical_access",
    label: "Physical condition",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [rad("1.8B9a Physical condition")],
  },
  {
    key: "acquisition_source",
    label: "Immediate source of acquisition",
    help: "Staff only. The donor or seller, the date and the terms.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [rad("1.8B12 Immediate source of acquisition")],
  },
  {
    key: "arrangement",
    label: "Arrangement",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [rad("1.8B13 Arrangement")],
  },
  {
    key: "languages",
    label: "Language",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: true,
    standards: [rad("1.8B14 Language")],
  },
  {
    key: "originals_location",
    label: "Location of originals",
    help: "Staff only until the organization chooses to publish it: it can name a private owner or where they live.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [rad("1.8B15a Location of originals")],
  },
  {
    key: "copies_location",
    label: "Availability of other formats",
    help: "Staff only until the organization chooses to publish it: it can name a private owner or where they live.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [rad("1.8B15b Availability of other formats")],
  },
  {
    key: "access_conditions",
    label: "Restrictions on access",
    help: "Published. Who may see the material and when, such as open to researchers. Don't give personal or donor-confidential reasons here.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [rad("1.8B16a Restrictions on access")],
  },
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [rad("1.8B16b Rights")],
  },
  {
    key: "reproduction_and_use",
    label: "Terms governing use, reproduction and publication",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [
      rad("1.8B16c Terms governing use and reproduction"),
      rad("1.8B16d Terms governing publication"),
    ],
  },
  {
    key: "finding_aids",
    label: "Finding aids",
    kind: "link",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [rad("1.8B17 Finding aids")],
  },
  {
    key: "related_materials",
    label: "Associated and related material",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [
      rad("1.8B18 Associated material"),
      rad("1.8B20 Related groups of records in different fonds"),
    ],
  },
  {
    key: "accruals",
    label: "Accruals",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [rad("1.8B19 Accruals")],
  },
  {
    key: "notes",
    label: "General note",
    help: "Staff only until the organization chooses to publish it: general notes often hold private details.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [rad("1.8B21 General note")],
  },
  {
    key: "subjects",
    label: "Subjects",
    help: ACCESS_POINT_HELP,
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [rad("Access points")],
  },
  {
    key: "places",
    label: "Places",
    help: ACCESS_POINT_HELP,
    kind: "place",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [rad("Access points")],
  },
  {
    key: "description_control",
    label: "Description control and processing notes",
    help: "Staff only. Who described the unit, when, following which rules, and processing notes. RAD has no rule for it; ISAD(G)'s element is cited.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isadg("3.7.1 Archivist's note")],
  },
  {
    key: "storage_location",
    label: "Storage location",
    help: "Staff only. Building, room, shelf and box.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: true,
    standards: [spectrum("Current location")],
  },
];

// ---------------------------------------------------------------------------
// Authority records for persons, families and organizations (T-138b1, D-295).

const AGENT_FIELDS: readonly FieldDefinition[] = [
  {
    key: "variant_names",
    label: "Variant forms of names",
    help: "Staff only until the organization chooses to publish it: a person's earlier or other names (a maiden name, a former name) can be private. One per line.",
    kind: "text",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    standards: [isaar("5.1.5 Other forms of name"), dacs("10.3 Variant Forms of Names")],
  },
  {
    key: "parallel_names",
    label: "Parallel forms of name",
    help: "The name in another language, such as a Spanish form of an organization's name.",
    kind: "text",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [isaar("5.1.3 Parallel forms of name")],
  },
  {
    key: "authority_uris",
    label: "Identifier URIs",
    help: "The same entity in a shared authority file: LCNAF (id.loc.gov), VIAF, Wikidata or SNAC.",
    kind: "link",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [isaar("5.1.4 Standardized forms of name according to other rules")],
  },
  {
    key: "corporate_identifiers",
    label: "Identifiers for corporate bodies",
    help: "Official numbers an organization was registered under, such as a charter or tax-exempt number.",
    kind: "text",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [
      isaar("5.1.6 Identifiers for corporate bodies"),
      dacs("10.4 Identifiers for Corporate Bodies"),
    ],
  },
  {
    key: "dates_of_existence",
    label: "Dates of existence",
    help: "Birth and death, or founding and ending, as EDTF (1880/1950, 1946/.., 18XX). Unknown: XXXX. Staff only until the organization chooses to publish it: a living person's birth date is private.",
    kind: "date",
    required: true,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isaar("5.2.1 Dates of existence"), dacs("11.1 Dates of Existence")],
  },
  {
    key: "history",
    label: "History or biography",
    help: "Published once the record is. Leave out private details of living people.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isaar("5.2.2 History"), dacs("11.2 Historical Summary")],
  },
  {
    key: "places",
    label: "Places",
    help: "Staff only until the organization chooses to publish it: for a person this can be where a living person lives.",
    kind: "place",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    standards: [isaar("5.2.3 Places"), dacs("11.3 Places")],
  },
  {
    key: "legal_status",
    label: "Legal status",
    help: "For organizations: a corporation, a nonprofit, a government office.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isaar("5.2.4 Legal status"), dacs("11.4 Legal Status")],
  },
  {
    key: "functions",
    label: "Functions, occupations and activities",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [
      isaar("5.2.5 Functions, occupations and activities"),
      dacs("11.5 Functions, Occupations, and Activities"),
    ],
  },
  {
    key: "mandates",
    label: "Mandates or source of authority",
    help: "For organizations: the law, charter or by-laws it acts under.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [
      isaar("5.2.6 Mandates/sources of authority"),
      dacs("11.6 Mandates/Source of Authority"),
    ],
  },
  {
    key: "internal_structure",
    label: "Internal structure or genealogy",
    help: "Staff only until the organization chooses to publish it: a genealogy can name living family members.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [
      isaar("5.2.7 Internal structures/genealogy"),
      dacs("11.7 Internal Structure/Genealogy"),
    ],
  },
  {
    key: "general_context",
    label: "General context",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [isaar("5.2.8 General context")],
  },
  {
    key: "parents",
    label: "Parents",
    help: "Staff only until the organization chooses to publish it: family relationships can name living people.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: "children",
    label: "Children",
    help: "Staff only until the organization chooses to publish it: family relationships can name living people.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: "spouses",
    label: "Spouses",
    help: "Staff only until the organization chooses to publish it: family relationships can name living people.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: "siblings",
    label: "Siblings",
    help: "Staff only until the organization chooses to publish it: family relationships can name living people.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: "member_of",
    label: "Member of",
    help: "Staff only until the organization chooses to publish it: membership can say a living person belongs to a church, union or party.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: "members",
    label: "Members",
    help: "Staff only until the organization chooses to publish it: membership can say a living person belongs to a church, union or party.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: "predecessors",
    label: "Predecessors",
    help: "Organizations this one took over from.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: "successors",
    label: "Successors",
    help: "Organizations that took over from this one.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: "related_agents",
    label: "Other related people and organizations",
    help: "Staff only until the organization chooses to publish it: a relationship can name living people.",
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    recordKinds: ["agent"],
    standards: [isaar("5.3.2 Category of relationship"), dacs("12.3 Nature of Relationship")],
  },
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement for the authority record",
    help: "The license the description itself is shared under, such as CC0. A rightsstatements.org statement or Creative Commons license URI.",
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dacs("13.11 Rights Statement for Archival Authority Records")],
  },
  {
    key: "description_rules",
    label: "Rules or conventions",
    help: "Staff only. Such as DACS, RDA or ISAAR(CPF).",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isaar("5.4.3 Rules and/or conventions"), dacs("13.3 Rules or Conventions")],
  },
  {
    key: "description_status",
    label: "Status",
    help: "Staff only.",
    kind: "list",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    options: [
      { value: "draft", label: "Draft" },
      { value: "revised", label: "Revised" },
      { value: "final", label: "Final" },
    ],
    standards: [isaar("5.4.4 Status"), dacs("13.4 Status")],
  },
  {
    key: "level_of_detail",
    label: "Level of detail",
    help: "Staff only.",
    kind: "list",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    options: [
      { value: "minimal", label: "Minimal" },
      { value: "partial", label: "Partial" },
      { value: "full", label: "Full" },
    ],
    standards: [isaar("5.4.5 Level of detail"), dacs("13.5 Level of Detail")],
  },
  {
    key: "description_dates",
    label: "Dates of creation and revision",
    help: "Staff only. When the description was made and revised, and by whom.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [
      isaar("5.4.6 Dates of creation, revision or deletion"),
      dacs("13.6 Date(s) of Authority Record Creation and Revision"),
    ],
  },
  {
    key: "description_languages",
    label: "Languages or scripts of the description",
    help: "Staff only.",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    standards: [isaar("5.4.7 Language(s) and script(s)"), dacs("13.7 Languages or Scripts")],
  },
  {
    key: "sources",
    label: "Sources",
    help: "Staff only until the organization chooses to publish it: sources can name private informants and family members.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isaar("5.4.8 Sources"), dacs("13.8 Sources")],
  },
  {
    key: "maintenance_notes",
    label: "Maintenance notes",
    help: "Staff only.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [isaar("5.4.9 Maintenance notes"), dacs("13.9 Maintenance Information")],
  },
];

// ---------------------------------------------------------------------------
// Spectrum museum objects.

const SPECTRUM_FIELDS: readonly FieldDefinition[] = [
  {
    key: "object_number",
    label: "Object number",
    help: "The number that identifies the object, such as an accession number.",
    kind: "identifier",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Object number")],
  },
  {
    key: "other_numbers",
    label: "Other numbers",
    help: "Staff only. Earlier, temporary or field numbers.",
    kind: "identifier",
    required: false,
    repeatable: true,
    visibility: "staff",
    inherited: false,
    standards: [spectrum("Other number"), spectrum("Other number type")],
  },
  {
    key: "object_name",
    label: "Object name",
    help: "What the object is, such as chair or postcard, ideally from Nomenclature.",
    kind: "controlled_term",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Object name")],
  },
  // Nomenclature's hierarchy above the object name (S-558b, D-588): filled
  // by the Object name picker, optional, typed by hand where it isn't used.
  {
    key: "object_category",
    label: "Object category",
    help: "The Nomenclature category the object name is in, such as Tools & Equipment for Materials. Filled when a Nomenclature term is picked.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    maxLength: 200,
    standards: [spectrum("Object name level")],
  },
  {
    key: "object_class",
    label: "Object class",
    help: "The Nomenclature class the object name is in. Filled when a Nomenclature term is picked.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    maxLength: 200,
    standards: [spectrum("Object name level")],
  },
  {
    key: "object_sub_class",
    label: "Object sub-class",
    help: "The Nomenclature sub-class the object name is in, where it has one. Filled when a Nomenclature term is picked.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    maxLength: 200,
    standards: [spectrum("Object name level")],
  },
  {
    key: "number_of_objects",
    label: "Number of objects",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    maxLength: 50,
    standards: [spectrum("Number of objects")],
  },
  {
    key: "brief_description",
    label: "Brief description",
    kind: "long_text",
    required: true,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Brief description")],
  },
  {
    key: "physical_description",
    label: "Physical description",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Physical description")],
  },
  {
    key: "materials",
    label: "Materials",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Material")],
  },
  {
    key: "dimensions",
    label: "Dimensions",
    help: "One measurement each, such as height 45 cm.",
    kind: "text",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [
      spectrum("Dimension"),
      spectrum("Dimension value"),
      spectrum("Dimension measurement unit"),
    ],
  },
  {
    key: "inscriptions",
    label: "Inscriptions",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Inscription content"), spectrum("Inscription description")],
  },
  {
    key: "production_date",
    label: "Date made",
    kind: "date",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Object production date")],
  },
  {
    key: "makers",
    label: "Makers",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Object production person"), spectrum("Object production organisation")],
  },
  {
    key: "production_place",
    label: "Place made",
    kind: "place",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Object production place")],
  },
  {
    key: "techniques",
    label: "Techniques",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Technique")],
  },
  {
    key: "subjects",
    label: "Subjects",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Content - concept")],
  },
  {
    key: "associated_places",
    label: "Associated places",
    kind: "place",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Associated place")],
  },
  {
    key: "object_history",
    label: "History",
    help: "Staff only until the organization chooses to publish it: earlier owners and donors can be private people.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [spectrum("Object history note")],
  },
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [spectrum("Rights information (information group)")],
  },
  {
    key: "acquisition_method",
    label: "Acquisition method",
    help: "Staff only.",
    kind: "list",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    options: [
      { value: "gift", label: "Gift" },
      { value: "bequest", label: "Bequest" },
      { value: "purchase", label: "Purchase" },
      { value: "transfer", label: "Transfer" },
      { value: "field_collection", label: "Field collection" },
      { value: "found_in_collection", label: "Found in collection" },
      { value: "unknown", label: "Unknown" },
    ],
    standards: [spectrum("Acquisition method")],
  },
  {
    key: "acquisition_source",
    label: "Acquisition source",
    help: "Staff only. The donor, seller or lender the object came from.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [spectrum("Acquisition source")],
  },
  {
    key: "acquisition_date",
    label: "Acquisition date",
    help: "Staff only.",
    kind: "date",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [spectrum("Acquisition date")],
  },
  {
    key: "acquisition_note",
    label: "Acquisition note",
    help: "Staff only. Terms, provisos and the reason for acquiring.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [
      spectrum("Acquisition note"),
      spectrum("Acquisition provisos"),
      spectrum("Acquisition reason"),
    ],
  },
  {
    key: "credit_line",
    label: "Credit line",
    help: "Staff only until the organization decides to publish credit lines: it names the donor.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [spectrum("Credit line")],
  },
  {
    key: "current_location",
    label: "Current location",
    help: "Staff only.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [spectrum("Current location")],
  },
  {
    key: "valuation",
    label: "Valuation and insurance",
    help: "Staff only. Values, who set them and when, and insurance details.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [spectrum("Object valuation information (information group)")],
  },
  {
    key: "comments",
    label: "Internal comments",
    help: "Staff only.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [spectrum("Comments")],
  },
];

// ---------------------------------------------------------------------------
// Dublin Core digital assets.

const DIGITAL_ASSET_FIELDS: readonly FieldDefinition[] = [
  {
    key: "identifier",
    label: "Identifier",
    kind: "identifier",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("identifier")],
  },
  {
    key: "resource_type",
    label: "Type",
    kind: "list",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    // The DCMI Type Vocabulary (http://purl.org/dc/dcmitype/).
    options: [
      { value: "StillImage", label: "Still image" },
      { value: "Image", label: "Image" },
      { value: "MovingImage", label: "Moving image" },
      { value: "Sound", label: "Sound" },
      { value: "Text", label: "Text" },
      { value: "Dataset", label: "Dataset" },
      { value: "Software", label: "Software" },
      { value: "InteractiveResource", label: "Interactive resource" },
      { value: "PhysicalObject", label: "Physical object" },
      { value: "Collection", label: "Collection" },
      { value: "Event", label: "Event" },
      { value: "Service", label: "Service" },
    ],
    standards: [dcterms("type")],
  },
  {
    key: "date_created",
    label: "Date created",
    help: "When the original was made, as EDTF. When the file was made goes in Digitization notes.",
    kind: "date",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("created")],
  },
  {
    key: "creators",
    label: "Creators",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dcterms("creator")],
  },
  {
    key: "description",
    label: "Description",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("description")],
  },
  {
    key: "extent",
    label: "Extent",
    help: "Such as 12 pages or 3 minutes 20 seconds.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("extent")],
  },
  {
    key: "source",
    label: "Source",
    help: "Staff only until the organization chooses to publish it: the original may be privately owned.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
  },
  {
    key: "languages",
    label: "Languages",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dcterms("language")],
  },
  {
    key: "subjects",
    label: "Subjects",
    kind: "controlled_term",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dcterms("subject")],
  },
  {
    key: "places",
    label: "Places",
    kind: "place",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dcterms("spatial")],
  },
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("rights")],
  },
  {
    key: "rights_holder",
    label: "Rights holder",
    help: "Staff only until the organization chooses to publish it: the holder can be a private person.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
  },
  {
    key: "digitization_notes",
    label: "Digitization notes",
    help: "Staff only. When and how the file was made: equipment, settings and who made it.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
  },
];

// ---------------------------------------------------------------------------
// Places (S-371a, D-370): named places as records of their own, so items
// link to one place record instead of repeating its name. The record's
// title is the place's preferred name and its `coordinates` (a WGS 84
// point) are the record's own, not a field (records.ts). Linked from other
// records, a place goes out as Dublin Core `spatial` and EAD `geogname`.

/**
 * The key of a place's list field saying how sure its map position is
 * (T-210b, D-1200). The database reads it by this key
 * (`public_record_points`, 1172): `exact` is a checked position; `area`
 * is a town, street or neighborhood, which never stands in for a record that
 * only links to it; anything else, or nothing, is approximate and said so.
 */
export const PLACE_CERTAINTY_KEY = "location_certainty";

/**
 * When a place stood and how sure its position is (T-210e): dates as EDTF,
 * whose `~` and `?` say how sure each is. No Dublin Core term is cited, so
 * nothing of them is public until a page that draws them is built (T-211,
 * T-212). Notes, sources and the certainty are staff only.
 */
function placeHistoryFields(): FieldDefinition[] {
  const one = (
    key: string,
    label: string,
    kind: FieldDefinition["kind"],
    help: string,
    element: string,
    extra: Partial<FieldDefinition> = {},
  ): FieldDefinition => ({
    key,
    label,
    help,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [ead(element)],
    ...extra,
  });
  return [
    one(
      "opened",
      "Opened or built",
      "date",
      "When it was built, opened or laid out: 1902, 1922~ for about, 1909? for uncertain. Leave it empty when nobody knows.",
      "date",
    ),
    one(
      "closed",
      "Closed or gone",
      "date",
      "When it closed, burned or was taken down. Empty means not known, never that it still stands: say that under What became of it.",
      "date",
    ),
    one("standing", "What became of it", "list", "Whether it is there today.", "event", {
      options: [
        { value: "standing", label: "Still standing" },
        { value: "moved", label: "Moved to another place" },
        { value: "gone", label: "Gone" },
        { value: "unknown", label: "Not known" },
      ],
    }),
    one("moved", "Moved", "date", "When it was moved, one date for each move.", "chronitem", {
      repeatable: true,
    }),
    one(
      "move_notes",
      "Where it moved",
      "long_text",
      "From where to where. The map position is where it stands, or last stood, now.",
      "event",
      { visibility: "staff" },
    ),
    one(
      "date_source",
      "Where the dates come from",
      "long_text",
      "The book, map, deed or marker.",
      "source",
      { visibility: "staff" },
    ),
    one(
      PLACE_CERTAINTY_KEY,
      "How sure the map position is",
      "list",
      "Empty is shown as approximate. A town, street or neighborhood is never used as the position of a photo that is only linked to it.",
      "geographiccoordinates",
      {
        visibility: "staff",
        options: [
          { value: "exact", label: "Exact: checked on a map, survey or marker" },
          { value: "approximate", label: "Approximate: an estimate" },
          { value: "area", label: "A town, street or area, not one spot" },
        ],
      },
    ),
  ];
}

const PLACE_FIELDS: readonly FieldDefinition[] = [
  {
    key: "alternate_names",
    label: "Other names",
    help: "Earlier, later or other names for the place, such as a town's former name. One per line.",
    kind: "text",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [dcterms("alternative"), ead("geogname")],
  },
  {
    key: "address",
    label: "Street address",
    help: "Staff only until the organization chooses to publish it: a house's address can point to where a living person lives.",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    standards: [ead("addressline")],
  },
  {
    key: "description",
    label: "Description",
    help: "What the place is or was, and its history in brief.",
    kind: "long_text",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("description")],
  },
  {
    key: "parent_place",
    label: "Part of",
    help: "The larger place this one is in, such as the town a building stands in. Shown on the public site only when that place is published too.",
    kind: "record_link",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    recordKinds: ["place"],
    standards: [dcterms("isPartOf"), ead("geogname")],
  },
  ...placeHistoryFields(),
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("rights")],
  },
];

// ---------------------------------------------------------------------------

export const DACS_ARCHIVAL_UNIT_PRESET: TemplatePreset = deepFreeze({
  key: "dacs-archival-unit",
  label: "Archival unit (DACS)",
  description:
    "Describing Archives: A Content Standard (SAA, second edition). Each field cites its DACS element number.",
  appliesTo: ["archival_unit"],
  fields: DACS_FIELDS,
});

export const ISADG_ARCHIVAL_UNIT_PRESET: TemplatePreset = deepFreeze({
  key: "isadg-archival-unit",
  label: "Archival unit (ISAD(G))",
  description:
    "ISAD(G): General International Standard Archival Description (ICA, second edition). Each field cites its ISAD(G) element number.",
  appliesTo: ["archival_unit"],
  fields: ISADG_FIELDS,
});

export const RAD_ARCHIVAL_UNIT_PRESET: TemplatePreset = deepFreeze({
  key: "rad-archival-unit",
  label: "Archival unit (RAD)",
  description:
    "Rules for Archival Description (Canadian Council of Archives, 2008 revision). Each field cites its RAD rule, or ISAD(G)'s element where RAD has none.",
  appliesTo: ["archival_unit"],
  fields: RAD_FIELDS,
});

export const ISAAR_CPF_AGENT_PRESET: TemplatePreset = deepFreeze({
  key: "isaar-cpf-agent",
  label: "Person, family or organization (ISAAR(CPF) and DACS)",
  description:
    "Authority records, as ISAAR(CPF) (ICA, second edition) and DACS Part II describe them. The record's title is the authorized form of the name.",
  appliesTo: ["agent"],
  fields: AGENT_FIELDS,
});

export const PLACE_PRESET: TemplatePreset = deepFreeze({
  key: "place-authority",
  label: "Place",
  description:
    "Named places (towns, buildings, streets, landmarks) as records that items link to. The record's title is the place's name and its map position is the record's own; linked from other records it goes out as Dublin Core spatial and EAD geogname.",
  appliesTo: ["place"],
  fields: PLACE_FIELDS,
});

export const SPECTRUM_OBJECT_PRESET: TemplatePreset = deepFreeze({
  key: "spectrum-object",
  label: "Museum object (Spectrum)",
  description:
    "Spectrum 5.1 (Collections Trust) cataloguing and acquisition. Each field cites its Spectrum unit of information.",
  appliesTo: ["object"],
  fields: SPECTRUM_FIELDS,
});

export const DIGITAL_ASSET_PRESET: TemplatePreset = deepFreeze({
  key: "dublin-core-digital-asset",
  label: "Digital asset (Dublin Core)",
  description:
    "DCMI Metadata Terms, for scans, recordings and born-digital files. Each field cites its Dublin Core term.",
  appliesTo: ["digital_asset"],
  fields: DIGITAL_ASSET_FIELDS,
});

// ---------------------------------------------------------------------------
// Library books (T-149, D-472): a library catalogue's form, each field
// citing the MARC 21 bibliographic field it is copied from and to.

/** MARC 21 bibliographic fields (Library of Congress). */
function marc21(element: string): StandardMapping {
  return { standard: "marc21", element };
}

function bookField(
  key: string,
  label: string,
  kind: "text" | "long_text" | "date",
  standards: readonly StandardMapping[],
  extra: { help?: string; repeatable?: boolean; required?: boolean; staff?: boolean } = {},
): FieldDefinition {
  return {
    key,
    label,
    ...(extra.help === undefined ? {} : { help: extra.help }),
    kind,
    required: extra.required ?? false,
    repeatable: extra.repeatable ?? false,
    visibility: extra.staff === true ? "staff" : "public",
    inherited: false,
    standards,
  };
}

const BOOK_FIELDS: readonly FieldDefinition[] = [
  bookField(
    "authors",
    "Authors",
    "text",
    [marc21("100 $a"), marc21("700 $a"), dcterms("creator")],
    {
      repeatable: true,
      help: "As on the title page, surname first (Smith, Jane). One per line.",
    },
  ),
  bookField("subtitle", "Subtitle", "text", [marc21("245 $b")]),
  bookField("statement_of_responsibility", "Statement of responsibility", "text", [
    marc21("245 $c"),
  ]),
  bookField("edition", "Edition", "text", [marc21("250 $a")], { help: "Such as 2nd ed." }),
  bookField("publication_place", "Place of publication", "text", [marc21("264 $a")]),
  bookField("publisher", "Publisher", "text", [marc21("264 $b"), dcterms("publisher")]),
  bookField("publication_date", "Date of publication", "date", [marc21("264 $c"), dcterms("date")]),
  bookField("pages", "Pages and size", "text", [marc21("300 $a"), marc21("300 $c")], {
    help: "Such as xii, 340 pages ; 24 cm.",
  }),
  bookField("series", "Series", "text", [marc21("490 $a")], { repeatable: true }),
  bookField("isbn", "ISBN", "text", [marc21("020 $a"), dcterms("identifier")], {
    repeatable: true,
    help: "ISBN-13 or ISBN-10; checked and kept as ISBN-13 when copied from a record.",
  }),
  bookField("lc_call_number", "LC call number", "text", [marc21("050 $a $b")], {
    help: "Library of Congress Classification, such as F394.G2 S65 1998.",
  }),
  bookField("dewey_number", "Dewey number", "text", [marc21("082 $a")], {
    help: "Dewey Decimal Classification, such as 976.4139.",
  }),
  bookField("local_call_number", "Local call number", "text", [marc21("090 $a")], {
    help: "Your library's own number, when it shelves by neither.",
  }),
  bookField(
    "subjects",
    "Subjects",
    "text",
    [marc21("650 $a"), marc21("651 $a"), dcterms("subject")],
    {
      repeatable: true,
      help: "Library of Congress Subject Headings where you can. One per line.",
    },
  ),
  bookField("language", "Language", "text", [
    marc21("041 $a"),
    marc21("008/35-37"),
    dcterms("language"),
  ]),
  bookField("summary", "Summary", "long_text", [marc21("520 $a"), dcterms("abstract")]),
  bookField("general_note", "General note", "long_text", [marc21("500 $a")]),
  bookField("copy_number", "Copy", "text", [marc21("852 $t")], {
    help: "Which copy this is, when the library has more than one.",
  }),
  bookField("shelf_location", "Shelf location", "text", [marc21("852 $b"), marc21("852 $c")], {
    help: "Where to find it, such as Research room, shelf 4.",
  }),
  bookField("staff_notes", "Staff notes", "long_text", [marc21("590 $a")], {
    staff: true,
    help: "Staff only: condition, donor, where it came from.",
  }),
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [marc21("540 $a"), dcterms("rights")],
  },
];

export const LIBRARY_BOOK_PRESET: TemplatePreset = deepFreeze({
  key: "library-book",
  label: "Library book (MARC 21)",
  description:
    "A library catalogue's form for books and other printed works, as in a small library or research room. Each field cites the MARC 21 field it is copied from.",
  appliesTo: ["object"],
  fields: BOOK_FIELDS,
});

// ---------------------------------------------------------------------------
// Newspapers (T-118, D-444): a title and its issues, both archival units. A
// title (filed at the collection or series level) cites the MARC 21 fields
// a serial's catalogue record uses (CONSER, as the Library of Congress's
// Chronicling America and NDNP batches carry them); an issue (filed under its
// title at the file or item level) cites the MODS elements an NDNP issue's
// METS record uses for its date, volume, number and edition. An issue's
// pages are its files, in their order, each with its page text (T-117).

/** MODS 3 elements by path (Library of Congress), as NDNP issue records use them. */
function mods(element: string): StandardMapping {
  return { standard: "mods", element };
}

function newspaperField(
  key: string,
  label: string,
  kind: "text" | "long_text" | "date",
  standards: readonly StandardMapping[],
  extra: {
    help?: string;
    repeatable?: boolean;
    required?: boolean;
    staff?: boolean;
    sortable?: boolean;
  } = {},
): FieldDefinition {
  return {
    key,
    label,
    ...(extra.help === undefined ? {} : { help: extra.help }),
    kind,
    required: extra.required ?? false,
    repeatable: extra.repeatable ?? false,
    visibility: extra.staff === true ? "staff" : "public",
    inherited: false,
    standards,
    ...(extra.sortable === true ? { sortable: true } : {}),
  };
}

const NEWSPAPER_RIGHTS_FIELD: FieldDefinition = {
  key: RIGHTS_FIELD_KEY,
  label: "Rights statement",
  help: RIGHTS_HELP,
  kind: "rights",
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  standards: [marc21("540 $a"), dcterms("rights")],
};

const NEWSPAPER_TITLE_FIELDS: readonly FieldDefinition[] = [
  newspaperField(
    "place_of_publication",
    "Place of publication",
    "text",
    [marc21("264 $a"), marc21("752 $a $b $c $d"), dcterms("spatial")],
    { help: "The town the paper was printed in, such as Galveston, Texas." },
  ),
  newspaperField("publisher", "Publisher", "text", [marc21("264 $b"), dcterms("publisher")], {
    repeatable: true,
  }),
  newspaperField(
    "years_published",
    "Years published",
    "date",
    [marc21("008/07-14"), dcterms("date")],
    {
      help: "As a span of years, such as 1898/1935.",
    },
  ),
  newspaperField("publication_dates", "Dates of publication", "text", [marc21("362 $a")], {
    help: "As the paper numbered itself, such as Vol. 1, no. 1 (Mar. 3, 1898)-v. 38, no. 12 (Dec. 1935).",
  }),
  newspaperField("frequency", "Frequency", "text", [marc21("310 $a"), dcterms("description")], {
    help: "Such as Weekly, or Daily (except Sunday).",
  }),
  newspaperField("lccn", "LCCN", "text", [marc21("010 $a"), dcterms("identifier")], {
    help: "The Library of Congress Control Number, such as sn86088296, as the US Newspaper Directory gives it.",
  }),
  newspaperField("issn", "ISSN", "text", [marc21("022 $a"), dcterms("identifier")]),
  newspaperField("oclc_number", "OCLC number", "text", [marc21("035 $a"), dcterms("identifier")]),
  newspaperField(
    "language",
    "Language",
    "text",
    [marc21("041 $a"), marc21("008/35-37"), dcterms("language")],
    { repeatable: true },
  ),
  newspaperField(
    "preceding_titles",
    "Earlier titles",
    "text",
    [marc21("780 $t"), dcterms("replaces")],
    {
      repeatable: true,
      help: "The names the paper had before this one. One per line.",
    },
  ),
  newspaperField(
    "succeeding_titles",
    "Later titles",
    "text",
    [marc21("785 $t"), dcterms("isReplacedBy")],
    { repeatable: true, help: "The names the paper had after this one. One per line." },
  ),
  newspaperField("summary", "About the paper", "long_text", [
    marc21("520 $a"),
    dcterms("description"),
  ]),
  newspaperField(
    "subjects",
    "Subjects",
    "text",
    [marc21("650 $a"), marc21("651 $a"), dcterms("subject")],
    { repeatable: true, help: ACCESS_POINT_HELP },
  ),
  newspaperField("issues_held", "Issues held", "long_text", [marc21("866 $a"), dcterms("extent")], {
    help: "Which issues the collection has, such as 1898-1910; 1912-1935 (some missing).",
  }),
  NEWSPAPER_RIGHTS_FIELD,
  newspaperField("staff_notes", "Staff notes", "long_text", [marc21("590 $a")], {
    staff: true,
    help: "Staff only: where the originals or film came from, and their condition.",
  }),
];

/** The field holding an issue's date: what a title's issues are browsed by (T-118). */
export const NEWSPAPER_ISSUE_DATE_FIELD = "issue_date";

const NEWSPAPER_ISSUE_FIELDS: readonly FieldDefinition[] = [
  newspaperField(
    NEWSPAPER_ISSUE_DATE_FIELD,
    "Date of issue",
    "date",
    [mods("originInfo/dateIssued"), dcterms("date")],
    {
      required: true,
      sortable: true,
      help: "The date printed on the issue, as YYYY-MM-DD. The title's page lists its issues by it.",
    },
  ),
  newspaperField(
    "volume",
    "Volume",
    "text",
    [mods("part/detail[@type='volume']/number"), dcterms("bibliographicCitation")],
    { help: "As printed, such as Vol. 12." },
  ),
  newspaperField(
    "issue_number",
    "Issue number",
    "text",
    [mods("part/detail[@type='issue']/number"), dcterms("bibliographicCitation")],
    { help: "As printed, such as No. 30." },
  ),
  newspaperField(
    "edition",
    "Edition",
    "text",
    [mods("part/detail[@type='edition']/caption"), dcterms("bibliographicCitation")],
    { help: "When there was more than one a day, such as Evening edition." },
  ),
  newspaperField(
    "missing_pages",
    "Missing or damaged pages",
    "long_text",
    [mods("note"), dcterms("description")],
    { help: "Such as Pages 3 and 4 missing." },
  ),
  NEWSPAPER_RIGHTS_FIELD,
  newspaperField("staff_notes", "Staff notes", "long_text", [mods("note")], {
    staff: true,
    help: "Staff only: the issue's source and condition.",
  }),
];

export const NEWSPAPER_TITLE_PRESET: TemplatePreset = deepFreeze({
  key: "newspaper-title",
  label: "Newspaper title",
  description:
    "A newspaper as a whole: file it as a collection, with each issue filed under it. Each field cites the MARC 21 field a serial's catalogue record uses.",
  appliesTo: ["archival_unit"],
  fields: NEWSPAPER_TITLE_FIELDS,
});

export const NEWSPAPER_ISSUE_PRESET: TemplatePreset = deepFreeze({
  key: "newspaper-issue",
  label: "Newspaper issue",
  description:
    "One issue of a newspaper, filed under its title, with its pages as its files in order. The title's public page lists issues by their date.",
  appliesTo: ["archival_unit"],
  fields: NEWSPAPER_ISSUE_FIELDS,
});

// ---------------------------------------------------------------------------
// Language materials (T-175, D-556): a word or phrase of a language as a
// record, as Mukurtu's dictionary has one. An entry is an archival unit
// (level item) of its own record type, so it is described, reviewed,
// published, put under a cultural protocol (T-172) and given TK Labels
// (T-173) as any record is, and filed under a word list (an archival unit
// above it). Its recordings are digital assets that represent it; its
// speakers are agents, credited by link.

/** TEI Lex-0, the TEI's baseline for dictionaries (DARIAH, 2018 onward), by element. */
function lex0(element: string): StandardMapping {
  return { standard: "tei-lex-0", element };
}

function word(
  key: string,
  label: string,
  kind: FieldDefinition["kind"],
  help: string,
  standards: readonly StandardMapping[],
  more: Partial<FieldDefinition> = {},
): FieldDefinition {
  return {
    key,
    label,
    help,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards,
    ...more,
  };
}

/** The parts of speech a dictionary entry offers (a local list; any language's grammar fits "other"). */
export const PARTS_OF_SPEECH: readonly { readonly value: string; readonly label: string }[] =
  Object.freeze(
    [
      { value: "noun", label: "Noun" },
      { value: "verb", label: "Verb" },
      { value: "adjective", label: "Adjective" },
      { value: "adverb", label: "Adverb" },
      { value: "pronoun", label: "Pronoun" },
      { value: "preposition", label: "Preposition or postposition" },
      { value: "conjunction", label: "Conjunction" },
      { value: "interjection", label: "Interjection" },
      { value: "particle", label: "Particle" },
      { value: "numeral", label: "Numeral" },
      { value: "phrase", label: "Phrase or expression" },
      { value: "other", label: "Other" },
    ].map((o) => Object.freeze(o)),
  );

const DICTIONARY_FIELDS: readonly FieldDefinition[] = [
  word(
    "language",
    "Language",
    "controlled_term",
    "The language the word or phrase is in. The title is the word as it is usually written.",
    [dcterms("language")],
    { required: true },
  ),
  word(
    "variants",
    "Other spellings",
    "text",
    "Other ways the word is written or spelled, one each: older spellings, other scripts, dialect forms.",
    [dcterms("alternative")],
    { repeatable: true },
  ),
  word(
    "pronunciation",
    "Pronunciation",
    "text",
    "How it is said, in the International Phonetic Alphabet or a spelling a reader can follow.",
    [dcterms("description")],
  ),
  word("part_of_speech", "Part of speech", "list", "What kind of word it is.", [dcterms("type")], {
    options: PARTS_OF_SPEECH,
  }),
  word(
    "translations",
    "Translations",
    "text",
    "The word in another language, one each, such as English: grandmother.",
    [dcterms("description")],
    { repeatable: true },
  ),
  word(
    "definition",
    "Definition",
    "long_text",
    "What it means, in the community's own words where they give them.",
    [dcterms("description")],
  ),
  word(
    "examples",
    "Example sentences",
    "long_text",
    "A sentence that uses it, with its translation, one each.",
    [dcterms("description")],
    { repeatable: true },
  ),
  word(
    "speakers",
    "Speakers",
    "record_link",
    "The people heard in its recordings or who gave the word, credited on the public page.",
    [dcterms("contributor")],
    { repeatable: true, recordKinds: ["agent"] },
  ),
  word(
    "recordings",
    "Recordings",
    "record_link",
    "Recordings of it being said. A recording can also be added as a file that represents this word.",
    [dcterms("hasFormat")],
    { repeatable: true, recordKinds: ["digital_asset"] },
  ),
  word(
    "appears_in",
    "Appears in",
    "record_link",
    "The letters, recordings, objects and other records the word appears in.",
    [dcterms("relation")],
    { repeatable: true, recordKinds: ["object", "archival_unit", "digital_asset"] },
  ),
  word(
    "related_words",
    "Related words",
    "record_link",
    "Other entries: the same root, a word it comes from, one with the opposite meaning.",
    [dcterms("relation")],
    { repeatable: true, recordKinds: ["archival_unit"] },
  ),
  word(
    "sources",
    "Sources",
    "long_text",
    "Staff only until the organization chooses to publish it: where the entry comes from, such as a speaker's visit, a word list or a published dictionary.",
    [lex0("bibl")],
    { visibility: "staff" },
  ),
  word(
    "staff_notes",
    "Staff notes",
    "long_text",
    "Staff only: questions to ask the community, spellings to check.",
    [lex0("note")],
    { visibility: "staff" },
  ),
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: true,
    standards: [dcterms("rights")],
  },
];

export const DICTIONARY_ENTRY_PRESET: TemplatePreset = deepFreeze({
  key: "dictionary-entry",
  label: "Dictionary entry",
  description:
    "A word or phrase of a language, as an item filed under a word list: its spellings, pronunciation, part of speech, translations, definition, example sentences, speakers and recordings, and the records it appears in.",
  appliesTo: ["archival_unit"],
  fields: DICTIONARY_FIELDS,
});

// ---------------------------------------------------------------------------
// Ready-made profiles' object templates (T-177, D-481): fine art, anthropology
// and archaeology, and natural history. Each is the Spectrum object form (the
// museum standard Oculus already carries) with the fields that kind of
// collection adds, so every object keeps the same field keys, the same
// Dublin Core mapping and the same exports. Fields that can point to where a
// living person, a grave, a find site or an endangered species is are staff
// only to begin with (the rule at the top of this file).

function darwin(term: string): StandardMapping {
  // Darwin Core's terms are at http://rs.tdwg.org/dwc/terms/<term>; as the other
  // standards' citations do, the field names the term and gives no URI.
  return { standard: "darwin-core", element: term };
}
function nagpra(element: string): StandardMapping {
  return { standard: "nagpra", element };
}

/** The Spectrum object fields with `extra` put in just before the rights statement. */
function objectFieldsWith(extra: readonly FieldDefinition[]): readonly FieldDefinition[] {
  const at = SPECTRUM_FIELDS.findIndex((f) => f.key === RIGHTS_FIELD_KEY);
  return [...SPECTRUM_FIELDS.slice(0, at), ...extra, ...SPECTRUM_FIELDS.slice(at)];
}

function extraField(
  key: string,
  label: string,
  kind: "text" | "long_text" | "controlled_term" | "date",
  visibility: "public" | "staff",
  help: string | undefined,
  standards: readonly StandardMapping[],
  repeatable = false,
): FieldDefinition {
  return {
    key,
    label,
    ...(help === undefined ? {} : { help }),
    kind,
    required: false,
    repeatable,
    visibility,
    inherited: false,
    ...(kind === "text" ? { maxLength: 500 } : {}),
    ...(standards.length === 0 ? {} : { standards }),
  };
}

const FINE_ART_FIELDS = objectFieldsWith([
  extraField(
    "artist_dates",
    "Artist's dates and nationality",
    "text",
    "public",
    "For example: 1880 to 1950, American.",
    [spectrum("Object production person")],
  ),
  extraField(
    "signature_marks",
    "Signature and marks",
    "long_text",
    "public",
    "Where the work is signed, dated or marked, and what the marks say.",
    [spectrum("Inscription content")],
  ),
  extraField(
    "edition",
    "Edition",
    "text",
    "public",
    "For a print, cast or photograph: the number in the edition, such as 12 of 50.",
    [spectrum("Physical description")],
  ),
  extraField(
    "style_period",
    "Style or movement",
    "controlled_term",
    "public",
    undefined,
    [spectrum("Content - concept")],
    true,
  ),
  extraField("framed_dimensions", "Framed or mounted dimensions", "text", "public", undefined, [
    spectrum("Dimension"),
  ]),
  extraField(
    "exhibition_history",
    "Exhibition history",
    "long_text",
    "public",
    "Shows the work has been in, with dates.",
    [spectrum("Exhibition procedure (information group)")],
  ),
  extraField(
    "provenance",
    "Provenance",
    "long_text",
    "staff",
    "Staff only: the chain of owners. Earlier owners can be private people.",
    [spectrum("Object history note")],
  ),
  extraField(
    "insurance_value_note",
    "Appraisal and insurance note",
    "long_text",
    "staff",
    "Staff only. Values themselves belong in Valuation.",
    [spectrum("Valuation information group")],
  ),
]);

export const FINE_ART_OBJECT_PRESET: TemplatePreset = deepFreeze({
  key: "fine-art-object",
  label: "Fine art object",
  description:
    "Paintings, prints, drawings, sculpture and photographs as works of art: the Spectrum object form with the artist's dates, signature and marks, edition, style, exhibition history and provenance added.",
  appliesTo: ["object"],
  fields: FINE_ART_FIELDS,
});

const ANTHROPOLOGY_FIELDS = objectFieldsWith([
  extraField(
    "culture",
    "Culture or people",
    "controlled_term",
    "staff",
    "Staff only until the community the object belongs to has been asked how it should be described.",
    [spectrum("Object production organisation")],
    true,
  ),
  extraField(
    "cultural_affiliation",
    "Cultural affiliation",
    "text",
    "staff",
    "Staff only: the determination of which people the object is affiliated with, and who made it. Not legal advice; the NAGPRA tools record the formal steps.",
    [nagpra("Cultural affiliation")],
    true,
  ),
  extraField(
    "nagpra_status",
    "NAGPRA review",
    "text",
    "staff",
    "Staff only: whether the object has been reviewed under NAGPRA and what was decided. The NAGPRA tools, once turned on, hold the full record.",
    [nagpra("Summary and inventory")],
  ),
  extraField(
    "excavation_site",
    "Site or excavation",
    "text",
    "staff",
    "Staff only: the site name or number. Exact locations of finds and graves are never public.",
    [darwin("locality")],
  ),
  extraField(
    "excavation_context",
    "Context",
    "long_text",
    "staff",
    "Staff only: trench, unit, layer or level, and what was found with it.",
    [spectrum("Object history note")],
  ),
  extraField("collected_by", "Excavated or collected by", "text", "staff", undefined, [
    darwin("recordedBy"),
  ]),
  extraField("collection_date", "Date excavated or collected", "date", "staff", undefined, [
    darwin("eventDate"),
  ]),
  extraField(
    "handling_restrictions",
    "Handling and viewing notes",
    "long_text",
    "staff",
    "Staff only: any limits on who may handle, photograph or see the object, as asked by the community it belongs to.",
    [spectrum("Acquisition provisos")],
  ),
]);

export const ANTHROPOLOGY_OBJECT_PRESET: TemplatePreset = deepFreeze({
  key: "anthropology-object",
  label: "Anthropology and archaeology object",
  description:
    "Ethnographic and archaeological objects: the Spectrum object form with culture, site and excavation context, who collected it and NAGPRA fields. The sensitive fields are staff only to begin with.",
  appliesTo: ["object"],
  fields: ANTHROPOLOGY_FIELDS,
});

const NATURAL_HISTORY_FIELDS = objectFieldsWith([
  extraField(
    "scientific_name",
    "Scientific name",
    "text",
    "public",
    "The name of the taxon as identified, such as Quercus alba.",
    [darwin("scientificName")],
  ),
  extraField("taxon_rank", "Taxon rank", "text", "public", "Species, genus, family and so on.", [
    darwin("taxonRank"),
  ]),
  extraField("kingdom", "Kingdom", "text", "public", undefined, [darwin("kingdom")]),
  extraField("phylum", "Phylum", "text", "public", undefined, [darwin("phylum")]),
  extraField("class_name", "Class", "text", "public", undefined, [darwin("class")]),
  extraField("order_name", "Order", "text", "public", undefined, [darwin("order")]),
  extraField("family", "Family", "text", "public", undefined, [darwin("family")]),
  extraField("genus", "Genus", "text", "public", undefined, [darwin("genus")]),
  extraField("specific_epithet", "Specific epithet", "text", "public", undefined, [
    darwin("specificEpithet"),
  ]),
  extraField(
    "common_name",
    "Common name",
    "text",
    "public",
    undefined,
    [darwin("vernacularName")],
    true,
  ),
  extraField(
    "identified_by",
    "Identified by",
    "text",
    "staff",
    "Staff only: who identified the specimen, and when.",
    [darwin("identifiedBy")],
  ),
  extraField(
    "type_status",
    "Type status",
    "text",
    "public",
    "Holotype, paratype and so on, when the specimen is a type.",
    [darwin("typeStatus")],
  ),
  extraField("collector", "Collector", "text", "staff", "Staff only.", [darwin("recordedBy")]),
  extraField("collecting_date", "Date collected", "date", "public", undefined, [
    darwin("eventDate"),
  ]),
  extraField(
    "locality",
    "Locality",
    "text",
    "staff",
    "Staff only: where it was collected. Public localities can lead poachers to rare species.",
    [darwin("locality")],
  ),
  extraField("state_province", "State or province", "text", "public", undefined, [
    darwin("stateProvince"),
  ]),
  extraField("country", "Country", "text", "public", undefined, [darwin("country")]),
  extraField("habitat", "Habitat", "text", "public", undefined, [darwin("habitat")]),
  extraField(
    "preparations",
    "Preparation",
    "text",
    "public",
    "How the specimen is kept: pressed, skin, in alcohol, slide.",
    [darwin("preparations")],
  ),
  extraField("life_stage_sex", "Life stage and sex", "text", "public", undefined, [
    darwin("lifeStage"),
    darwin("sex"),
  ]),
]);

export const NATURAL_HISTORY_SPECIMEN_PRESET: TemplatePreset = deepFreeze({
  key: "natural-history-specimen",
  label: "Natural history specimen",
  description:
    "Plants, animals, fossils and minerals: the Spectrum object form with taxonomy and collecting fields named as Darwin Core's terms. The exact locality is staff only to begin with.",
  appliesTo: ["object"],
  fields: NATURAL_HISTORY_FIELDS,
});

// ---------------------------------------------------------------------------
// MODS (T-160a, D-483): library-style digital objects described with the Library
// of Congress's Metadata Object Description Schema 3.8, by element. Each field
// cites the MODS element it is written as (`mods.ts` writes the record from the
// public Dublin Core values these fields map to, so it holds nothing a site keeps
// staff-only).

const MODS_FIELDS: readonly FieldDefinition[] = [
  {
    key: "type_of_resource",
    label: "Type of resource",
    help: "What kind of thing it is: a text, a still image, a sound recording and so on.",
    kind: "list",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    // The DCMI Type names, which `mods.ts` turns into MODS's own resource types.
    options: [
      { value: "Text", label: "Text" },
      { value: "StillImage", label: "Still image" },
      { value: "MovingImage", label: "Moving image" },
      { value: "Sound", label: "Sound recording" },
      { value: "PhysicalObject", label: "Three-dimensional object" },
      { value: "Software", label: "Software or multimedia" },
      { value: "Collection", label: "Mixed material (a collection)" },
    ],
    standards: [mods("typeOfResource"), dcterms("type")],
  },
  extraField(
    "genre",
    "Genre",
    "controlled_term",
    "public",
    "Such as photographs, maps or diaries.",
    [mods("genre")],
    true,
  ),
  extraField(
    "names",
    "Creators and contributors",
    "controlled_term",
    "public",
    "People and organizations with a part in making it.",
    [mods("name"), dcterms("creator")],
    true,
  ),
  extraField("publisher", "Publisher", "text", "public", undefined, [
    mods("originInfo/publisher"),
    dcterms("publisher"),
  ]),
  extraField("date_issued", "Date issued", "date", "public", "As EDTF.", [
    mods("originInfo/dateIssued"),
    dcterms("date"),
  ]),
  extraField("date_created", "Date created", "date", "public", "As EDTF.", [
    mods("originInfo/dateCreated"),
    dcterms("created"),
  ]),
  extraField("place_of_origin", "Place of origin", "text", "public", undefined, [
    mods("originInfo/place"),
  ]),
  extraField("edition", "Edition", "text", "public", undefined, [mods("originInfo/edition")]),
  extraField(
    "languages",
    "Language",
    "text",
    "public",
    undefined,
    [mods("language/languageTerm"), dcterms("language")],
    true,
  ),
  extraField("extent", "Extent", "text", "public", "Pages, minutes, a number of items.", [
    mods("physicalDescription/extent"),
    dcterms("extent"),
  ]),
  extraField(
    "physical_form",
    "Physical form",
    "text",
    "public",
    "Such as paper, gelatin silver print, or a media type.",
    [mods("physicalDescription/form"), dcterms("medium")],
  ),
  extraField("abstract", "Abstract", "long_text", "public", undefined, [
    mods("abstract"),
    dcterms("abstract"),
  ]),
  extraField(
    "general_description",
    "Description",
    "long_text",
    "public",
    undefined,
    [mods("note"), dcterms("description")],
    true,
  ),
  extraField(
    "subjects",
    "Subjects",
    "controlled_term",
    "public",
    undefined,
    [mods("subject/topic"), dcterms("subject")],
    true,
  ),
  extraField(
    "places",
    "Places as subjects",
    "controlled_term",
    "public",
    undefined,
    [mods("subject/geographic"), dcterms("spatial")],
    true,
  ),
  extraField(
    "classification",
    "Classification",
    "text",
    "public",
    "A call number or classification number.",
    [mods("classification")],
    true,
  ),
  extraField(
    "part_of",
    "Part of",
    "text",
    "public",
    "The series, serial or host item this belongs to.",
    [mods('relatedItem type="host"'), dcterms("isPartOf")],
  ),
  {
    key: "identifier",
    label: "Identifier",
    kind: "identifier",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    standards: [mods("identifier"), dcterms("identifier")],
  },
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [mods("accessCondition"), dcterms("rights")],
  },
  extraField(
    "physical_location",
    "Where the original is",
    "text",
    "staff",
    "Staff only: the shelf, box or building.",
    [mods("location/physicalLocation")],
  ),
  extraField(
    "record_source",
    "Record source",
    "text",
    "staff",
    "Staff only: who made this description.",
    [mods("recordInfo/recordContentSource")],
  ),
];

export const MODS_ITEM_PRESET: TemplatePreset = deepFreeze({
  key: "mods-item",
  label: "Digital object (MODS)",
  description:
    "Library-style digital objects described with the Library of Congress's MODS 3.8: each field cites the MODS element it is written as, and the public MODS record (and Dublin Core) is made from it.",
  appliesTo: ["digital_asset"],
  fields: MODS_FIELDS,
});

// ---------------------------------------------------------------------------
// ISDIAH (T-160b, D-483): the International Council on Archives' "ISDIAH:
// International Standard for Describing Institutions with Archival Holdings"
// (first edition, 2008), for the organization and each site as a holding
// institution. Elements by their numbers (5.1.1 to 5.6.9). An institution is an
// organization, so the template is for agent records (a record type "repository"
// of agent type organization uses it). An institution's own name, address,
// hours and services are the point of the description and public; contact
// persons and the control area's maintenance notes are staff only.

function isdiah(element: string): StandardMapping {
  return { standard: "isdiah", element };
}

const ISDIAH_FIELDS: readonly FieldDefinition[] = [
  extraField(
    "institution_identifier",
    "Identifier",
    "text",
    "public",
    "The code that identifies the institution, such as its ISIL or archives code.",
    [isdiah("5.1.1 Identifier")],
  ),
  extraField(
    "parallel_names",
    "Parallel forms of name",
    "text",
    "public",
    "The name in other languages or scripts.",
    [isdiah("5.1.3 Parallel form(s) of name")],
    true,
  ),
  extraField(
    "other_names",
    "Other forms of name",
    "text",
    "public",
    "Earlier names and acronyms.",
    [isdiah("5.1.4 Other form(s) of name"), dcterms("alternative")],
    true,
  ),
  extraField(
    "institution_type",
    "Type of institution",
    "text",
    "public",
    "For example: historical society, county archives, museum library.",
    [isdiah("5.1.5 Type of repository")],
  ),
  extraField(
    "institution_address",
    "Location and address",
    "long_text",
    "public",
    "Street address, city, state and postal code, and directions.",
    [isdiah("5.2.1 Location and address(es)")],
  ),
  extraField(
    "contact_line",
    "Telephone, fax and email",
    "long_text",
    "public",
    "The institution's own public contact details.",
    [isdiah("5.2.2 Telephone, fax, email")],
  ),
  extraField("website", "Website", "text", "public", undefined, [
    isdiah("5.2.2 Telephone, fax, email"),
  ]),
  extraField(
    "contact_persons",
    "Contact persons",
    "long_text",
    "staff",
    "Staff only until the organization chooses to publish a named person.",
    [isdiah("5.2.3 Contact persons")],
  ),
  extraField("repository_history", "History", "long_text", "public", "The institution's history.", [
    isdiah("5.3.1 Repository history"),
    dcterms("description"),
  ]),
  extraField(
    "geographical_context",
    "Geographical and cultural context",
    "long_text",
    "public",
    undefined,
    [isdiah("5.3.2 Geographical and cultural context")],
  ),
  extraField("mandates", "Mandates and sources of authority", "long_text", "public", undefined, [
    isdiah("5.3.3 Mandates/Sources of authority"),
  ]),
  extraField(
    "administrative_structure",
    "Administrative structure",
    "long_text",
    "public",
    undefined,
    [isdiah("5.3.4 Administrative structure")],
  ),
  extraField(
    "collecting_policies",
    "Records management and collecting policies",
    "long_text",
    "public",
    undefined,
    [isdiah("5.3.5 Records management and collecting policies")],
  ),
  extraField("buildings", "Buildings", "long_text", "public", undefined, [
    isdiah("5.3.6 Building(s)"),
  ]),
  extraField(
    "holdings",
    "Archival and other holdings",
    "long_text",
    "public",
    "A summary of what the institution holds.",
    [isdiah("5.3.7 Archival and other holdings")],
  ),
  extraField(
    "finding_aids",
    "Finding aids, guides and publications",
    "long_text",
    "public",
    undefined,
    [isdiah("5.3.8 Finding aids, guides and publications")],
  ),
  extraField("opening_times", "Opening times", "long_text", "public", undefined, [
    isdiah("5.4.1 Opening times"),
  ]),
  extraField(
    "access_conditions",
    "Conditions and requirements for access and use",
    "long_text",
    "public",
    "Rules for visitors; never donors' or researchers' private reasons.",
    [isdiah("5.4.2 Conditions and requirements for access and use")],
  ),
  extraField(
    "accessibility",
    "Accessibility",
    "long_text",
    "public",
    "Steps, lifts, parking, assistive services.",
    [isdiah("5.4.3 Accessibility")],
  ),
  extraField("research_services", "Research services", "long_text", "public", undefined, [
    isdiah("5.5.1 Research services"),
  ]),
  extraField("reproduction_services", "Reproduction services", "long_text", "public", undefined, [
    isdiah("5.5.2 Reproduction services"),
  ]),
  extraField("public_areas", "Public areas", "long_text", "public", undefined, [
    isdiah("5.5.3 Public areas"),
  ]),
  extraField("description_identifier", "Description identifier", "text", "staff", "Staff only.", [
    isdiah("5.6.1 Description identifier"),
  ]),
  extraField("rules_used", "Rules and conventions used", "long_text", "staff", "Staff only.", [
    isdiah("5.6.3 Rules and/or conventions used"),
  ]),
  extraField("maintenance_notes", "Maintenance notes", "long_text", "staff", "Staff only.", [
    isdiah("5.6.9 Maintenance notes"),
  ]),
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("rights")],
  },
];

export const ISDIAH_INSTITUTION_PRESET: TemplatePreset = deepFreeze({
  key: "isdiah-institution",
  label: "Holding institution (ISDIAH)",
  description:
    "The organization, or each of its sites, described as an institution with archival holdings: identity, contact, history and holdings, opening times and access, and services, each by its ISDIAH element number. For a record type of agent type organization.",
  appliesTo: ["agent"],
  fields: ISDIAH_FIELDS,
});

// ---------------------------------------------------------------------------
// ISDF (S-490, D-633): the International Council on Archives' "ISDF:
// International Standard for Describing Functions" (first edition, 2007),
// elements by number (5.1.1 to 5.4.9, and 6 for links to authorities and
// records). A function (what an organization did, such as "school
// administration") is an event record with this template: no seventh kind.
// What it is and how it relates is public; the control area is staff only.

function isdf(element: string): StandardMapping {
  return { standard: "isdf", element };
}

function isdfList(
  key: string,
  label: string,
  visibility: "public" | "staff",
  options: readonly string[],
  standards: readonly StandardMapping[],
): FieldDefinition {
  return {
    key,
    label,
    kind: "list",
    required: false,
    repeatable: false,
    visibility,
    inherited: false,
    options: options.map((o) => ({ value: o, label: o.charAt(0).toUpperCase() + o.slice(1) })),
    standards,
  };
}

function isdfLink(
  key: string,
  label: string,
  help: string,
  recordKinds: readonly RecordKind[],
  standards: readonly StandardMapping[],
): FieldDefinition {
  return {
    key,
    label,
    help,
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    recordKinds,
    standards,
  };
}

const ISDF_FIELDS: readonly FieldDefinition[] = [
  isdfList(
    "function_type",
    "Type",
    "public",
    ["function", "subfunction", "business process", "activity", "task", "transaction"],
    [isdf("5.1.1 Type")],
  ),
  extraField(
    "parallel_names",
    "Parallel forms of name",
    "text",
    "public",
    "The name in other languages or scripts.",
    [isdf("5.1.3 Parallel form(s) of name")],
    true,
  ),
  extraField(
    "other_names",
    "Other forms of name",
    "text",
    "public",
    "Earlier or popular names.",
    [isdf("5.1.4 Other form(s) of name"), dcterms("alternative")],
    true,
  ),
  extraField(
    "classification",
    "Classification",
    "text",
    "public",
    "Its place in the organization's own classification scheme.",
    [isdf("5.1.5 Classification")],
  ),
  extraField("dates", "Dates", "date", "public", "When it was carried out, as EDTF.", [
    isdf("5.2.1 Dates"),
    dcterms("temporal"),
  ]),
  extraField("description", "Description", "long_text", "public", "What it was and its purpose.", [
    isdf("5.2.2 Description"),
    dcterms("description"),
  ]),
  extraField("history", "History", "long_text", "public", undefined, [isdf("5.2.3 History")]),
  extraField(
    "legislation",
    "Legislation",
    "long_text",
    "public",
    "The laws, rules or charters that gave the organization this function.",
    [isdf("5.2.4 Legislation")],
  ),
  isdfLink(
    "broader_functions",
    "Part of",
    "The broader function this one is part of.",
    ["event"],
    [isdf("5.3.3 Category of relationship"), dcterms("isPartOf")],
  ),
  isdfLink(
    "related_functions",
    "Related functions",
    "Functions that came before or after this one, or that it works with.",
    ["event"],
    [isdf("5.3.1 Authorised form(s) of name/Identifier of the related function")],
  ),
  isdfLink(
    "carried_out_by",
    "Carried out by",
    "The organizations and people who carried out this function.",
    ["agent"],
    [isdf("6.1 Identifier and authorised form(s) of name/title of related resource")],
  ),
  isdfLink(
    "related_records",
    "Records of it",
    "The collections and items that show this function being carried out.",
    ["archival_unit", "object", "digital_asset"],
    [isdf("6.1 Identifier and authorised form(s) of name/title of related resource")],
  ),
  extraField(
    "relationship_details",
    "About these relationships",
    "long_text",
    "public",
    "The nature and dates of the relationships above.",
    [
      isdf("5.3.4 Description of relationship"),
      isdf("5.3.5 Dates of relationship"),
      isdf("6.2 Nature of relationship"),
      isdf("6.3 Dates of relationship"),
    ],
  ),
  extraField("description_identifier", "Description identifier", "text", "staff", "Staff only.", [
    isdf("5.4.1 Function description identifier"),
  ]),
  extraField("institution_identifier", "Institution identifier", "text", "staff", "Staff only.", [
    isdf("5.4.2 Institution identifiers"),
  ]),
  extraField("description_rules", "Rules or conventions", "text", "staff", "Staff only.", [
    isdf("5.4.3 Rules and/or conventions used"),
  ]),
  isdfList(
    "description_status",
    "Status",
    "staff",
    ["draft", "revised", "final"],
    [isdf("5.4.4 Status")],
  ),
  isdfList(
    "level_of_detail",
    "Level of detail",
    "staff",
    ["minimal", "partial", "full"],
    [isdf("5.4.5 Level of detail")],
  ),
  extraField("description_dates", "Dates of the description", "long_text", "staff", "Staff only.", [
    isdf("5.4.6 Dates of creation, revision or deletion"),
  ]),
  extraField(
    "description_languages",
    "Languages of the description",
    "text",
    "staff",
    "Staff only.",
    [isdf("5.4.7 Language(s) and script(s)")],
  ),
  extraField("sources", "Sources", "long_text", "staff", "Staff only.", [isdf("5.4.8 Sources")]),
  extraField("maintenance_notes", "Maintenance notes", "long_text", "staff", "Staff only.", [
    isdf("5.4.9 Maintenance notes"),
  ]),
  {
    key: RIGHTS_FIELD_KEY,
    label: "Rights statement",
    help: RIGHTS_HELP,
    kind: "rights",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    standards: [dcterms("rights")],
  },
];

export const ISDF_FUNCTION_PRESET: TemplatePreset = deepFreeze({
  key: "isdf-function",
  label: "Function (ISDF)",
  description:
    "What an organization did, such as school administration or road building, described by its ISDF element numbers, and linked to the people and organizations who carried it out and the records that show it. For event records.",
  appliesTo: ["event"],
  fields: ISDF_FIELDS,
});

// ---------------------------------------------------------------------------
// Everyday kinds of item, building, grave and event (S-3160): forms for what
// most historical societies, archives, house museums and family history
// groups hold, beside the standards' own forms above. The item forms keep
// Spectrum's field keys wherever a field means the same, so their public
// fields go out as the same Dublin Core terms, and a record moved between
// them keeps its values. A person's name typed as text is staff only (it may
// be a living person's); the linked record beside it shows on the public site
// only while that person's own record is published.

/** Spectrum's field with this key, with the words or rules a form changes. */
function spectrumField(key: string, change: Partial<FieldDefinition> = {}): FieldDefinition {
  const field = SPECTRUM_FIELDS.find((f) => f.key === key);
  if (field === undefined) throw new Error(`Spectrum has no field ${key}.`);
  return { ...field, ...change };
}

function choiceField(
  key: string,
  label: string,
  visibility: "public" | "staff",
  options: readonly (readonly [string, string])[],
  standards: readonly StandardMapping[],
  help?: string,
): FieldDefinition {
  return {
    key,
    label,
    ...(help === undefined ? {} : { help }),
    kind: "list",
    required: false,
    repeatable: false,
    visibility,
    inherited: false,
    options: options.map(([value, text]) => ({ value, label: text })),
    standards,
  };
}

const LINK_HELP = "Shown on the public site only while the linked record is published.";

function linkField(
  key: string,
  label: string,
  help: string,
  recordKinds: readonly RecordKind[],
  term: DublinCoreTerm,
): FieldDefinition {
  return {
    key,
    label,
    help: `${help} ${LINK_HELP}`,
    kind: "record_link",
    required: false,
    repeatable: true,
    visibility: "public",
    inherited: false,
    recordKinds,
    standards: [dcterms(term)],
  };
}

const ITEM_NUMBER = spectrumField("object_number", {
  label: "Item number",
  help: "The number that identifies the item, such as an accession number.",
  required: false,
});
const OTHER_NUMBERS = spectrumField("other_numbers");
const DESCRIPTION = spectrumField("brief_description", {
  label: "Description",
  help: "What it is and what it shows or says, in a few sentences.",
});
const PLACES_LINKED = linkField(
  "place_link",
  "Places (linked records)",
  "The place records it shows or is about.",
  ["place"],
  "spatial",
);
const RELATED_ITEMS = linkField(
  "related_items",
  "Related items",
  "Other items it belongs with.",
  ["object", "archival_unit", "digital_asset"],
  "relation",
);
/** How it came, where it is and what staff note: every item form's last fields. */
const ITEM_KEEPING: readonly FieldDefinition[] = [
  spectrumField(RIGHTS_FIELD_KEY),
  spectrumField("object_history"),
  spectrumField("acquisition_method"),
  spectrumField("acquisition_source"),
  spectrumField("acquisition_date"),
  spectrumField("credit_line"),
  spectrumField("current_location"),
  spectrumField("comments"),
];

/** People named on an item: as written (staff only), and as linked records. */
function peopleFields(label: string, help: string): readonly FieldDefinition[] {
  return [
    linkField(
      "people",
      `${label} (linked records)`,
      "Their person, family or organization records.",
      ["agent"],
      "relation",
    ),
    extraField(
      "people_named",
      `${label}, as written`,
      "text",
      "staff",
      `Staff only: ${help} One per line.`,
      [spectrum("Content - person")],
      true,
    ),
  ];
}

export const PHOTOGRAPH_PRESET: TemplatePreset = deepFreeze({
  key: "photograph",
  label: "Photograph",
  description:
    "Prints, slides, negatives, postcards and album pages: who took it, when, what and where it shows, the people in it, and the process.",
  appliesTo: ["object"],
  fields: [
    ITEM_NUMBER,
    OTHER_NUMBERS,
    choiceField(
      "photograph_type",
      "Kind of photograph",
      "public",
      [
        ["print", "Print"],
        ["negative", "Negative"],
        ["slide", "Slide or transparency"],
        ["glass_plate", "Glass plate or lantern slide"],
        ["cased_or_tintype", "Tintype, ambrotype or daguerreotype"],
        ["card_mounted", "Card photograph (cabinet card, carte de visite, stereograph)"],
        ["postcard", "Postcard"],
        ["album_page", "Album or album page"],
        ["digital", "Digital photograph"],
        ["other", "Other"],
      ],
      [dcterms("type")],
    ),
    DESCRIPTION,
    spectrumField("makers", {
      label: "Photographer or studio",
      help: "Leave it empty when nobody knows.",
    }),
    spectrumField("production_date", {
      label: "Date taken",
      help: "1909, 1909~ for about, 1909? for uncertain, 190X for the 1900s.",
    }),
    ...peopleFields("People shown", "the names, left to right, including anyone still living."),
    spectrumField("associated_places", { label: "Places shown" }),
    PLACES_LINKED,
    spectrumField("subjects"),
    choiceField(
      "color",
      "Color",
      "public",
      [
        ["black_and_white", "Black and white"],
        ["color", "Color"],
        ["sepia", "Sepia or toned"],
        ["hand_colored", "Hand colored"],
      ],
      [spectrum("Colour")],
    ),
    spectrumField("techniques", {
      label: "Photographic process",
      help: "Such as gelatin silver print or cyanotype.",
    }),
    spectrumField("dimensions", { help: "Such as 8 x 10 in. One measurement each." }),
    spectrumField("inscriptions", {
      label: "Writing on the front or back",
      help: "Copied as written. Published: leave out private details of living people.",
    }),
    RELATED_ITEMS,
    ...ITEM_KEEPING,
  ],
});

export const DOCUMENT_PRESET: TemplatePreset = deepFreeze({
  key: "document",
  label: "Letter, document or manuscript",
  description:
    "One paper item: a letter, diary, deed, minute book, ledger, certificate, program or scrapbook, with who wrote it, to whom, when and what it says. For a whole box or collection, use an archival unit form.",
  appliesTo: ["object"],
  fields: [
    ITEM_NUMBER,
    OTHER_NUMBERS,
    choiceField(
      "document_type",
      "Kind of document",
      "public",
      [
        ["letter", "Letter or postcard message"],
        ["diary", "Diary or journal"],
        ["legal", "Deed, will or other legal paper"],
        ["minutes", "Minutes"],
        ["ledger", "Ledger or account book"],
        ["certificate", "Certificate, diploma or license"],
        ["report", "Report or study"],
        ["program", "Program, flyer or brochure"],
        ["clipping", "Newspaper clipping"],
        ["scrapbook", "Scrapbook"],
        ["speech", "Speech or manuscript"],
        ["other", "Other"],
      ],
      [dcterms("type")],
    ),
    DESCRIPTION,
    spectrumField("makers", { label: "Written or made by" }),
    extraField(
      "recipients",
      "Sent or given to",
      "text",
      "staff",
      "Staff only until the organization chooses to publish it: it can name a private person.",
      [spectrum("Associated person")],
      true,
    ),
    spectrumField("production_date", { label: "Date written or made" }),
    ...peopleFields("People mentioned", "anyone it names who matters to a researcher."),
    spectrumField("associated_places", { label: "Places it is about" }),
    PLACES_LINKED,
    spectrumField("subjects"),
    extraField(
      "languages",
      "Languages",
      "controlled_term",
      "public",
      undefined,
      [dcterms("language")],
      true,
    ),
    spectrumField("dimensions", {
      label: "Pages and size",
      help: "Such as 4 pages, 8 x 10 in.",
    }),
    spectrumField("materials", { help: "Such as paper, parchment or ink." }),
    spectrumField("inscriptions", {
      label: "Seals, stamps and markings",
      help: "Letterheads, postmarks, seals and later writing on it.",
    }),
    RELATED_ITEMS,
    ...ITEM_KEEPING,
  ],
});

export const ORAL_HISTORY_PRESET: TemplatePreset = deepFreeze({
  key: "oral-history",
  label: "Oral history interview",
  description:
    "One interview: who was interviewed and by whom, when and where, what it covers, its recordings and transcript, and whether the releases are signed.",
  appliesTo: ["object"],
  fields: [
    ITEM_NUMBER,
    OTHER_NUMBERS,
    linkField(
      "narrators",
      "Narrators (linked records)",
      "The people interviewed.",
      ["agent"],
      "creator",
    ),
    linkField(
      "interviewers",
      "Interviewers (linked records)",
      "The people who asked the questions.",
      ["agent"],
      "contributor",
    ),
    extraField(
      "people_named",
      "Narrators and interviewers, as given",
      "text",
      "staff",
      "Staff only: names as each person gave them. One per line.",
      [spectrum("Content - person")],
      true,
    ),
    spectrumField("production_date", { label: "Date of the interview" }),
    extraField("project", "Project or series", "text", "public", undefined, [dcterms("isPartOf")]),
    DESCRIPTION,
    extraField("time_period", "Years it talks about", "text", "public", "Such as 1935 to 1960.", [
      dcterms("temporal"),
    ]),
    spectrumField("subjects"),
    spectrumField("associated_places", { label: "Places it talks about" }),
    PLACES_LINKED,
    extraField(
      "languages",
      "Languages",
      "controlled_term",
      "public",
      undefined,
      [dcterms("language")],
      true,
    ),
    spectrumField("dimensions", { label: "Length", help: "Such as 1 hour 12 minutes." }),
    linkField(
      "recordings",
      "Recordings (linked files)",
      "The sound or video files, when they have records of their own.",
      ["digital_asset"],
      "hasFormat",
    ),
    RELATED_ITEMS,
    choiceField(
      "release_status",
      "Release forms",
      "staff",
      [
        ["both_signed", "Narrator's and interviewer's signed"],
        ["narrator_signed", "Only the narrator's signed"],
        ["interviewer_signed", "Only the interviewer's signed"],
        ["not_signed", "Not signed"],
      ],
      [spectrum("Rights information (information group)")],
      "Staff only. Don't publish an interview until its releases are signed. The release forms are under Deeds of gift.",
    ),
    extraField(
      "interview_restrictions",
      "What may not be shared",
      "long_text",
      "staff",
      "Staff only: what the narrator asked to keep closed, and until when. Oculus doesn't act on this field: set the record's own access to match.",
      [spectrum("Rights information (information group)")],
    ),
    choiceField(
      "transcript_status",
      "Transcript",
      "staff",
      [
        ["none", "Not started"],
        ["draft", "Draft"],
        ["narrator_review", "With the narrator to check"],
        ["finished", "Finished"],
      ],
      [spectrum("Recording progress")],
      "Staff only.",
    ),
    ...ITEM_KEEPING,
  ],
});

export const RECORDING_PRESET: TemplatePreset = deepFreeze({
  key: "recording",
  label: "Film, video or sound recording",
  description:
    "Home movies, films, videotapes, records and audio tapes: what is on it, who made it, its format and length, and whether it can still be played.",
  appliesTo: ["object"],
  fields: [
    ITEM_NUMBER,
    OTHER_NUMBERS,
    choiceField(
      "recording_type",
      "Kind of recording",
      "public",
      [
        ["film", "Film"],
        ["video", "Video"],
        ["sound", "Sound"],
      ],
      [dcterms("type")],
    ),
    DESCRIPTION,
    spectrumField("makers", { label: "Made by" }),
    spectrumField("production_date", { label: "Date recorded" }),
    ...peopleFields("People seen or heard", "including anyone still living."),
    spectrumField("associated_places", { label: "Places shown" }),
    PLACES_LINKED,
    spectrumField("subjects"),
    extraField(
      "languages",
      "Languages",
      "controlled_term",
      "public",
      undefined,
      [dcterms("language")],
      true,
    ),
    spectrumField("materials", {
      label: "Format",
      help: "Such as 8 mm film, VHS, compact cassette or 78 rpm disc.",
    }),
    spectrumField("dimensions", {
      label: "Length",
      help: "Running time, and how many reels, tapes or discs.",
    }),
    spectrumField("inscriptions", {
      label: "Writing on the case or label",
      help: "Copied as written. Published: leave out private details of living people.",
    }),
    linkField(
      "recordings",
      "Digital copies (linked files)",
      "The files made from it, when they have records of their own.",
      ["digital_asset"],
      "hasFormat",
    ),
    RELATED_ITEMS,
    extraField(
      "playback",
      "Can it be played?",
      "long_text",
      "staff",
      "Staff only: what machine it needs, and mold, vinegar smell, shrinking or breaks.",
      [spectrum("Object condition and technical assessment information (information group)")],
    ),
    ...ITEM_KEEPING,
  ],
});

export const MAP_PRESET: TemplatePreset = deepFreeze({
  key: "map-or-plan",
  label: "Map, plan or drawing",
  description:
    "Maps, plats, surveys, fire insurance maps, blueprints and architectural drawings: the area or building shown, who drew it, its scale and sheets.",
  appliesTo: ["object"],
  fields: [
    ITEM_NUMBER,
    OTHER_NUMBERS,
    choiceField(
      "map_type",
      "Kind of map or drawing",
      "public",
      [
        ["map", "Map"],
        ["plat", "Plat or survey"],
        ["fire_insurance", "Fire insurance map"],
        ["chart", "Nautical chart"],
        ["aerial", "Aerial photograph or bird's-eye view"],
        ["architectural", "Architectural drawing or blueprint"],
        ["engineering", "Engineering drawing"],
        ["other", "Other"],
      ],
      [dcterms("type")],
    ),
    DESCRIPTION,
    spectrumField("makers", { label: "Mapmaker, surveyor or architect" }),
    extraField("publisher", "Publisher", "text", "public", undefined, [dcterms("publisher")]),
    spectrumField("production_date", {
      label: "Date drawn or published",
      help: "When it shows an earlier time, say so in the description.",
    }),
    spectrumField("associated_places", { label: "Area or building shown" }),
    PLACES_LINKED,
    spectrumField("subjects"),
    extraField("scale", "Scale", "text", "public", "As written, such as 1 inch = 200 feet.", [
      marc21("255 $a"),
    ]),
    spectrumField("number_of_objects", { label: "Number of sheets" }),
    spectrumField("dimensions"),
    spectrumField("materials", { help: "Such as linen, tracing paper or blueprint." }),
    spectrumField("inscriptions", { label: "Title block and markings" }),
    RELATED_ITEMS,
    ...ITEM_KEEPING,
  ],
});

export const CLOTHING_PRESET: TemplatePreset = deepFreeze({
  key: "clothing-textile",
  label: "Clothing or textile",
  description:
    "Dresses, uniforms, hats, quilts, flags and linens: the Spectrum object form with who wore or used it, the occasion, measurements, construction, label and how it must be handled added.",
  appliesTo: ["object"],
  fields: objectFieldsWith([
    linkField(
      "people",
      "Worn or used by (linked records)",
      "Their person or organization records.",
      ["agent"],
      "relation",
    ),
    extraField(
      "people_named",
      "Worn or used by, as told",
      "text",
      "staff",
      "Staff only: names as the family gave them. One per line.",
      [spectrum("Associated person")],
      true,
    ),
    extraField(
      "occasion",
      "Occasion or use",
      "text",
      "public",
      "Such as wedding, school band or everyday work.",
      [spectrum("Associated activity")],
    ),
    extraField(
      "garment_measurements",
      "Garment measurements",
      "text",
      "public",
      "Chest, waist, length and so on, laid flat. One per line.",
      [spectrum("Dimension")],
      true,
    ),
    extraField(
      "construction",
      "Construction and decoration",
      "long_text",
      "public",
      "Hand or machine sewn, fastenings, lining, pattern, embroidery or trim.",
      [spectrum("Physical description")],
    ),
    extraField("label_text", "Maker's or store label", "text", "public", "Copied as written.", [
      spectrum("Inscription content"),
    ]),
    extraField(
      "handling",
      "Handling and display needs",
      "long_text",
      "staff",
      "Staff only: whether it can go on a form, be folded, or take light.",
      [spectrum("Comments")],
    ),
  ]),
});

export const GRAVE_MARKER_PRESET: TemplatePreset = deepFreeze({
  key: "grave-marker",
  label: "Grave or grave marker",
  description:
    "One burial or stone in a cemetery survey: who is buried there, the cemetery, the stone and its carving. The names, birth date, wording and plot are staff only to begin with, since a stone can name someone still living.",
  appliesTo: ["object"],
  fields: [
    ITEM_NUMBER,
    OTHER_NUMBERS,
    linkField(
      "people",
      "Buried here (linked records)",
      "Their person or family records.",
      ["agent"],
      "relation",
    ),
    extraField(
      "people_named",
      "Names on the marker",
      "text",
      "staff",
      "Staff only: copied as carved, one per line. A stone can name a husband or wife still living.",
      [spectrum("Associated person")],
      true,
    ),
    linkField(
      "place_link",
      "Cemetery (linked record)",
      "The cemetery's place record.",
      ["place"],
      "spatial",
    ),
    extraField(
      "plot",
      "Section, row and plot",
      "text",
      "staff",
      "Staff only to begin with: an exact spot can help thieves and vandals.",
      [spectrum("Associated place")],
    ),
    extraField(
      "birth_date",
      "Born",
      "date",
      "staff",
      "Staff only until you know everyone named has died.",
      [spectrum("Associated date")],
    ),
    extraField("death_date", "Died", "date", "public", "As carved, or from a record.", [
      spectrum("Associated date"),
    ]),
    choiceField(
      "marker_type",
      "Kind of marker",
      "public",
      [
        ["headstone", "Headstone"],
        ["flat", "Flat marker"],
        ["footstone", "Footstone"],
        ["monument", "Family monument"],
        ["obelisk", "Obelisk or column"],
        ["ledger", "Ledger or slab"],
        ["mausoleum", "Mausoleum or crypt"],
        ["cross", "Cross"],
        ["homemade", "Homemade or concrete"],
        ["none", "No marker"],
        ["other", "Other"],
      ],
      [dcterms("type")],
    ),
    DESCRIPTION,
    spectrumField("inscriptions", {
      label: "What the marker says",
      help: "Staff only until you know everyone named has died. Copied line by line.",
      visibility: "staff",
    }),
    extraField(
      "military_service",
      "Military service",
      "text",
      "public",
      "Branch, unit, rank and war, for someone who has died.",
      [spectrum("Associated activity")],
      true,
    ),
    extraField(
      "symbols",
      "Symbols and emblems",
      "text",
      "public",
      "Such as lamb, clasped hands or Woodmen of the World.",
      [spectrum("Content - object")],
      true,
    ),
    spectrumField("materials", { help: "Such as marble, granite, zinc or wood." }),
    spectrumField("makers", { label: "Carver or monument company" }),
    spectrumField("dimensions"),
    choiceField(
      "marker_condition",
      "Condition",
      "staff",
      [
        ["sound", "Sound"],
        ["worn", "Worn, still readable"],
        ["unreadable", "Can't be read"],
        ["leaning", "Leaning or sunken"],
        ["broken", "Broken"],
        ["missing", "Missing"],
      ],
      [spectrum("Object condition and technical assessment information (information group)")],
      "Staff only.",
    ),
    extraField("survey_date", "Date surveyed", "date", "staff", "Staff only.", [
      spectrum("Recording date"),
    ]),
    RELATED_ITEMS,
    spectrumField(RIGHTS_FIELD_KEY),
    spectrumField("comments"),
  ],
});

/** National Register of Historic Places registration form (NPS Form 10-900) sections. */
function nrhp(element: string): StandardMapping {
  return { standard: "nrhp-10-900", element };
}

function placeFieldsWith(extra: readonly FieldDefinition[]): readonly FieldDefinition[] {
  const at = PLACE_FIELDS.findIndex((f) => f.key === RIGHTS_FIELD_KEY);
  return [...PLACE_FIELDS.slice(0, at), ...extra, ...PLACE_FIELDS.slice(at)];
}

export const HISTORIC_BUILDING_PRESET: TemplatePreset = deepFreeze({
  key: "historic-building",
  label: "Historic building or site",
  description:
    "Houses, churches, schools, businesses, bridges, cemeteries and markers, as a historic resources survey describes them: the Place form with its use, architect, style, changes, significance and designations added, in the sections of the National Register form.",
  appliesTo: ["place"],
  fields: placeFieldsWith([
    choiceField(
      "building_type",
      "Kind of building or site",
      "public",
      [
        ["house", "House"],
        ["commercial", "Store or business"],
        ["church", "Church or other place of worship"],
        ["school", "School"],
        ["government", "Government building"],
        ["industrial", "Factory, mill or warehouse"],
        ["farm", "Farm or ranch"],
        ["railroad", "Railroad building"],
        ["bridge", "Bridge or other structure"],
        ["cemetery", "Cemetery"],
        ["marker", "Monument or historical marker"],
        ["park", "Park or landscape"],
        ["other", "Other"],
      ],
      [nrhp("Section 5. Classification")],
    ),
    extraField(
      "uses",
      "Uses over time",
      "text",
      "public",
      "Such as grocery, 1912 to 1940; library since 1986. One per line.",
      [nrhp("Section 6. Function or Use")],
      true,
    ),
    extraField(
      "architect",
      "Architect or builder",
      "controlled_term",
      "public",
      undefined,
      [nrhp("Section 8. Architect/Builder")],
      true,
    ),
    extraField(
      "architectural_style",
      "Architectural style",
      "controlled_term",
      "public",
      "Such as Queen Anne, Craftsman or no particular style.",
      [nrhp("Section 7. Architectural Classification")],
      true,
    ),
    extraField(
      "building_materials",
      "Materials",
      "text",
      "public",
      "Foundation, walls and roof. One per line.",
      [nrhp("Section 7. Materials")],
      true,
    ),
    extraField(
      "alterations",
      "Changes made to it",
      "long_text",
      "public",
      "Additions, removals and restorations, with dates.",
      [nrhp("Section 7. Narrative Description")],
    ),
    extraField(
      "significance",
      "Why it matters",
      "long_text",
      "public",
      "Its part in local, state or national history.",
      [nrhp("Section 8. Statement of Significance")],
    ),
    extraField(
      "designations",
      "Designations and markers",
      "text",
      "public",
      "National Register, state or local landmark, with the year. One per line.",
      [nrhp("Section 3. State/Federal Agency Certification")],
      true,
    ),
    extraField(
      "survey_notes",
      "Survey notes",
      "long_text",
      "staff",
      "Staff only: owner, contact, condition, threats and who surveyed it.",
      [nrhp("Section 11. Form Prepared By")],
    ),
  ]),
});

export const HISTORIC_EVENT_PRESET: TemplatePreset = deepFreeze({
  key: "historic-event",
  label: "Historic event",
  description:
    "A storm, fire, founding, festival, election or other thing that happened, linked to the people, places and items that tell its story.",
  appliesTo: ["event"],
  fields: [
    choiceField(
      "event_type",
      "Kind of event",
      "public",
      [
        ["founding", "Founding, opening or dedication"],
        ["closing", "Closing or demolition"],
        ["storm", "Storm or flood"],
        ["fire", "Fire or accident"],
        ["celebration", "Festival, parade or celebration"],
        ["civic", "Election, meeting or vote"],
        ["military", "War or military event"],
        ["sports", "Sports event"],
        ["religious", "Religious event"],
        ["other", "Other"],
      ],
      [dcterms("type")],
    ),
    extraField(
      "date",
      "Date",
      "date",
      "public",
      "One day or a span: 1961-09-11, 1961-09-08/1961-09-13, or 1900~ for about.",
      [dcterms("date")],
    ),
    extraField("description", "What happened", "long_text", "public", undefined, [
      dcterms("description"),
    ]),
    extraField(
      "significance",
      "What came of it",
      "long_text",
      "public",
      "What changed because of it.",
      [dcterms("description")],
    ),
    {
      key: "places",
      label: "Where it happened",
      kind: "place",
      required: false,
      repeatable: true,
      visibility: "public",
      inherited: false,
      standards: [dcterms("spatial")],
    },
    PLACES_LINKED,
    linkField(
      "people",
      "People and organizations (linked records)",
      "Who took part, led it or was affected.",
      ["agent"],
      "relation",
    ),
    linkField(
      "part_of",
      "Part of",
      "The larger event it belongs to, such as a festival held every year.",
      ["event"],
      "isPartOf",
    ),
    linkField(
      "related_items",
      "Items about it",
      "Photographs, papers, recordings and objects that show or tell of it.",
      ["object", "archival_unit", "digital_asset"],
      "relation",
    ),
    extraField(
      "subjects",
      "Subjects",
      "controlled_term",
      "public",
      undefined,
      [dcterms("subject")],
      true,
    ),
    {
      key: RIGHTS_FIELD_KEY,
      label: "Rights statement",
      help: RIGHTS_HELP,
      kind: "rights",
      required: false,
      repeatable: false,
      visibility: "public",
      inherited: false,
      standards: [dcterms("rights")],
    },
    extraField(
      "sources",
      "Sources",
      "long_text",
      "staff",
      "Staff only until the organization chooses to publish it: a source can name a private person.",
      [ead("source")],
    ),
    extraField("staff_notes", "Staff notes", "long_text", "staff", "Staff only.", [
      ead("processinfo"),
    ]),
  ],
});

/** Every built-in preset, in the order the admin screens offer them. */
export const STANDARD_PRESETS: readonly TemplatePreset[] = Object.freeze([
  DACS_ARCHIVAL_UNIT_PRESET,
  ISADG_ARCHIVAL_UNIT_PRESET,
  RAD_ARCHIVAL_UNIT_PRESET,
  ISAAR_CPF_AGENT_PRESET,
  ISDIAH_INSTITUTION_PRESET,
  ISDF_FUNCTION_PRESET,
  PLACE_PRESET,
  HISTORIC_BUILDING_PRESET,
  HISTORIC_EVENT_PRESET,
  PHOTOGRAPH_PRESET,
  DOCUMENT_PRESET,
  ORAL_HISTORY_PRESET,
  RECORDING_PRESET,
  MAP_PRESET,
  SPECTRUM_OBJECT_PRESET,
  CLOTHING_PRESET,
  GRAVE_MARKER_PRESET,
  FINE_ART_OBJECT_PRESET,
  ANTHROPOLOGY_OBJECT_PRESET,
  NATURAL_HISTORY_SPECIMEN_PRESET,
  MODS_ITEM_PRESET,
  LIBRARY_BOOK_PRESET,
  NEWSPAPER_TITLE_PRESET,
  NEWSPAPER_ISSUE_PRESET,
  DICTIONARY_ENTRY_PRESET,
  DIGITAL_ASSET_PRESET,
]);

const BY_KEY: ReadonlyMap<string, TemplatePreset> = new Map(
  STANDARD_PRESETS.map((p) => [p.key, p]),
);

/** The built-in preset with this key, or undefined. Never throws. */
export function standardPreset(key: unknown): TemplatePreset | undefined {
  return typeof key === "string" ? BY_KEY.get(key) : undefined;
}

/**
 * An organization's own template made from a preset: a copy of `preset`
 * with `organizationId` added, validated with `validateTemplate`. `preset`
 * may be a built-in preset or any template-shaped value without an
 * organization. One that already names an organization is refused, as a
 * guard against mistakes: this is not a security boundary (a caller holding
 * another organization's template could remove its organizationId first).
 * The service layer (T-032) loads only the session's organization's data,
 * which is what keeps organizations apart. Never throws.
 */
export function templateFromPreset(
  preset: unknown,
  organizationId: unknown,
): Validated<FieldTemplate> {
  try {
    if (types.isProxy(preset) || !isPlainObject(preset)) {
      return {
        ok: false,
        issues: [issue([], "not_an_object", "A preset must be a plain object.")],
      };
    }
    if (!isOrganizationId(organizationId)) {
      return {
        ok: false,
        issues: [
          issue(
            ["organizationId"],
            "invalid_organization",
            "A template made from a preset belongs to one organization: organizationId must be an organization ID.",
          ),
        ],
      };
    }
    if (Object.hasOwn(preset, "organizationId")) {
      return {
        ok: false,
        issues: [
          issue(
            ["organizationId"],
            "has_organization",
            "This already belongs to an organization. Presets have none; copy the template within its own organization instead.",
          ),
        ],
      };
    }
    // Copy the top level by descriptor, so no getter runs; validateTemplate
    // then reads the copy as plain data, refusing getters and Proxies inside.
    const copy: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(preset)) {
      const slot = Object.getOwnPropertyDescriptor(preset, key);
      if (typeof key === "symbol" || slot === undefined || !("value" in slot) || !slot.enumerable) {
        return {
          ok: false,
          issues: [issue([], "not_plain_data", "A preset must hold only plain data.")],
        };
      }
      Object.defineProperty(copy, key, {
        value: slot.value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    copy.organizationId = organizationId;
    return validateTemplate(copy);
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "This preset could not be read as plain data.")],
    };
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

// ---------------------------------------------------------------------------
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
 * changed. Keys in `skip` are not added (records still hold values under
 * them from an older field). Only adds: every field and value stays.
 */
export function withStarterLinkFields(
  template: FieldTemplate,
  skip: ReadonlySet<string> = new Set(),
): {
  readonly template: FieldTemplate;
  readonly added: readonly string[];
  readonly inTheWay: readonly string[];
} {
  const byKey = new Map(template.fields.map((f) => [f.key, f]));
  const missing = STARTER_LINK_FIELDS.filter((f) => !byKey.has(f.key) && !skip.has(f.key));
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

/** A place's dates and certainty fields, as the Place preset has them (T-210e). */
export const PLACE_HISTORY_FIELDS: readonly FieldDefinition[] = deepFreeze(placeHistoryFields());

/**
 * A place template with the dates and certainty fields it lacks: public
 * ones after its last public field, staff ones last (T-210e). A field already there under one of the keys is
 * kept as it is, and keys in `skip` are not added (records still hold values
 * under them). Only adds: every field and value stays.
 */
export function withPlaceHistoryFields(
  template: FieldTemplate,
  skip: ReadonlySet<string> = new Set(),
): { readonly template: FieldTemplate; readonly added: readonly string[] } {
  const present = new Set(template.fields.map((f) => f.key));
  const missing = PLACE_HISTORY_FIELDS.filter((f) => !present.has(f.key) && !skip.has(f.key));
  let lastPublic = -1;
  template.fields.forEach((f, i) => {
    if (f.visibility === "public") lastPublic = i;
  });
  return {
    template: Object.freeze({
      ...template,
      fields: Object.freeze([
        ...template.fields.slice(0, lastPublic + 1),
        ...missing.filter((f) => f.visibility === "public"),
        ...template.fields.slice(lastPublic + 1),
        ...missing.filter((f) => f.visibility !== "public"),
      ]),
    }),
    added: Object.freeze(missing.map((f) => f.key)),
  };
}
