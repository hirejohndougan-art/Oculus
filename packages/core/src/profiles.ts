/**
 * Ready-made profiles by kind of collection (T-177, D-481).
 *
 * A profile is a starter set for one kind of collection, as CollectionSpace's
 * profiles are: which of the built-in templates (`STANDARD_PRESETS`) the
 * organization starts with, and the record types that use them. Local
 * history is the default for historical societies. An organization chooses
 * one or more when it sets up, and can add another later: applying a profile
 * only adds. It never changes or removes a template, a record type or a
 * record, so choosing again is always safe and "changing" a profile loses no
 * data. A template or record type the organization already has under the same
 * key is kept as it is and reported as kept.
 *
 * Pure data and checks, no database: `planProfiles` says what applying would
 * add given the keys the organization already has, `profileStatuses` how far
 * each profile is applied, and the service (profiles.ts there) carries the
 * plan out with the ordinary template and record type operations, so every
 * check those make (who may, versions, locks) still applies.
 *
 * Starter stage sets (S-483, D-621): a profile also names the working stage
 * sets it offers (`STARTER_STAGE_SETS`, T-193's stage sets as data), added
 * only for a record kind the organization has no stage set for yet.
 *
 * Ready-made reports (S-489, D-643): a profile also names the reports it
 * brings (`STARTER_REPORTS`), kept as the organization's own saved reports.
 * One is added only when the form its record type uses has every field it
 * names, so a report never arrives broken on an organization's own form.
 *
 * Not in a profile: vocabularies (the controlled vocabularies are built in
 * and each template's term fields already name theirs), and the NAGPRA
 * tools, which the organization turns on itself (D-503).
 */
import { standardPreset } from "./presets.js";
import type { RecordKind } from "./records.js";
import { REPORT_BUILT_IN_COLUMNS, type ReportDefinition } from "./report.js";
import type { StageSetDefinition, WorkStage } from "./work-stages.js";

/** A record type a profile makes; its default template is one of the profile's templates. */
export interface ProfileRecordType {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly kind: RecordKind;
  /** A built-in preset's key; the template is made under the same key. */
  readonly templateKey: string;
}

export interface CollectionProfile {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  /** The built-in presets (by key) whose templates it makes, in order. */
  readonly templates: readonly string[];
  readonly recordTypes: readonly ProfileRecordType[];
  /** The starter stage sets (by key, `STARTER_STAGE_SETS`) it offers, in order (S-483). */
  readonly stageSets: readonly string[];
  /** The ready-made reports (by key, `STARTER_REPORTS`) it brings, in order (S-489). */
  readonly reports: readonly string[];
}

/** A starter stage set a profile offers (S-483): a key, and the set as T-193 keeps it. */
export interface StarterStageSet {
  readonly key: string;
  readonly definition: StageSetDefinition;
}

function stage(key: string, label: string, extra: Partial<WorkStage> = {}): WorkStage {
  return Object.freeze({ key, label, movers: [], requiredFields: [], needsImage: false, ...extra });
}

/**
 * The starter stage sets (S-483, from D-473's suggestions): a small museum's
 * photography for objects, and archival processing for archival units. No
 * roles and no required fields, which differ from one organization to the
 * next: only the order, a note, and the picture a record must have before
 * it leaves "Needs photography".
 */
export const STARTER_STAGE_SETS: readonly StarterStageSet[] = Object.freeze([
  Object.freeze({
    key: "small-museum-photography",
    definition: Object.freeze({
      label: "Small museum photography",
      appliesTo: Object.freeze({ kind: "object" }),
      stages: Object.freeze([
        stage("needs_photography", "Needs photography", {
          needsImage: true,
          note: "Photograph the object and attach the picture before moving it on.",
        }),
        stage("photographed", "Photographed"),
        stage("cataloged", "Cataloged"),
        stage("proofread", "Proofread", {
          note: "Someone other than the cataloguer reads the record through.",
        }),
        stage("ready_to_publish", "Ready to publish"),
      ]),
    }),
  }),
  Object.freeze({
    key: "archival-processing",
    definition: Object.freeze({
      label: "Archival processing",
      appliesTo: Object.freeze({ kind: "archival_unit" }),
      stages: Object.freeze([
        stage("accessioned", "Accessioned"),
        stage("arranged", "Arranged"),
        stage("described", "Described"),
        stage("proofread", "Proofread", {
          note: "Someone other than the describer reads the description through.",
        }),
      ]),
    }),
  }),
]);

