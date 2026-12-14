/**
 * Invented Omeka S resources for the import's tests (D-526), in the JSON-LD
 * shape Omeka's API gives. Nothing here comes from the Society's archive
 * but item titles of the kind it publishes.
 */
import { omekaDetailFieldDefinition, OMEKA_DETAIL_FIELDS } from "./omeka-details.js";
import { newOrganizationId } from "./organizations.js";
import { STARTER_LINK_FIELDS } from "./presets.js";
import type { FieldDefinition, FieldTemplate } from "./templates.js";

const dc = (term: string): NonNullable<FieldDefinition["standards"]> => [
  { standard: "dcterms", element: term, uri: `http://purl.org/dc/terms/${term}` },
];

function field(
  key: string,
  label: string,
  kind: FieldDefinition["kind"],
  visibility: "public" | "staff",
  extra: Partial<FieldDefinition> = {},
): FieldDefinition {
  return {
    key,
    label,
    kind,
    required: false,
    repeatable: false,
    inherited: false,
    visibility,
    ...extra,
  };
}

/** The starter `item` template's fields, as first-setup makes them. */
export const OMEKA_TEST_TEMPLATE: FieldTemplate = Object.freeze({
  key: "item",
  organizationId: newOrganizationId(),
  label: "Item",
  appliesTo: ["object"] as const,
  fields: [
    field("description", "Description", "long_text", "public", { standards: dc("description") }),
    field("date", "Date", "date", "public", { standards: dc("date") }),
    field("creator", "Creator", "text", "public", { repeatable: true, standards: dc("creator") }),
    field("subject", "Subject", "text", "public", { repeatable: true, standards: dc("subject") }),
    field("rights", "Rights statement", "rights", "public", { standards: dc("rights") }),
    ...OMEKA_DETAIL_FIELDS.map(omekaDetailFieldDefinition),
    ...STARTER_LINK_FIELDS,
    field("location", "Shelf location", "text", "staff"),
    field("staff_notes", "Staff notes", "long_text", "staff"),
  ],
});

const literal = (pid: number, value: string, extra: Record<string, unknown> = {}): unknown => ({
  type: "literal",
  property_id: pid,
  "@value": value,
  is_public: true,
  ...extra,
});

export const OMEKA_TEST_PROPERTIES: readonly unknown[] = [
  { "o:id": 1, "o:term": "dcterms:title", "o:label": "Title" },
  { "o:id": 4, "o:term": "dcterms:description", "o:label": "Description" },
  { "o:id": 7, "o:term": "dcterms:date", "o:label": "Date" },
  { "o:id": 3, "o:term": "dcterms:subject", "o:label": "Subject" },
  { "o:id": 15, "o:term": "dcterms:rights", "o:label": "Rights" },
  { "o:id": 13, "o:term": "dcterms:relation", "o:label": "Relation" },
  { "o:id": 10, "o:term": "dcterms:identifier", "o:label": "Identifier" },
  { "o:id": 200, "o:term": "bibo:numPages", "o:label": "number of pages" },
];

export const OMEKA_TEST_SITES: readonly unknown[] = [{ "o:id": 1, "o:slug": "archive" }];

export const OMEKA_TEST_ITEM_SETS: readonly unknown[] = [
  {
    "o:id": 2,
    "o:is_public": true,
    "o:title": "Postcards",
    "dcterms:title": [literal(1, "Postcards")],
    "dcterms:description": [literal(4, "Picture postcards of the town.")],
    "o:site": [{ "o:id": 1 }],
  },
  {
    "o:id": 3,
    "o:is_public": false,
    "o:title": "Unsorted donations",
    "dcterms:title": [literal(1, "Unsorted donations")],
  },
];

export const OMEKA_TEST_ITEMS: readonly unknown[] = [
  {
    "o:id": 10,
    "o:is_public": true,
    "o:title": "Main Street, looking north",
    "o:created": { "@value": "2021-03-04T05:06:07+00:00" },
    "o:modified": { "@value": "2022-01-02T03:04:05+00:00" },
    "o:resource_template": { "o:id": 1 },
    "o:item_set": [{ "o:id": 2 }, { "o:id": 3 }],
    "o:media": [{ "o:id": 31 }, { "o:id": 30 }],
    "o:site": [{ "o:id": 1 }],
    "dcterms:title": [literal(1, "Main Street, looking north")],
    "dcterms:description": [literal(4, "A postcard of Main Street.", { "@language": "en" })],
    "dcterms:date": [literal(7, "1909")],
    "dcterms:subject": [
      literal(3, "Streets"),
      {
        type: "valuesuggest:lcsh:lcsh",
        property_id: 3,
        "@id": "http://id.loc.gov/authorities/subjects/sh00000001",
        "o:label": "Streets--Texas",
        is_public: true,
      },
    ],
    "dcterms:rights": [literal(15, "Free Use")],
    "dcterms:relation": [
      {
        type: "resource:item",
        property_id: 13,
        value_resource_id: 11,
        display_title: "Letter",
        is_public: true,
      },
    ],
    "dcterms:identifier": [literal(10, "DS-0001"), literal(10, "old box 4", { is_public: false })],
    "bibo:numPages": [literal(200, "2")],
  },
  {
    "o:id": 11,
    "o:is_public": false,
    "o:title": "Letter",
    "o:item_set": [],
    "o:media": [],
    "dcterms:title": [literal(1, "Letter"), literal(1, "A letter home")],
    "dcterms:date": [literal(7, "circa 1910")],
    "dcterms:rights": [
      {
        type: "uri",
        property_id: 15,
        "@id": "https://rightsstatements.org/page/InC/1.0/?language=en",
        is_public: true,
      },
    ],
  },
  {
    "o:id": 12,
    "o:is_public": true,
    "o:item_set": [{ "o:id": 2 }],
    "o:media": [{ "o:id": 32 }, { "o:id": 33 }],
    "dcterms:description": [literal(4, "An item with no title.")],
  },
];

export const OMEKA_TEST_MEDIA: readonly unknown[] = [
  {
    "o:id": 30,
    "o:is_public": true,
    "o:item": { "o:id": 10 },
    "o:ingester": "upload",
    "o:renderer": "file",
    "o:source": "main-street-back.jpg",
    "o:media_type": "image/jpeg",
    "o:filename": "abc123.jpg",
    "o:original_url": "https://omeka.example.org/files/original/abc123.jpg",
    "o:sha256": "a".repeat(64),
    "dcterms:title": [literal(1, "Back of the postcard")],
  },
  {
    "o:id": 31,
    "o:is_public": true,
    "o:item": { "o:id": 10 },
    "o:ingester": "upload",
    "o:source": "main-street-front.jpg",
    "o:media_type": "image/jpeg",
    "o:filename": "def456.jpg",
    "o:original_url": "https://omeka.example.org/files/original/def456.jpg",
    "o:sha256": "b".repeat(64),
    "o:alt_text": "A street of shops with a streetcar.",
  },
  {
    "o:id": 32,
    "o:is_public": true,
    "o:item": { "o:id": 12 },
    "o:ingester": "youtube",
    "o:source": "https://www.youtube.com/watch?v=fakevideo1",
  },
  {
    "o:id": 33,
    "o:is_public": false,
    "o:item": { "o:id": 12 },
    "o:ingester": "html",
    data: { html: "<p>Transcript <script>alert(1)</script>of the tape.</p>" },
  },
];