/** The starter stage set with this key, or undefined. */
export function starterStageSet(key: unknown): StarterStageSet | undefined {
  return STARTER_STAGE_SETS.find((s) => s.key === key);
}

/** Which starter stage sets each profile offers (S-483). */
const PROFILE_STAGE_SETS: Readonly<Record<string, readonly string[]>> = {
  "local-history": ["small-museum-photography", "archival-processing"],
  "fine-art": ["small-museum-photography"],
  "anthropology-archaeology": ["small-museum-photography"],
  "natural-history": ["small-museum-photography"],
  archives: ["archival-processing"],
  "archives-isadg": ["archival-processing"],
  "archives-rad": ["archival-processing"],
  "historic-house": ["small-museum-photography"],
};

/** A ready-made report a profile brings (S-489): a key, its name, and the report. */
export interface StarterReport {
  readonly key: string;
  readonly name: string;
  readonly definition: ReportDefinition;
}

function report(
  key: string,
  name: string,
  recordType: string,
  columns: readonly string[],
  more: Partial<Pick<ReportDefinition, "filters" | "sort" | "groupBy">> = {},
): StarterReport {
  return Object.freeze({
    key,
    name,
    definition: Object.freeze({
      recordType,
      columns: Object.freeze([...columns]),
      filters: Object.freeze([]),
      ...more,
    }),
  });
}

/** Sorted by the column, and counted by each of its values. */
const by = (column: string) => ({
  sort: Object.freeze({ column, direction: "asc" as const }),
  groupBy: column,
});
const sorted = (column: string) => ({
  sort: Object.freeze({ column, direction: "asc" as const }),
});

/** The ready-made reports (S-489), each over a record type of the profile that names it. */
export const STARTER_REPORTS: readonly StarterReport[] = Object.freeze([
  report(
    "archival-collections",
    "Archival collections",
    "archival-collection",
    ["reference_code", "title", "date", "extent", "state"],
    sorted("reference_code"),
  ),
  report(
    "museum-objects-by-name",
    "Museum objects by object name",
    "object",
    ["object_name", "object_number", "title", "production_date", "materials"],
    by("object_name"),
  ),
  report(
    "museum-objects-by-acquisition",
    "Museum objects by how they were acquired",
    "object",
    ["acquisition_method", "object_number", "title", "acquisition_source", "acquisition_date"],
    by("acquisition_method"),
  ),
  report(
    "artworks-by-artist",
    "Works of art by artist",
    "artwork",
    ["makers", "title", "production_date", "materials", "dimensions", "object_number"],
    by("makers"),
  ),
  report(
    "artworks-by-material",
    "Works of art by material",
    "artwork",
    ["materials", "title", "makers", "production_date", "object_number"],
    by("materials"),
  ),
  report(
    "objects-by-culture",
    "Objects by culture",
    "anthropology-object",
    ["culture", "object_number", "title", "object_name", "excavation_site"],
    by("culture"),
  ),
  report(
    "objects-without-nagpra-note",
    "Objects with no NAGPRA review note",
    "anthropology-object",
    ["object_number", "title", "culture", "cultural_affiliation", "excavation_site"],
    {
      filters: Object.freeze([Object.freeze({ column: "nagpra_status", op: "empty" as const })]),
      ...sorted("object_number"),
    },
  ),
  report(
    "specimens-by-family",
    "Specimens by family",
    "specimen",
    ["family", "scientific_name", "common_name", "object_number", "collecting_date"],
    by("family"),
  ),
  report(
    "type-specimens",
    "Type specimens",
    "specimen",
    ["type_status", "scientific_name", "family", "object_number", "identified_by"],
    {
      filters: Object.freeze([Object.freeze({ column: "type_status", op: "not_empty" as const })]),
      ...sorted("scientific_name"),
    },
  ),
  report(
    "books-by-author",
    "Books by author",
    "book",
    ["authors", "title", "publisher", "publication_date", "isbn"],
    by("authors"),
  ),
  report(
    "books-shelf-list",
    "Books in shelf order",
    "book",
    ["local_call_number", "title", "authors", "copy_number", "shelf_location"],
    sorted("local_call_number"),
  ),
  report(
    "words-by-part-of-speech",
    "Words by part of speech",
    "dictionary-word",
    ["part_of_speech", "title", "translations", "language"],
    by("part_of_speech"),
  ),
  report(
    "words-without-recordings",
    "Words with no recording",
    "dictionary-word",
    ["title", "translations", "language", "speakers"],
    {
      filters: Object.freeze([Object.freeze({ column: "recordings", op: "empty" as const })]),
      ...sorted("title"),
    },
  ),
  // S-3160: the everyday forms' reports.
  report(
    "photographs-by-photographer",
    "Photographs by photographer",
    "photograph",
    ["makers", "object_number", "title", "production_date", "photograph_type"],
    by("makers"),
  ),
  report(
    "photographs-with-nobody-named",
    "Photographs with nobody named",
    "photograph",
    ["object_number", "title", "production_date", "associated_places"],
    {
      filters: Object.freeze([
        Object.freeze({ column: "people_named", op: "empty" as const }),
        Object.freeze({ column: "people", op: "empty" as const }),
      ]),
      ...sorted("object_number"),
    },
  ),
  report(
    "documents-by-kind",
    "Letters and documents by kind",
    "document",
    ["document_type", "object_number", "title", "makers", "production_date"],
    by("document_type"),
  ),
  report(
    "interviews-by-release",
    "Interviews by release form",
    "oral-history",
    ["release_status", "object_number", "title", "production_date", "transcript_status"],
    by("release_status"),
  ),
  report(
    "recordings-by-format",
    "Recordings by format",
    "recording",
    ["materials", "object_number", "title", "recording_type", "playback"],
    by("materials"),
  ),
  report(
    "clothing-by-name",
    "Clothing and textiles by object name",
    "clothing-textile",
    ["object_name", "object_number", "title", "production_date", "handling"],
    by("object_name"),
  ),
  report(
    "buildings-by-style",
    "Historic buildings by style",
    "historic-building",
    ["architectural_style", "title", "opened", "building_type", "standing"],
    by("architectural_style"),
  ),
  report(
    "graves-by-condition",
    "Grave markers by condition",
    "grave-marker",
    ["marker_condition", "object_number", "title", "plot", "survey_date"],
    by("marker_condition"),
  ),
  report(
    "graves-of-veterans",
    "Graves of veterans",
    "grave-marker",
    ["title", "military_service", "death_date", "plot"],
    {
      filters: Object.freeze([
        Object.freeze({ column: "military_service", op: "not_empty" as const }),
      ]),
      ...sorted("title"),
    },
  ),
  report(
    "newspaper-titles",
    "Newspaper titles",
    "newspaper",
    ["title", "place_of_publication", "years_published", "frequency", "issues_held"],
    sorted("title"),
  ),
  report(
    "newspaper-issues-by-date",
    "Newspaper issues by date",
    "newspaper-issue",
    ["issue_date", "title", "volume", "issue_number", "missing_pages"],
    sorted("issue_date"),
  ),
  report(
    "archival-collections-isadg",
    "Archival descriptions (ISAD(G))",
    "archival-description-isadg",
    ["reference_code", "title", "date", "extent", "state"],
    sorted("reference_code"),
  ),
  report(
    "archival-collections-rad",
    "Archival descriptions (RAD)",
    "archival-description-rad",
    ["reference_code", "title", "date", "extent", "state"],
    sorted("reference_code"),
  ),
]);

/** The ready-made report with this key, or undefined. */
export function starterReport(key: unknown): StarterReport | undefined {
  return STARTER_REPORTS.find((r) => r.key === key);
}

/** Which ready-made reports each profile brings (S-489). */
const PROFILE_REPORTS: Readonly<Record<string, readonly string[]>> = {
  "local-history": [
    "archival-collections",
    "museum-objects-by-name",
    "museum-objects-by-acquisition",
    "photographs-by-photographer",
    "photographs-with-nobody-named",
    "interviews-by-release",
  ],
  archives: ["archival-collections", "documents-by-kind", "recordings-by-format"],
  "archives-isadg": ["archival-collections-isadg"],
  "archives-rad": ["archival-collections-rad"],
  "historic-house": ["clothing-by-name", "buildings-by-style"],
  "cemeteries-family-history": ["graves-by-condition", "graves-of-veterans"],
  newspapers: ["newspaper-titles", "newspaper-issues-by-date"],
  "fine-art": ["artworks-by-artist", "artworks-by-material"],
  "anthropology-archaeology": ["objects-by-culture", "objects-without-nagpra-note"],
  "natural-history": ["specimens-by-family", "type-specimens"],
  "small-library": ["books-by-author", "books-shelf-list"],
  "language-materials": ["words-by-part-of-speech", "words-without-recordings"],
};

/** Every field key a report's definition names. */
function reportFields(definition: ReportDefinition): readonly string[] {
  return [
    ...definition.columns,
    ...definition.filters.map((f) => f.column),
    ...(definition.sort === undefined ? [] : [definition.sort.column]),
    ...(definition.groupBy === undefined ? [] : [definition.groupBy]),
  ].filter((c) => !(REPORT_BUILT_IN_COLUMNS as readonly string[]).includes(c));
}

/** The profile a historical society starts with. */
export const DEFAULT_PROFILE_KEY = "local-history";

function type(
  key: string,
  label: string,
  kind: RecordKind,
  templateKey: string,
  description: string,
): ProfileRecordType {
  return Object.freeze({ key, label, description, kind, templateKey });
}

const SHARED = {
  person: type(
    "person",
    "Person",
    "agent",
    "isaar-cpf-agent",
    "A person: an artist, donor, creator, collector or someone in the records.",
  ),
  family: type("family", "Family", "agent", "isaar-cpf-agent", "A family or a family's papers."),
  organization: type(
    "organization",
    "Organization",
    "agent",
    "isaar-cpf-agent",
    "A business, school, church, club, agency or other group.",
  ),
  place: type(
    "place",
    "Place",
    "place",
    "place-authority",
    "A town, building, landmark or other named place records link to.",
  ),
  digital: type(
    "digital-asset",
    "Digital file",
    "digital_asset",
    "dublin-core-digital-asset",
    "A scan, photograph, recording or born-digital file.",
  ),
  collection: type(
    "archival-collection",
    "Archival collection",
    "archival_unit",
    "dacs-archival-unit",
    "A collection, series, folder or item of papers and records, described with DACS.",
  ),
  object: type(
    "object",
    "Museum object",
    "object",
    "spectrum-object",
    "A three-dimensional object or artifact, described as Spectrum asks.",
  ),
  repository: type(
    "repository",
    "Holding institution",
    "agent",
    "isdiah-institution",
    "The organization or one of its sites described as an institution with archival holdings (ISDIAH): hours, access, services and holdings.",
  ),
  function: type(
    "function",
    "Function",
    "event",
    "isdf-function",
    "What the organization or another body did, such as school administration (ISDF), linked to who did it and the records of it.",
  ),
  // S-3160: the everyday kinds.
  photograph: type(
    "photograph",
    "Photograph",
    "object",
    "photograph",
    "A print, slide, negative, postcard or album page.",
  ),
  document: type(
    "document",
    "Letter or document",
    "object",
    "document",
    "One letter, diary, deed, minute book, certificate, program or other paper item.",
  ),
  oralHistory: type(
    "oral-history",
    "Oral history interview",
    "object",
    "oral-history",
    "One interview, with its narrator, interviewer, releases, recordings and transcript.",
  ),
  recording: type(
    "recording",
    "Film, video or sound recording",
    "object",
    "recording",
    "A home movie, film, videotape, record or audio tape.",
  ),
  map: type(
    "map-or-plan",
    "Map or plan",
    "object",
    "map-or-plan",
    "A map, plat, survey, blueprint or architectural drawing.",
  ),
  building: type(
    "historic-building",
    "Historic building or site",
    "place",
    "historic-building",
    "A house, church, school, business, bridge, cemetery or marker, with its architect, style, uses and changes.",
  ),
  event: type(
    "historic-event",
    "Historic event",
    "event",
    "historic-event",
    "A storm, fire, founding, festival or other thing that happened.",
  ),
} as const;

/** What an archive keeps beside its collections' own descriptions, whichever standard it follows. */
const ARCHIVE_TEMPLATES = [
  "document",
  "photograph",
  "recording",
  "map-or-plan",
  "dublin-core-digital-asset",
  "isaar-cpf-agent",
  "isdiah-institution",
  "isdf-function",
  "place-authority",
] as const;
const ARCHIVE_TYPES: readonly ProfileRecordType[] = [
  SHARED.document,
  SHARED.photograph,
  SHARED.recording,
  SHARED.map,
  SHARED.digital,
  SHARED.person,
  SHARED.family,
  SHARED.organization,
  SHARED.repository,
  SHARED.function,
  SHARED.place,
];

const FROZEN: readonly CollectionProfile[] = (
  [
    {
      key: "local-history",
      label: "Local history",
      description:
        "A historical society or local archive: archival collections with finding aids, museum objects, photographs, letters, oral histories, recordings, maps, historic buildings and events, people, families, organizations and places.",
      templates: [
        "dacs-archival-unit",
        "spectrum-object",
        "photograph",
        "document",
        "oral-history",
        "recording",
        "map-or-plan",
        "historic-building",
        "historic-event",
        "dublin-core-digital-asset",
        "isaar-cpf-agent",
        "isdiah-institution",
        "isdf-function",
        "place-authority",
      ],
      recordTypes: [
        SHARED.collection,
        SHARED.object,
        SHARED.photograph,
        SHARED.document,
        SHARED.oralHistory,
        SHARED.recording,
        SHARED.map,
        SHARED.digital,
        SHARED.person,
        SHARED.family,
        SHARED.organization,
        SHARED.repository,
        SHARED.event,
        SHARED.function,
        SHARED.building,
        SHARED.place,
      ],
    },
    {
      key: "fine-art",
      label: "Fine art",
      description:
        "An art museum or gallery: works of art with artist, signature, edition, exhibition history and provenance, and the artists as records of their own.",
      templates: [
        "fine-art-object",
        "isaar-cpf-agent",
        "place-authority",
        "dublin-core-digital-asset",
      ],
      recordTypes: [
        type(
          "artwork",
          "Work of art",
          "object",
          "fine-art-object",
          "A painting, print, drawing, sculpture, photograph or other work of art.",
        ),
        type(
          "artist",
          "Artist",
          "agent",
          "isaar-cpf-agent",
          "An artist, studio or workshop, with their dates and history.",
        ),
        SHARED.organization,
        SHARED.place,
        SHARED.digital,
      ],
    },
    {
      key: "anthropology-archaeology",
      label: "Anthropology and archaeology",
      description:
        "Ethnographic and archaeological collections: objects with culture, site and excavation context, field records, and the sensitive fields (cultural affiliation, finds' locations, NAGPRA review) staff only to begin with.",
      templates: [
        "anthropology-object",
        "dacs-archival-unit",
        "isaar-cpf-agent",
        "place-authority",
        "dublin-core-digital-asset",
      ],
      recordTypes: [
        type(
          "anthropology-object",
          "Ethnographic or archaeological object",
          "object",
          "anthropology-object",
          "An object with its culture, site and excavation context.",
        ),
        type(
          "field-records",
          "Field records",
          "archival_unit",
          "dacs-archival-unit",
          "Field notes, site files, excavation records and the papers that go with a collection.",
        ),
        SHARED.person,
        type(
          "community",
          "Community or organization",
          "agent",
          "isaar-cpf-agent",
          "A community, nation, institution or group that made, owns or has a claim on objects.",
        ),
        type(
          "site",
          "Site",
          "place",
          "place-authority",
          "An archaeological or collecting site. Exact locations are never public.",
        ),
        SHARED.digital,
      ],
    },
    {
      key: "natural-history",
      label: "Natural history",
      description:
        "Plants, animals, fossils and minerals: specimens with taxonomy and collecting data named as Darwin Core's terms, collectors and localities.",
      templates: [
        "natural-history-specimen",
        "dacs-archival-unit",
        "isaar-cpf-agent",
        "place-authority",
        "dublin-core-digital-asset",
      ],
      recordTypes: [
        type(
          "specimen",
          "Specimen",
          "object",
          "natural-history-specimen",
          "A plant, animal, fossil, mineral or other natural specimen.",
        ),
        type(
          "field-notes",
          "Field notes and collecting records",
          "archival_unit",
          "dacs-archival-unit",
          "Field notebooks, collecting permits and expedition records.",
        ),
        type(
          "collector",
          "Collector or naturalist",
          "agent",
          "isaar-cpf-agent",
          "The person who collected or identified specimens.",
        ),
        type(
          "locality",
          "Collecting locality",
          "place",
          "place-authority",
          "Where specimens were collected. The exact place can point to rare species, so it is staff only to begin with.",
        ),
        SHARED.digital,
      ],
    },
    {
      key: "small-library",
      label: "Small library",
      description:
        "A small library or research room: books catalogued in MARC 21's terms with ISBN look-up, their authors, and digital items described with MODS.",
      templates: ["library-book", "mods-item", "isaar-cpf-agent"],
      recordTypes: [
        type(
          "book",
          "Book",
          "object",
          "library-book",
          "A book or other printed work in the library.",
        ),
        type(
          "author",
          "Author",
          "agent",
          "isaar-cpf-agent",
          "An author, editor, illustrator or publisher.",
        ),
        type(
          "digital-library-item",
          "Digital library item",
          "digital_asset",
          "mods-item",
          "A digitized or born-digital item described as libraries do (MODS).",
        ),
      ],
    },
    {
      // T-175, D-556: a community's or a family's language, as Mukurtu's
      // dictionary keeps it.
      key: "language-materials",
      label: "Language materials",
      description:
        "A dictionary of a language: words and phrases with their spellings, translations, definitions, example sentences and recordings of speakers, gathered in word lists and linked to the letters, recordings and objects they appear in.",
      templates: [
        "dictionary-entry",
        "dacs-archival-unit",
        "isaar-cpf-agent",
        "dublin-core-digital-asset",
      ],
      recordTypes: [
        type(
          "dictionary-word",
          "Word or phrase",
          "archival_unit",
          "dictionary-entry",
          "A word or phrase of a language, filed as an item under a word list.",
        ),
        type(
          "word-list",
          "Word list",
          "archival_unit",
          "dacs-archival-unit",
          "A word list or dictionary: the words filed under it, such as a family's German words or a vocabulary gathered on one visit.",
        ),
        type(
          "speaker",
          "Speaker",
          "agent",
          "isaar-cpf-agent",
          "A speaker of the language: someone heard in the recordings or who gave words.",
        ),
        SHARED.digital,
      ],
    },
    // S-3160: the kinds of organization no profile served.
    {
      key: "archives",
      label: "Archives (DACS)",
      description:
        "An archive of papers and records in the United States, such as a church's, school's, business's or city's: collections described with DACS, single letters, photographs, recordings and maps, and the people and bodies that made them. No museum objects.",
      templates: ["dacs-archival-unit", ...ARCHIVE_TEMPLATES],
      recordTypes: [SHARED.collection, ...ARCHIVE_TYPES],
    },
    {
      key: "archives-isadg",
      label: "Archives (ISAD(G), international)",
      description:
        "The same for an archive that follows the International Council on Archives' ISAD(G), as most outside the United States and Canada do.",
      templates: ["isadg-archival-unit", ...ARCHIVE_TEMPLATES],
      recordTypes: [
        type(
          "archival-description-isadg",
          "Archival description (ISAD(G))",
          "archival_unit",
          "isadg-archival-unit",
          "A fonds, series, file or item, described with ISAD(G).",
        ),
        ...ARCHIVE_TYPES,
      ],
    },
    {
      key: "archives-rad",
      label: "Archives (RAD, Canada)",
      description:
        "The same for a Canadian archive that follows the Rules for Archival Description.",
      templates: ["rad-archival-unit", ...ARCHIVE_TEMPLATES],
      recordTypes: [
        type(
          "archival-description-rad",
          "Archival description (RAD)",
          "archival_unit",
          "rad-archival-unit",
          "A fonds, series, file or item, described with RAD.",
        ),
        ...ARCHIVE_TYPES,
      ],
    },
    {
      key: "historic-house",
      label: "Historic house or site",
      description:
        "A house museum, historic village or landmark: its buildings with their architect, style and changes, the furnishings, clothing and textiles in them, photographs and letters, and the families and events of the place.",
      templates: [
        "historic-building",
        "spectrum-object",
        "clothing-textile",
        "photograph",
        "document",
        "historic-event",
        "isaar-cpf-agent",
        "place-authority",
        "dublin-core-digital-asset",
      ],
      recordTypes: [
        SHARED.building,
        SHARED.object,
        type(
          "clothing-textile",
          "Clothing or textile",
          "object",
          "clothing-textile",
          "A dress, uniform, hat, quilt, flag or other textile.",
        ),
        SHARED.photograph,
        SHARED.document,
        SHARED.event,
        SHARED.person,
        SHARED.family,
        SHARED.organization,
        SHARED.place,
        SHARED.digital,
      ],
    },
    {
      key: "cemeteries-family-history",
      label: "Cemeteries and family history",
      description:
        "A cemetery association or family history group: graves and markers, the cemeteries they are in, people and families, and the photographs, letters and interviews that tell their story. Names on markers are staff only to begin with, since a stone can name someone still living.",
      templates: [
        "grave-marker",
        "historic-building",
        "isaar-cpf-agent",
        "photograph",
        "document",
        "oral-history",
        "place-authority",
        "dublin-core-digital-asset",
      ],
      recordTypes: [
        type(
          "grave-marker",
          "Grave or marker",
          "object",
          "grave-marker",
          "One burial or stone in a cemetery.",
        ),
        type(
          "cemetery",
          "Cemetery",
          "place",
          "historic-building",
          "A cemetery or burying ground, with its history and designations.",
        ),
        SHARED.person,
        SHARED.family,
        SHARED.photograph,
        SHARED.document,
        SHARED.oralHistory,
        SHARED.place,
        SHARED.digital,
      ],
    },
    {
      key: "newspapers",
      label: "Newspapers",
      description:
        "A newspaper collection: each title with its publishers and earlier names, and each issue with its pages.",
      templates: [
        "newspaper-title",
        "newspaper-issue",
        "isaar-cpf-agent",
        "place-authority",
        "dublin-core-digital-asset",
      ],
      recordTypes: [
        type(
          "newspaper",
          "Newspaper",
          "archival_unit",
          "newspaper-title",
          "A newspaper as a whole, with its issues filed under it.",
        ),
        type(
          "newspaper-issue",
          "Newspaper issue",
          "archival_unit",
          "newspaper-issue",
          "One issue, with its pages as its files.",
        ),
        SHARED.organization,
        SHARED.place,
        SHARED.digital,
      ],
    },
  ] as Omit<CollectionProfile, "stageSets" | "reports">[]
).map((p) =>
  Object.freeze({
    ...p,
    templates: Object.freeze([...p.templates]),
    recordTypes: Object.freeze([...p.recordTypes]),
    stageSets: Object.freeze([...(PROFILE_STAGE_SETS[p.key] ?? [])]),
    reports: Object.freeze([...(PROFILE_REPORTS[p.key] ?? [])]),
  }),
);

/** Every ready-made profile, the default first. */
export const COLLECTION_PROFILES: readonly CollectionProfile[] = Object.freeze(FROZEN);

const BY_KEY: ReadonlyMap<string, CollectionProfile> = new Map(
  COLLECTION_PROFILES.map((p) => [p.key, p]),
);

/** The profile with this key, or undefined. Never throws. */
export function collectionProfile(key: unknown): CollectionProfile | undefined {
  return typeof key === "string" ? BY_KEY.get(key) : undefined;
}

/** The most profiles one call may apply. */
export const MAX_PROFILES_AT_ONCE = 20;

/** What the organization has already, by key. */
export interface ProfileHoldings {
  readonly templateKeys: ReadonlySet<string>;
  /** Record type key to the default template key it has. */
  readonly recordTypes: ReadonlyMap<string, string>;
  /** The record kinds it has a stage set for already (S-483); none when left out. */
  readonly stageSetKinds?: ReadonlySet<string>;
  /**
   * The field keys each template it has holds now (S-489); a template left
   * out is taken to have the built-in one's fields.
   */
  readonly templateFields?: ReadonlyMap<string, ReadonlySet<string>>;
  /** The ready-made reports it has already, by key (S-489); none when left out. */
  readonly starterReports?: ReadonlySet<string>;
}

/** What applying profiles would add and leave as it is. */
export interface ProfilePlan {
  /** Preset keys to make templates from, each once, in order. */
  readonly templates: readonly string[];
  readonly recordTypes: readonly ProfileRecordType[];
  /** Templates the organization already has, left as they are. */
  readonly keptTemplates: readonly string[];
  /**
   * Record types the organization already has, left as they are; `different`
   * when the one it has uses another default template than the profile's.
   */
  readonly keptRecordTypes: readonly { readonly key: string; readonly different: boolean }[];
  /** Starter stage sets to add: for a record kind with no stage set yet (S-483). */
  readonly stageSets: readonly StarterStageSet[];
  /** Starter stage sets left out: the organization has a set for their kind already. */
  readonly keptStageSets: readonly string[];
  /** Ready-made reports to add (S-489). */
  readonly reports: readonly StarterReport[];
  /** Ready-made reports the organization has already, left as they are. */
  readonly keptReports: readonly string[];
  /** Ready-made reports left out: the form their record type uses lacks a field they name. */
  readonly unfitReports: readonly string[];
}

/**
 * What applying the profiles named by `keys` adds, given what the
 * organization holds. Unknown keys, a repeated key or too many are refused
 * with the first problem. Pure.
 */
export function planProfiles(
  keys: unknown,
  holdings: ProfileHoldings,
):
  | { readonly ok: true; readonly plan: ProfilePlan }
  | { readonly ok: false; readonly code: string; readonly message: string } {
  if (!Array.isArray(keys) || keys.length === 0) {
    return { ok: false, code: "no_profiles", message: "Name at least one profile." };
  }
  if (keys.length > MAX_PROFILES_AT_ONCE) {
    return { ok: false, code: "too_many_profiles", message: "Too many profiles at once." };
  }
  const chosen: CollectionProfile[] = [];
  for (const key of keys as unknown[]) {
    const profile = collectionProfile(key);
    if (profile === undefined) {
      return { ok: false, code: "unknown_profile", message: "There is no such profile." };
    }
    if (chosen.includes(profile)) {
      return { ok: false, code: "repeated_profile", message: "A profile is named twice." };
    }
    chosen.push(profile);
  }
  const templates: string[] = [];
  const keptTemplates: string[] = [];
  const recordTypes: ProfileRecordType[] = [];
  const keptRecordTypes: { key: string; different: boolean }[] = [];
  const typeKeys = new Set<string>();
  const stageSets: StarterStageSet[] = [];
  const keptStageSets: string[] = [];
  const kinds = new Set<string>(holdings.stageSetKinds ?? []);
  const reports: StarterReport[] = [];
  const keptReports: string[] = [];
  const unfitReports: string[] = [];
  for (const profile of chosen) {
    for (const key of profile.stageSets) {
      const set = starterStageSet(key);
      if (set === undefined || stageSets.includes(set) || keptStageSets.includes(key)) continue;
      // One set a kind: one the organization has, or one added just now, wins.
      if (kinds.has(set.definition.appliesTo.kind)) {
        keptStageSets.push(key);
      } else {
        kinds.add(set.definition.appliesTo.kind);
        stageSets.push(set);
      }
    }
    for (const key of profile.templates) {
      if (templates.includes(key) || keptTemplates.includes(key)) continue;
      (holdings.templateKeys.has(key) ? keptTemplates : templates).push(key);
    }
    for (const t of profile.recordTypes) {
      if (typeKeys.has(t.key)) continue;
      typeKeys.add(t.key);
      const have = holdings.recordTypes.get(t.key);
      if (have === undefined) recordTypes.push(t);
      else keptRecordTypes.push({ key: t.key, different: have !== t.templateKey });
    }
  }
  // Ready-made reports (S-489), once every record type is settled: each reads
  // the form its record type will have, the organization's own or the profile's.
  for (const key of new Set(chosen.flatMap((p) => p.reports))) {
    const starter = starterReport(key);
    if (starter === undefined) continue;
    if (holdings.starterReports?.has(key) === true) {
      keptReports.push(key);
      continue;
    }
    const { recordType } = starter.definition;
    const templateKey =
      holdings.recordTypes.get(recordType) ??
      recordTypes.find((t) => t.key === recordType)?.templateKey;
    const fields =
      templateKey === undefined
        ? undefined
        : (holdings.templateFields?.get(templateKey) ??
          new Set(standardPreset(templateKey)?.fields.map((f) => f.key)));
    if (reportFields(starter.definition).every((f) => fields?.has(f) === true)) {
      reports.push(starter);
    } else {
      unfitReports.push(key);
    }
  }
  return {
    ok: true,
    plan: Object.freeze({
      templates: Object.freeze(templates),
      recordTypes: Object.freeze(recordTypes),
      keptTemplates: Object.freeze(keptTemplates),
      keptRecordTypes: Object.freeze(keptRecordTypes),
      stageSets: Object.freeze(stageSets),
      keptStageSets: Object.freeze(keptStageSets),
      reports: Object.freeze(reports),
      keptReports: Object.freeze(keptReports),
      unfitReports: Object.freeze(unfitReports),
    }),
  };
}

/** How far a profile is applied: all of its templates and record types, some, or none. */
export type ProfileState = "applied" | "partly" | "not_applied";

/** Each profile's state for what the organization holds. */
export function profileStatuses(
  holdings: ProfileHoldings,
): readonly { readonly key: string; readonly state: ProfileState }[] {
  return COLLECTION_PROFILES.map((p) => {
    const have =
      p.templates.filter((k) => holdings.templateKeys.has(k)).length +
      p.recordTypes.filter((t) => holdings.recordTypes.has(t.key)).length;
    const all = p.templates.length + p.recordTypes.length;
    return { key: p.key, state: have === all ? "applied" : have === 0 ? "not_applied" : "partly" };
  });
}

/** Every template key a profile names is a built-in preset: for tests and a guard at start-up. */
export function profilesAreConsistent(): boolean {
  return COLLECTION_PROFILES.every(
    (p) =>
      p.templates.every((k) => standardPreset(k) !== undefined) &&
      p.recordTypes.every(
        (t) =>
          p.templates.includes(t.templateKey) &&
          (standardPreset(t.templateKey)?.appliesTo as readonly string[] | undefined)?.includes(
            t.kind,
          ) === true,
      ),
  );
}
